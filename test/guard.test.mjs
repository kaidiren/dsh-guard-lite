// dsh-guard-lite 测试：用 fake Cordis context 驱动真实 guard，覆盖工作区边界判定。
import { test } from 'node:test'
import assert from 'node:assert/strict'

const engineUrl = new URL('../lib/index.js', import.meta.url).href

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
  const webServer = { register: (route) => { routes.push(route); return () => {} } }
  const tools = { guard: (fn) => { guards.push(fn); return () => {} } }
  const ctx = {
    tools,
    get(name) {
      if (name === 'webServer') return webServer
      if (name === 'tools') return tools
      if (name === 'connection') return { isAuthenticated: () => options.authenticated !== false }
      if (name === 'sandboxPolicy') {
        if (options.noSandboxPolicy) return undefined
        return { resolve: (request) => { const session = request && request.session; const root = options.sandboxRoot ? options.sandboxRoot(session) : undefined; return { workspaceRoot: root ?? (session && session.header ? session.header.cwd : undefined) ?? process.cwd(), mode: 'workspace-write' } } }
      }
      if (name === 'workingDirectory') {
        return options.workingDirectory === undefined ? undefined : { get: (session) => options.workingDirectory(session) }
      }
      return undefined
    },
    on() { return () => {} },
    effect(fn) { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {} },
    emit() {},
  }
  const mod = await import(engineUrl + '?v=' + Date.now() + Math.random())
  mod.apply(ctx)
  assert.equal(guards.length, 1, 'must register exactly one guard')
  const route = routes.find((r) => r.path === '/api/guard-lite')
  assert.ok(route !== undefined, 'must register /api/guard-lite prefix route')
  async function call(method, url, body) {
    const res = makeRes()
    await route.handler(makeReq(method, url, body === undefined ? undefined : JSON.stringify(body)), res)
    let json
    try { json = JSON.parse(res.body) } catch (e) { json = undefined }
    return { status: res.statusCode, json }
  }
  return { guards, call, route }
}

function agent(root) {
  return { session: { id: 's1', header: { cwd: root } } }
}

function exec(name, args, root) {
  return { name, arguments: args, agent: agent(root) }
}

test('workspace-internal grep command passes, outside scan blocked', async () => {
  const app = await boot()
  const guard = app.guards[0]
  const inside = guard(exec('bash', { command: 'grep -rn foldSurface /work/project/src -n' }, '/work/project'))
  assert.equal(inside, undefined, 'workspace path must pass: ' + JSON.stringify(inside))
  const relInside = guard(exec('bash', { command: 'find . -name x' }, '/work/project'))
  assert.equal(relInside, undefined)
  const outside = guard(exec('bash', { command: 'grep -rn foldSurface /etc/passwd' }, '/work/project'))
  assert.ok(outside && /outside-workspace/.test(outside.reason), 'outside scan must block: ' + JSON.stringify(outside))
})

test('relative escape blocked, quoted path still checked', async () => {
  const app = await boot()
  const guard = app.guards[0]
  const escape = guard(exec('bash', { command: 'find ../../etc -name passwd' }, '/work/project/src'))
  assert.ok(escape && /denied/.test(escape.reason))
  const quoted = guard(exec('bash', { command: 'find "/etc" -name x' }, '/work/project'))
  assert.ok(quoted && /denied/.test(quoted.reason))
})

test('grep/glob file tools: inside passes, outside blocked', async () => {
  const app = await boot()
  const guard = app.guards[0]
  const inside = guard(exec('grep', { pattern: 'foldSurface', path: '/work/project/src' }, '/work/project'))
  assert.equal(inside, undefined, 'grep tool inside must pass: ' + JSON.stringify(inside))
  const outside = guard(exec('grep', { pattern: 'x', path: '/etc/passwd' }, '/work/project'))
  assert.ok(outside && /outside-workspace/.test(outside.reason))
  const globOutside = guard(exec('glob', { pattern: '*.js', path: '/Users/other/proj' }, '/work/project'))
  assert.ok(globOutside && /outside-workspace/.test(globOutside.reason))
})

test('bounded temp and dsh home reads pass for read-only scans; destructive rm outside blocked', async () => {
  const app = await boot()
  const guard = app.guards[0]
  const tmp = guard(exec('bash', { command: 'find /tmp -maxdepth 1 -name x' }, '/work/project'))
  assert.equal(tmp, undefined, 'read-only /tmp scan must pass')
  const rmInside = guard(exec('bash', { command: 'rm -rf node_modules' }, '/work/project'))
  assert.equal(rmInside, undefined, 'relative rm must pass')
  const rmOutside = guard(exec('bash', { command: 'rm -rf /etc/x' }, '/work/project'))
  assert.ok(rmOutside && /recursive delete/.test(rmOutside.reason))
})

test('current workspace root wins over stale header cwd via sandboxPolicy', async () => {
  const app = await boot({ sandboxRoot: () => '/work/project', workingDirectory: () => '/stale-ignored' })
  const guard = app.guards[0]
  const inside = guard(exec('bash', { command: 'grep -rn foldSurface /work/project/src -n' }, '/stale/project'))
  assert.equal(inside, undefined, 'sandboxPolicy root must win: ' + JSON.stringify(inside))
})

test('falls back to header cwd when sandboxPolicy unavailable', async () => {
  const app = await boot({ noSandboxPolicy: true })
  const guard = app.guards[0]
  const inside = guard(exec('bash', { command: 'find /work/src -name x' }, '/work'))
  assert.equal(inside, undefined)
})

test('transparent prefix and nested shell cannot hide outside scan', async () => {
  const app = await boot()
  const guard = app.guards[0]
  const sudoFind = guard(exec('bash', { command: 'sudo find /etc -name passwd' }, '/work/project'))
  assert.ok(sudoFind && /denied/.test(sudoFind.reason))
  const nested = guard(exec('bash', { command: 'bash -c "find /etc -name passwd"' }, '/work/project'))
  assert.ok(nested && /denied/.test(nested.reason))
})

test('status and toggle routes work', async () => {
  const app = await boot()
  const guard = app.guards[0]
  const before = await app.call('GET', '/api/guard-lite/status')
  assert.equal(before.status, 200)
  assert.equal(before.json.enabled, true)
  assert.equal(before.json.blocked, 0)
  const blocked = guard(exec('bash', { command: 'grep -rn x /etc/passwd' }, '/work/project'))
  assert.ok(blocked)
  const after = await app.call('GET', '/api/guard-lite/status')
  assert.equal(after.json.blocked, 1)
  assert.equal(after.json.recent[0].tool, 'bash')
  const off = await app.call('POST', '/api/guard-lite/toggle', { enabled: false })
  assert.equal(off.json.enabled, false)
  const passed = guard(exec('bash', { command: 'grep -rn x /etc/passwd' }, '/work/project'))
  assert.equal(passed, undefined, 'guard disabled must pass everything')
  const bad = await app.call('POST', '/api/guard-lite/toggle', { enabled: 'x' })
  assert.equal(bad.status, 400)
})

test('client bundle loads with lite ids', async () => {
  const fs = await import('node:fs/promises')
  const text = await fs.readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.match(text, /dsh-guard-lite/)
  assert.match(text, /conversation\.input\.right/)
  assert.match(text, /settings\.section/)
  assert.doesNotMatch(text, /PermissionsSettingsPage/)
})
