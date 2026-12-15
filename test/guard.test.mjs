// dsh-guard-lite 测试：用 fake Cordis context 驱动真实 guard，覆盖广度判据。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { homedir } from 'node:os'
import path from 'node:path'

const engineUrl = new URL('../lib/index.js', import.meta.url).href
const HOME = process.env.HOME || homedir()

function makeRes() {
  return {
    statusCode: 0,
    body: '',
    headers: {},
    writeHead(code, headers) { this.statusCode = code; if (headers !== undefined) this.headers = headers; return this },
    end(chunk) { if (chunk !== undefined) this.body += String(chunk) },
  }
}

function makeReq(method, url, body) {
  const req = { method, url, headers: {} }
  req[Symbol.asyncIterator] = async function* () { if (body !== undefined) yield Buffer.from(body, 'utf8') }
  return req
}

async function boot(options = {}) {
  const routes = []
  const guards = []
  const effects = []
  const counter = { resolves: 0 }
  const webServer = { register: (route) => { routes.push(route); return () => { const at = routes.indexOf(route); if (at >= 0) routes.splice(at, 1) } } }
  const tools = { guard: (fn) => { guards.push(fn); return () => { const at = guards.indexOf(fn); if (at >= 0) guards.splice(at, 1) } } }
  const ctx = {
    tools,
    get(name) {
      if (name === 'webServer') return webServer
      if (name === 'tools') return tools
      if (name === 'sandboxPolicy') {
        if (options.noSandboxPolicy) return undefined
        return { resolve: (request) => { counter.resolves += 1; const session = request && request.session; const root = options.sandboxRoot ? options.sandboxRoot(session) : undefined; return { workspaceRoot: root ?? (session && session.header ? session.header.cwd : undefined) ?? process.cwd(), mode: 'workspace-write' } } }
      }
      if (name === 'workingDirectory') {
        return options.workingDirectory === undefined ? undefined : { get: (session) => options.workingDirectory(session) }
      }
      return undefined
    },
    on() { return () => {} },
    effect(fn) { const dispose = fn(); const effectDispose = typeof dispose === 'function' ? dispose : () => {}; effects.push(effectDispose); return effectDispose },
    emit() {},
  }
  const mod = await import(engineUrl + '?v=' + Date.now() + Math.random())
  mod.apply(ctx)
  assert.equal(guards.length, 1, 'must register exactly one guard')
  const route = routes.find((r) => r.path === '/api/guard-lite')
  assert.ok(route !== undefined, 'must register /api/guard-lite prefix route')
  async function call(method, url, body, peer = {}) {
    const res = makeRes()
    await route.handler(makeReq(method, url, body === undefined ? undefined : JSON.stringify(body)), res, peer)
    let json
    try { json = JSON.parse(res.body) } catch (e) { json = undefined }
    return { status: res.statusCode, json }
  }
  return { guards, call, route, routes, effects, counter }
}

const WORK = '/work/project'

function agent(root) {
  return { session: { id: 's1', header: { cwd: root } } }
}

function exec(name, args, root = WORK) {
  return { name, arguments: args, agent: agent(root) }
}

async function guardOf(options) {
  const app = await boot(options)
  return app.guards[0]
}

test('targeted single-file read of host source passes (regression: agent.ts)', async () => {
  const guard = await guardOf()
  const command = "grep -n 'completed\|toolUse\|stop\|endTurn' " + HOME + '/.nvm/versions/node/v26.13.1/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-agent-loop/src/agent.ts | head -60'
  const denied = guard(exec('bash', { command }))
  assert.equal(denied, undefined, 'a targeted file read must pass: ' + JSON.stringify(denied))
})

test('scanning another project directory passes (owner decision)', async () => {
  const guard = await guardOf()
  const other = path.join(HOME, 'code', 'tick-stock-panel')
  const denied = guard(exec('bash', { command: 'grep -rn TickFlow ' + other }))
  assert.equal(denied, undefined, 'another project directory must pass: ' + JSON.stringify(denied))
})

test('workspace-internal paths pass, including absolute ones', async () => {
  const guard = await guardOf()
  assert.equal(guard(exec('bash', { command: 'grep -rn foldSurface ' + WORK + '/src' })), undefined)
  assert.equal(guard(exec('bash', { command: 'find . -name x' })), undefined)
  assert.equal(guard(exec('bash', { command: 'find ' + WORK + ' -name x' })), undefined)
})

