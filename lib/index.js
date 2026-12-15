import { homedir } from 'node:os'
import path from 'node:path'

export const name = 'guard-lite-engine'
export const inject = ['tools', 'webServer']

// dsh-guard-lite：只拦「范围无界的扫描」与「工作区外的递归强删」。
// 判据是目标路径的广度，不是它相对工作区的位置：
//   find /、grep -rn x /etc —— 扫整机或整个系统目录，拦；
//   工作区内、/tmp 这类有界目录、某个具体项目目录或具体文件 —— 放行。
const SCAN_HEADS = new Set(['find', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'fd'])
const QUOTED_SEPARATOR = '\u0001'

// 广度根：这些路径「本身」代表整机或整个系统目录，扫它们等于无界扫描。
// 只做精确匹配（忽略大小写：macOS 默认卷上 /ETC 即 /etc）——子路径（/etc/passwd、/Users/rkd/code/x）范围已受控，照常放行。
const BREADTH_ROOTS = new Set([
  '/', '/etc', '/root', '/usr', '/var', '/opt', '/private',
  '/system', '/library', '/applications', '/bin', '/sbin', '/cores', '/volumes', '/network', '/users',
])

export function apply(ctx) {
  const resolvedServices = new Map()
  const service = (name) => {
    if (resolvedServices.has(name)) return resolvedServices.get(name)
    const value = ctx.get(name)
    if (value !== undefined) resolvedServices.set(name, value)
    return value
  }

  let enabled = true
  let blockedCount = 0
  let seq = 0
  const recent = []

  function homeDir() {
    return process.env.HOME || homedir()
  }

  function workspaceRoot(exec) {
    const session = exec && exec.agent ? exec.agent.session : undefined
    const sandboxPolicy = service('sandboxPolicy')
    if (sandboxPolicy && typeof sandboxPolicy.resolve === 'function') {
      try {
        const root = sandboxPolicy.resolve(session ? { session } : {}).workspaceRoot
        if (typeof root === 'string' && root !== '') return root
      } catch (e) { /* fall through */ }
    }
    const workingDirectory = service('workingDirectory')
    if (session && workingDirectory && typeof workingDirectory.get === 'function') {
      try {
        const root = workingDirectory.get(session)
        if (typeof root === 'string' && root !== '') return root
      } catch (e) { /* fall through */ }
    }
    const headerCwd = session && session.header ? session.header.cwd : undefined
    return typeof headerCwd === 'string' && headerCwd !== '' ? headerCwd : process.cwd()
  }

  function isInside(abs, root) {
    const rel = path.relative(root, abs)
    return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep))
  }

  // 广度根判定：只有精确命中整机/整系统目录才算无界扫描。
  function breadthHit(abs) {
    const normalized = path.resolve(abs)
    if (BREADTH_ROOTS.has(normalized.toLowerCase())) return normalized
    if (normalized.toLowerCase() === path.resolve(homeDir()).toLowerCase()) return normalized
    return undefined
  }

  function expandPathToken(token) {
    const home = homeDir()
    if (token === '~') return home
    if (token.startsWith('~/')) return path.join(home, token.slice(2))
    if (token.startsWith('~') && token.length > 1) {
      const rest = token.slice(1)
      const slash = rest.indexOf('/')
      const user = slash < 0 ? rest : rest.slice(0, slash)
      const tail = slash < 0 ? '' : rest.slice(slash + 1)
      return path.join(path.dirname(home), user, tail)
    }
    return token
  }

  // 扫描目标：工作区内一律放行；区外只有广度根才拦。
  function scanTargetHit(token, currentDir, root) {
    const abs = path.resolve(currentDir, expandPathToken(token))
    if (isInside(abs, root)) return undefined
    return breadthHit(abs)
  }

  function stripQuotes(text) {
    let out = ''
    let quote = null
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i]
      if (quote !== null) {
        if (ch === quote) { quote = null; continue }
        out += ch === ';' || ch === '|' || ch === '&' ? QUOTED_SEPARATOR : ch
        continue
      }
      if (ch === '"' || ch === "'") { quote = ch; continue }
      if (ch === '\\' && i + 1 < text.length) { out += text[++i]; continue }
      out += ch
    }
    return out
  }

  function expandShellVars(text, cwd) {
    const home = homeDir()
    return text
      .replace(/\$\{HOME\}/g, home)
      .replace(/\$HOME(?![A-Za-z0-9_])/g, home)
      .replace(/\$\{PWD\}/g, cwd)
      .replace(/\$PWD(?![A-Za-z0-9_])/g, cwd)
      .replace(/(^|[\s;|&(])~(?=\/|\s|[;|&)]|$)/g, (match, lead) => lead + home)
  }

  const TRANSPARENT_WORDS = new Set(['sudo', 'env', 'command', 'exec', 'nohup', 'nice', 'stdbuf', 'time'])
  const PREFIX_VALUE_OPTIONS = {
    sudo: new Set(['-u', '--user', '-g', '--group', '-h', '--host', '-p', '--prompt', '-t', '--type', '-c', '-C', '--close-from', '-T', '--command-timeout', '-U', '--other-user', '-D', '--chdir', '--role', '--login-class']),
    env: new Set(['-u', '--unset', '-C', '--chdir', '-S', '--split-string']),
    nice: new Set(['-n', '--adjustment']),
    stdbuf: new Set(['-i', '--input', '-o', '--output', '-e', '--error']),
    exec: new Set(['-a']),
    timeout: new Set(['-k', '--kill-after', '-s', '--signal']),
    command: new Set(),
    nohup: new Set(),
    time: new Set(),
  }
  function stripTransparentPrefix(segment) {
    const tokens = segment.trim().split(/\s+/).filter(Boolean)
    let i = 0
    const skipOptions = (word) => {
      const valueOptions = PREFIX_VALUE_OPTIONS[word] || new Set()
      while (i < tokens.length) {
        const option = tokens[i]
        if (option === '--') { i += 1; break }
        if (!option.startsWith('-') || option === '-') break
        i += 1
        if (!option.includes('=') && valueOptions.has(option.toLowerCase())) i += 1
      }
    }
    while (i < tokens.length) {
      const token = tokens[i]
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) { i += 1; continue }
      const word = token.split(/[\\/]/).pop().toLowerCase()
      if (word === 'timeout') {
        i += 1
        skipOptions('timeout')
        if (i < tokens.length && /^\d+(?:\.\d+)?[smhd]?$/i.test(tokens[i])) i += 1
        continue
      }
      if (!TRANSPARENT_WORDS.has(word)) break
      i += 1
      skipOptions(word)
    }
    return tokens.slice(i).join(' ')
  }

  function tokenize(segment) {
    return segment.split(/\s+/).filter(Boolean)
  }

  function headOf(tokens) {
    const first = tokens[0] || ''
    return first.split(/[\\/]/).pop().toLowerCase()
  }

  const FIND_VALUE_OPTIONS = new Set([
    '-maxdepth', '-mindepth', '-name', '-iname', '-path', '-ipath', '-regex', '-iregex', '-type', '-perm',
    '-user', '-group', '-uid', '-gid', '-mtime', '-atime', '-ctime', '-mmin', '-amin', '-cmin', '-newer', '-newermt',
    '-size', '-links', '-inum', '-context', '-printf', '-print0', '-quit',
  ])
  function findRoots(tokens) {
    const roots = []
    for (let i = 1; i < tokens.length; i += 1) {
      const token = tokens[i]
      if (token === '(' || token === '!') break
      if (token.startsWith('-')) {
        const name = token.split('=')[0]
        if (name === '-exec' || name === '-execdir' || name === '-ok' || name === '-okdir' || name === '-delete' || name === '-fls' || name === '-fprint' || name === '-fprintf') break
        if (!token.includes('=') && FIND_VALUE_OPTIONS.has(name)) i += 1
        continue
      }
      roots.push(token)
    }
    return roots
  }

  const GREP_VALUE_OPTIONS = new Set([
    '-e', '--regexp', '-f', '--file', '-m', '--max-count', '-A', '-B', '-C', '-D', '-d', '-g', '--glob',
    '--max-depth', '--threads', '-j', '--type', '-t', '--sort', '--field-context-separator',
    '--context', '--after-context', '--before-context', '--exclude', '--exclude-dir', '--include', '--exclude-from',
    '--max-filesize', '--encoding', '--max-columns', '--directories', '--type-add', '--pre', '--depth',
  ])
  function searchPaths(tokens) {
    const paths = []
    let patternSeen = false
    for (let i = 1; i < tokens.length; i += 1) {
      const token = tokens[i]
      if (token === '--') {
        for (let j = i + 1; j < tokens.length; j += 1) {
          if (!patternSeen) { patternSeen = true; continue }
          paths.push(tokens[j])
        }
        break
      }
      if (token.startsWith('-') && token !== '-') {
        const name = token.split('=')[0]
        const takesValue = GREP_VALUE_OPTIONS.has(name) && !token.includes('=')
        if (name === '-e' || name === '--regexp' || name.startsWith('-e') && name.length > 2) patternSeen = true
        if (takesValue) i += 1
        continue
      }
      if (!patternSeen) { patternSeen = true; continue }
      paths.push(token)
    }
    return paths
  }

  function rmTargets(tokens) {
    let recursive = false
    let force = false
    let ended = false
    const targets = []
    for (let i = 1; i < tokens.length; i += 1) {
      const token = tokens[i]
      if (!ended && token === '--') { ended = true; continue }
      if (!ended && token.startsWith('-') && token !== '-') {
        if (token.startsWith('--')) {
          recursive ||= token.startsWith('--recursive')
          force ||= token === '--force'
        } else {
          recursive ||= token.includes('r') || token.includes('R')
          force ||= token.includes('f')
        }
        continue
      }
      targets.push(token)
    }
    return { recursive, force, targets }
  }

  function inspectSegments(text, root, dir, depth) {
    if (depth > 2) return undefined
    const cleaned = stripQuotes(text)
    const segments = cleaned.split(/(&&|\|\||;|\||\n)/)
    let current = dir
    for (const rawSegment of segments) {
      if (rawSegment === '&&' || rawSegment === '||' || rawSegment === ';' || rawSegment === '|' || rawSegment === '\n') continue
      const expanded = expandShellVars(rawSegment, current)
      const segment = stripTransparentPrefix(expanded)
      if (segment === '') continue
      const tokens = tokenize(segment)
      if (tokens.length === 0) continue
      const head = headOf(tokens)
      if (head === 'cd') {
        const target = tokens.slice(1).find((t) => !t.startsWith('-'))
        if (target) current = path.resolve(current, expandPathToken(target))
        else if (!tokens.includes('-')) current = homeDir()
        continue
      }
      if ((head === 'bash' || head === 'sh' || head === 'zsh' || head === 'dash') && tokens.some((t) => t === '-c')) {
        const at = tokens.indexOf('-c')
        const inner = tokens.slice(at + 1).join(' ').replaceAll(QUOTED_SEPARATOR, ';')
        const denied = inspectSegments(inner, root, current, depth + 1)
        if (denied) return denied
        continue
      }
      if (head === 'eval') {
        const denied = inspectSegments(tokens.slice(1).join(' ').replaceAll(QUOTED_SEPARATOR, ';'), root, current, depth + 1)
        if (denied) return denied
        continue
      }
      if (SCAN_HEADS.has(head)) {
        const paths = head === 'find' ? findRoots(tokens) : searchPaths(tokens)
        const targets = paths.length > 0 ? paths : ['.']
        for (const candidate of targets) {
          const hit = scanTargetHit(candidate, current, root)
          if (hit) return { target: hit, text: segment }
        }
        continue
      }
      if (head === 'rm') {
        const { recursive, force, targets } = rmTargets(tokens)
        if (recursive && force) {
          for (const candidate of targets) {
            const abs = path.resolve(current, expandPathToken(candidate))
            if (!isInside(abs, root)) return { target: abs, text: segment, kind: 'rm' }
          }
        }
      }
    }
    return undefined
  }

  function clip(text, limit = 500) {
    const s = String(text === undefined || text === null ? '' : text)
    return s.length > limit ? s.slice(0, limit) : s
  }

  function remember(tool, arg, reason) {
    blockedCount += 1
    recent.push({ seq: ++seq, ts: Date.now(), tool, arg: clip(arg), reason })
    if (recent.length > 50) recent.shift()
  }

  function denied(exec) {
    if (!enabled) return undefined
    const tool = exec && exec.name
    const args = exec ? exec.arguments : undefined
    if (tool === 'grep' || tool === 'glob') {
      const rawPath = args && typeof args === 'object' ? args.path : undefined
      if (typeof rawPath !== 'string' || rawPath === '') return undefined
      const root = workspaceRoot(exec)
      const hit = scanTargetHit(rawPath, root, root)
      if (!hit) return undefined
      const reason = `unbounded ${tool} scan: ${hit}`
      remember(tool, rawPath, reason)
      return { reason: `[dsh-guard-lite] denied ${reason}` }
    }
    if (tool !== 'bash' && tool !== 'pwsh') return undefined
    const root = workspaceRoot(exec)
    const command = args && typeof args === 'object' && typeof args.command === 'string' ? args.command : ''
    if (command === '') return undefined
    const hit = inspectSegments(command, root, root, 0)
    if (!hit) return undefined
    const reason = hit.kind === 'rm'
      ? `recursive delete outside workspace: ${hit.target}`
      : `unbounded scan: ${hit.target}`
    remember(tool, command, reason)
    return { reason: `[dsh-guard-lite] denied ${reason} (${hit.text})` }
  }

  if (ctx.tools && typeof ctx.tools.guard === 'function') {
    ctx.effect(() => ctx.tools.guard((exec) => denied(exec)), 'dsh-guard-lite: guard')
  }

  const webServer = service('webServer')
  if (webServer !== undefined && typeof webServer.register === 'function') {
    ctx.effect(() => webServer.register({
      kind: 'prefix',
      path: '/api/guard-lite',
      handler: async (req, res, peer) => {
        const send = (code, body) => {
          res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' })
          res.end(JSON.stringify(body))
        }
        try {
          if (!peer) {
            send(401, { ok: false, error: 'unauthorized' })
            return
          }
          const pathname = new URL(req.url ?? '/', 'http://x').pathname
          if (pathname === '/api/guard-lite/status' && req.method === 'GET') {
            send(200, { ok: true, enabled, blocked: blockedCount, recent: recent.slice().reverse() })
            return
          }
          if (pathname === '/api/guard-lite/toggle' && req.method === 'POST') {
            let raw = ''
            for await (const chunk of req) {
              raw += chunk
              if (raw.length > 16384) { send(413, { ok: false, error: 'body too large' }); return }
            }
            let body
            try { body = JSON.parse(raw) } catch (e) { send(400, { ok: false, error: 'invalid JSON body' }); return }
            if (!body || typeof body.enabled !== 'boolean') { send(400, { ok: false, error: 'enabled must be boolean' }); return }
            enabled = body.enabled
            send(200, { ok: true, enabled, blocked: blockedCount, recent: recent.slice().reverse() })
            return
          }
          send(404, { ok: false, error: 'not found' })
        } catch (e) {
          send(500, { ok: false, error: e instanceof Error ? e.message : String(e) })
        }
      },
    }), 'dsh-guard-lite: route')
  }
}
