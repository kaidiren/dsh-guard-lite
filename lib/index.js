import { homedir } from 'node:os'
import path from 'node:path'

export const name = 'guard-lite-engine'
export const inject = ['tools', 'webServer']

// dsh-guard-lite：只做一件事——拦住绕出当前工作区的全局 find/grep/rg 与危险 rm。
// 判定只依赖官方 sandboxPolicy 的 workspaceRoot，不再维护规则状态、审计文件或自创规则语法。
const SCAN_HEADS = new Set(['find', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'fd'])
const READ_ONLY_HEADS = new Set([
  'find', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'fd', 'ls', 'cat', 'head', 'tail', 'wc', 'stat', 'file', 'du', 'df', 'tree',
  'sed', 'awk', 'jq', 'realpath', 'dirname', 'basename', 'md5', 'shasum', 'cksum', 'sort', 'uniq', 'tr', 'diff',
])
const FILE_SCAN_TOOLS = new Set(['grep', 'glob'])
const SCOPED_TEMP_ROOTS = ['/tmp', '/private/tmp', '/var/folders']
const QUOTED_SEPARATOR = '\u0001'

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

  function scopedRoots() {
    const home = process.env.HOME || homedir()
    const roots = [path.join(home, '.dsh'), ...SCOPED_TEMP_ROOTS]
    const envHome = process.env.DSH_HOME && process.env.DSH_HOME.trim()
    if (envHome) roots.push(path.resolve(envHome))
    return roots
  }

  function isScopedPath(abs) {
    if (abs === '/dev/null' || abs === '/dev/stdout' || abs === '/dev/stderr') return true
    return scopedRoots().some((dir) => abs === dir || abs.startsWith(dir + '/'))
  }

  function expandPathToken(token) {
    const home = process.env.HOME || homedir()
    if (token === '~') return home
    if (token.startsWith('~/')) return path.join(home, token.slice(2))
    return token
      .replace(/^\$\{HOME\}(?=\/|$)/, home)
      .replace(/^\$HOME(?=\/|$)/, home)
      .replace(/^\$\{PWD\}(?=\/|$)/, process.cwd())
      .replace(/^\$PWD(?=\/|$)/, process.cwd())
  }

  function resolveForCheck(token, currentDir) {
    return path.resolve(currentDir, expandPathToken(token))
  }

  function outsideWorkspace(token, currentDir, root, allowScoped) {
    const abs = resolveForCheck(token, currentDir)
    if (allowScoped && isScopedPath(abs)) return null
    return isInside(abs, root) ? null : abs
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
    const home = process.env.HOME || homedir()
    return text
      .replace(/\$\{HOME\}/g, home)
      .replace(/\$HOME(?![A-Za-z0-9_])/g, home)
      .replace(/\$\{PWD\}/g, cwd)
      .replace(/\$PWD(?![A-Za-z0-9_])/g, cwd)
      .replace(/(^|[\s;|&(])~(?=\/|\s|[;|&)]|$)/g, (match, lead) => lead + home)
  }

  const TRANSPARENT_PREFIX = /^(?:(?:sudo|env|command|exec|nohup|nice|stdbuf|time)\s+)+/i
  const TIMEOUT_PREFIX = /^timeout\s+(?:-\S+\s+)*\d+(?:\.\d+)?[smhd]?\s+/i
  function stripTransparentPrefix(segment) {
    let out = segment.trim()
    for (let i = 0; i < 4; i += 1) {
      const before = out
      out = out.replace(TRANSPARENT_PREFIX, '').replace(TIMEOUT_PREFIX, '')
      if (out === before) break
    }
    return out.trim()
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
        continue
      }
      if ((head === 'bash' || head === 'sh' || head === 'zsh' || head === 'dash') && tokens.some((t) => t === '-c')) {
        const at = tokens.indexOf('-c')
        const inner = tokens.slice(at + 1).join(' ')
        const denied = inspectSegments(inner, root, current, depth + 1)
        if (denied) return denied
        continue
      }
      if (head === 'eval') {
        const denied = inspectSegments(tokens.slice(1).join(' '), root, current, depth + 1)
        if (denied) return denied
        continue
      }
      if (SCAN_HEADS.has(head)) {
        const paths = head === 'find' ? findRoots(tokens) : searchPaths(tokens)
        const allowScoped = READ_ONLY_HEADS.has(head)
        for (const candidate of paths) {
          const outside = outsideWorkspace(candidate, current, root, allowScoped)
          if (outside) return { target: outside, text: segment }
        }
        continue
      }
      if (head === 'rm') {
        const { recursive, force, targets } = rmTargets(tokens)
        if (recursive && force) {
          for (const candidate of targets) {
            const outside = outsideWorkspace(candidate, current, root, false)
            if (outside) return { target: outside, text: segment, kind: 'rm' }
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
    const root = workspaceRoot(exec)
    if (tool === 'grep' || tool === 'glob') {
      const rawPath = args && typeof args === 'object' ? args.path : undefined
      if (typeof rawPath !== 'string' || rawPath === '') return undefined
      const outside = outsideWorkspace(rawPath, root, root, true)
      if (!outside) return undefined
      const reason = `outside-workspace ${tool} path: ${outside}`
      remember(tool, rawPath, reason)
      return { reason: `[dsh-guard-lite] denied ${reason}` }
    }
    if (tool !== 'bash' && tool !== 'pwsh') return undefined
    const command = args && typeof args === 'object' && typeof args.command === 'string' ? args.command : ''
    if (command === '') return undefined
    const hit = inspectSegments(command, root, root, 0)
    if (!hit) return undefined
    const reason = hit.kind === 'rm'
      ? `recursive delete outside workspace: ${hit.target}`
      : `outside-workspace scan path: ${hit.target}`
    remember(tool, command, reason)
    return { reason: `[dsh-guard-lite] denied ${reason} (${hit.text})` }
  }

  if (ctx.tools && typeof ctx.tools.guard === 'function') {
    ctx.tools.guard((exec) => denied(exec))
  }

  const webServer = service('webServer')
  if (webServer !== undefined && typeof webServer.register === 'function') {
    ctx.effect(() => webServer.register({
      kind: 'prefix',
      path: '/api/guard-lite',
      handler: async (req, res) => {
        const send = (code, body) => {
          res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' })
          res.end(JSON.stringify(body))
        }
        try {
          const connection = ctx.get('connection')
          if (connection && typeof connection.isAuthenticated === 'function' && !connection.isAuthenticated(req)) {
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
            for await (const chunk of req) raw += chunk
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