test('whole-disk and whole-system-dir scans are blocked', async () => {
  const guard = await guardOf()
  for (const command of ['find / -name x', 'find /etc -name passwd', 'grep -rn root: /etc', 'rg -l root /']) {
    const denied = guard(exec('bash', { command }))
    assert.ok(denied && /unbounded scan/.test(denied.reason), command + ' must be blocked: ' + JSON.stringify(denied))
  }
})

test('a single system file is a bounded read and passes', async () => {
  const guard = await guardOf()
  assert.equal(guard(exec('bash', { command: 'grep root: /etc/passwd' })), undefined, 'a single file read is bounded')
})

test('grep/glob tools: breadth roots blocked, everything else passes', async () => {
  const guard = await guardOf()
  assert.ok(guard(exec('grep', { pattern: 'x', path: '/etc' })))
  assert.ok(guard(exec('glob', { pattern: '*.js', path: '/etc' })))
  assert.equal(guard(exec('grep', { pattern: 'x', path: '/etc/passwd' })), undefined, 'a single file is bounded')
  assert.equal(guard(exec('grep', { pattern: 'foldSurface', path: WORK + '/src' })), undefined)
  assert.equal(guard(exec('glob', { pattern: '*.js', path: path.join(HOME, 'code', 'other') })), undefined, 'another project dir passes')
})

test('bounded temp dirs and dsh home pass, outer deletes stay blocked', async () => {
  const guard = await guardOf()
  assert.equal(guard(exec('bash', { command: 'find /tmp -maxdepth 1 -name x' })), undefined, '/tmp is bounded')
  assert.equal(guard(exec('bash', { command: 'find ' + HOME + '/.dsh -maxdepth 2 -name x' })), undefined, 'dsh home is bounded')
  assert.equal(guard(exec('bash', { command: 'rm -rf node_modules' })), undefined, 'relative rm passes')
  assert.ok(guard(exec('bash', { command: 'rm -rf /etc/x' })), 'outer absolute rm blocked')
  assert.ok(guard(exec('bash', { command: 'rm -rf ~/.dsh' })), 'deleting dsh home blocked')
})

test('wrappers and nested shells cannot hide a whole-disk scan', async () => {
  const guard = await guardOf()
  assert.ok(guard(exec('bash', { command: 'sudo find /etc -name passwd' })))
  assert.ok(guard(exec('bash', { command: 'bash -c "find /etc -name passwd"' })))
  assert.ok(guard(exec('bash', { command: 'cd /etc && find . -name passwd' })))
  assert.ok(guard(exec('bash', { command: 'find ~ -name x' })), 'home root is a breadth root')
})

test('the workspace root itself is never a whole-disk scan', async () => {
  const guard = await guardOf()
  const asHome = guard(exec('bash', { command: 'find ' + HOME + ' -name x' }, HOME))
  assert.equal(asHome, undefined, 'inside the workspace passes even for a breadth root path')
})

test('sandboxPolicy root wins over a stale header cwd', async () => {
  const guard = await guardOf({ sandboxRoot: () => WORK })
  const denied = guard(exec('bash', { command: 'grep -rn foldSurface ' + WORK + '/src' }, '/stale/project'))
  assert.equal(denied, undefined, 'sandboxPolicy root must win: ' + JSON.stringify(denied))
})

test('falls back to header cwd when sandboxPolicy is unavailable', async () => {
  const guard = await guardOf({ noSandboxPolicy: true })
  assert.equal(guard(exec('bash', { command: 'find ' + WORK + '/src -name x' }, WORK)), undefined)
})

test('status and toggle routes work', async () => {
  const app = await boot()
  const guard = app.guards[0]
  const before = await app.call('GET', '/api/guard-lite/status')
  assert.equal(before.status, 200)
  assert.equal(before.json.enabled, true)
  assert.equal(before.json.blocked, 0)
  assert.ok(guard(exec('bash', { command: 'grep -rn x /etc' })))
  const after = await app.call('GET', '/api/guard-lite/status')
  assert.equal(after.json.blocked, 1)
  assert.equal(after.json.recent[0].tool, 'bash')
  const off = await app.call('POST', '/api/guard-lite/toggle', { enabled: false })
  assert.equal(off.json.enabled, false)
  assert.equal(guard(exec('bash', { command: 'grep -rn x /etc' })), undefined, 'disabled guard passes everything')
  const bad = await app.call('POST', '/api/guard-lite/toggle', { enabled: 'x' })
  assert.equal(bad.status, 400)
})

test('client bundle exposes the lite ids only', async () => {
  const fs = await import('node:fs/promises')
  const text = await fs.readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.match(text, /dsh-guard-lite/)
  assert.match(text, /conversation\.input\.right/)
  assert.match(text, /settings\.section/)
  assert.match(text, /const inject = \['slots'\]/)
  assert.doesNotMatch(text, /PermissionsSettingsPage/)
})

test('nested shells expose cd tracking and separators inside bash -c / eval', async () => {
  const guard = await guardOf()
  assert.ok(guard(exec('bash', { command: 'bash -c "cd /etc; find . -name passwd"' })))
  assert.ok(guard(exec('bash', { command: "bash -c 'cd /etc && grep -rn x .'" })))
  assert.ok(guard(exec('bash', { command: 'eval "cd /etc; find . -name passwd"' })))
  assert.ok(guard(exec('bash', { command: 'bash -c "echo x | find /etc -name passwd"' })))
  assert.ok(guard(exec('bash', { command: 'bash -c "grep \'a;b\' /etc"' })))
  assert.equal(guard(exec('bash', { command: 'bash -c "grep -rn foldSurface /work/project/src"' })), undefined)
})

test('transparent prefixes with options and assignments cannot hide a scan', async () => {
  const guard = await guardOf()
  for (const command of ['env -i find /etc -name x', 'FOO=1 find /etc -name x', 'env FOO=1 find /etc -name x', 'sudo -u root find /etc -name x', 'sudo -i find /etc -name x', 'nice -n 10 find /etc -name x']) {
    assert.ok(guard(exec('bash', { command })), command + ' must be blocked')
  }
  assert.equal(guard(exec('bash', { command: 'time grep -rn foldSurface /work/project/src' })), undefined)
})

test('scans defaulting to a breadth cwd are blocked; bounded cwd passes', async () => {
  const guard = await guardOf()
  assert.ok(guard(exec('bash', { command: 'cd /etc && grep -rn pattern' })))
  assert.ok(guard(exec('bash', { command: 'cd /etc && find -name passwd' })))
  assert.ok(guard(exec('bash', { command: 'cd /etc && grep --context 2 -rn pattern' })))
  assert.equal(guard(exec('bash', { command: 'cd /tmp && grep -rn pattern' })), undefined)
})

test('cd without target, case variants and tilde-user resolve to breadth roots', async () => {
  const guard = await guardOf()
  assert.ok(guard(exec('bash', { command: 'cd; find . -name x' })))
  assert.ok(guard(exec('bash', { command: 'find /ETC -name x' })))
  assert.ok(guard(exec('bash', { command: 'find ~' + path.basename(HOME) + ' -name x' })))
  assert.equal(guard(exec('bash', { command: 'find /etc/passwd -name x' })), undefined)
})

test('workspace root resolves only for guarded tools', async () => {
  const app = await boot()
  const guard = app.guards[0]
  guard(exec('read', { path: WORK + '/src/a.ts' }))
  guard(exec('run_code', { code: 'x' }))
  assert.equal(app.counter.resolves, 0)
  assert.ok(guard(exec('bash', { command: 'find / -name x' })))
  assert.equal(app.counter.resolves, 1)
})

test('unloading effects removes the guard and the route (hot reload)', async () => {
  const app = await boot()
  assert.equal(app.guards.length, 1)
  assert.equal(app.routes.length, 1)
  for (const dispose of [...app.effects].reverse()) dispose()
  assert.equal(app.guards.length, 0)
  assert.equal(app.routes.length, 0)
})

test('routes require an admitted peer and cap the toggle body', async () => {
  const app = await boot()
  const anonymous = await app.call('GET', '/api/guard-lite/status', undefined, null)
  assert.equal(anonymous.status, 401)
  const big = await app.call('POST', '/api/guard-lite/toggle', { enabled: false, pad: 'x'.repeat(20000) })
  assert.equal(big.status, 413)
})
