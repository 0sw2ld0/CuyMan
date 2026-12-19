import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as wait} from 'node:timers/promises'
import {runFlowLoad} from '../flow-load.js'
import {createServer as cuyman} from '../server.js'

async function listen(t, server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  return 'http://127.0.0.1:' + server.address().port
}
const one = {users: 1, iterations: 1, thresholdMs: 10000}
const flow = (...nodes) => ({
  nodes,
  entry: nodes[0].id,
  id: 'demo',
  name: 'Demo',
  timeout: 3,
  zone: 'UTC',
  enabled: false
})
const node = (id, type, props) => ({type, id, name: id, x: 0, y: 0, ...props})
const http = (id, url, props) => node(id, 'http', {url, method: 'GET', body: '', headers: '{}', ...props})
const listFlow = (url, options = {}) =>
  flow(
    http('list', url, {success: 'item'}),
    http('item', url + '/{{id}}', {
      forEach: {from: 'list', path: [], concurrency: 3, ...options},
      bindings: {id: {from: 'list', field: 'json', path: ['0', 'id']}}
    })
  )

test('la CLI mide la guía con paralelo, unión, condición y renovación por usuario', async t => {
  const url = await listen(t, cuyman())
  const args = [
    'cli.js',
    'flow',
    'load',
    'ejemplos/Renovar-401.cuyman.flow.json',
    '--var',
    'baseUrl=' + url + '/api',
    '--users',
    '2',
    '--iterations',
    '2',
    '--pause-ms',
    '100',
    '--p95-ms',
    '10000'
  ]
  const exec = promisify(execFile)
  await assert.rejects(exec(process.execPath, args), e => e.code === 2 && e.stderr.includes('--confirm'))
  const {stdout} = await exec(process.execPath, [...args, '--confirm'])
  const r = JSON.parse(stdout)
  assert.equal(r.stats.count, 4)
  assert.equal(r.ok, true)
  assert.equal(r.services.length, 5)
  const [original, uuid, refresh, yes, no] = r.services
  assert.deepEqual(original.stats.statuses, {401: 4, 200: 4})
  assert.equal(original.stats.errors, 4)
  assert.equal(original.recovered, 4)
  assert.equal(refresh.stats.count, 4)
  assert.equal(uuid.stats.count, 4)
  assert.equal(yes.stats.count, 4)
  assert.equal(no.stats.p95, null)
  for (const {user, iteration} of r.samples) {
    const rows = original.samples.filter(s => s.user === user && s.iteration === iteration)
    assert.deepEqual(
      rows.map(s => s.attempt),
      [1, 2]
    )
  }
  assert.doesNotMatch(stdout, /cuyman-demo|127\.0\.0\.1|Authorization|access_token/)
})

test('renovación sin token conserva un único 401 y el error del servicio de renovación', async t => {
  const url = await listen(
    t,
    createServer((req, res) => {
      res.writeHead(req.url === '/' ? 401 : 200)
      res.end('{}')
    })
  )
  const f = flow(
    http('private', url, {error: 'auth'}),
    http('auth', url + '/refresh', {
      type: 'condition',
      mode: 'refresh',
      tokenPath: 'access_token',
      method: 'POST'
    })
  )
  const report = await runFlowLoad(f, one)
  assert.equal(report.stats.errors, 1)
  assert.equal(report.services[0].stats.count, 1)
  assert.equal(report.services[1].stats.errors, 1)
  assert.equal(report.services[1].samples[0].issue, 'token')
})

test('las listas miden cada intento y conservan la posición y las variables por vuelta', async t => {
  let serial = 0
  const calls = new Map()
  const url = await listen(
    t,
    createServer(async (req, res) => {
      if (req.url === '/') return res.end(JSON.stringify([{id: 'sensible' + ++serial}, {id: 'ok'}]))
      const n = (calls.get(req.url) ?? 0) + 1
      calls.set(req.url, n)
      await wait(20)
      res.writeHead(req.url.startsWith('/sensible') && n === 1 ? 503 : 200)
      res.end('sensible')
    })
  )
  const f = listFlow(url, {retries: 1, retryDelayMs: 0})
  Object.assign(f, {enabled: true, mac: true, cron: '* * * * *'})
  const snapshot = structuredClone(f)
  const progress = []
  const report = await runFlowLoad(
    f,
    {...one, users: 2, iterations: 2, pauseMs: 100},
    {onProgress: p => progress.push(p)}
  )
  assert.deepEqual(f, snapshot)
  assert.equal(report.ok, true)
  const item = report.services[1]
  assert.equal(item.stats.count, 12)
  assert.equal(item.stats.errors, 4)
  assert.ok(item.stats.p95 >= 15)
  assert.equal(item.samples.filter(s => s.item === 1 && s.attempt === 2).length, 4)
  assert.equal(calls.size, 5)
  assert.ok(progress.length && progress.every(p => !p.services[0].samples))
  assert.doesNotMatch(JSON.stringify([progress, report]), /sensible|127\.0\.0\.1/)
})

test('las ramas comparten el límite de concurrencia y se mide el reintento de la rama fallida', async t => {
  let active = 0,
    peak = 0,
    errors = 0
  const url = await listen(
    t,
    createServer(async (req, res) => {
      peak = Math.max(peak, ++active)
      await wait(20)
      active--
      res.writeHead(req.url === '/a' && errors++ === 0 ? 503 : 200)
      res.end()
    })
  )
  const f = flow(
    node('p', 'parallel', {success: 'a', error: 'b', join: 'j', retries: 1, retryDelayMs: 0}),
    http('a', url + '/a', {success: 'j'}),
    http('b', url + '/b', {success: 'j'}),
    node('j', 'join', {policy: 'all'})
  )
  const r = await runFlowLoad(f, {...one, users: 12})
  assert.ok(peak > 1 && peak <= 20)
  assert.equal(r.ok, true)
  assert.deepEqual(
    r.services.map(s => s.stats.count),
    [13, 12]
  )
  assert.equal(r.services[0].stats.errors, 1)
})

test('el umbral del paso puede marcar un 200 como error y el paso siguiente queda sin muestras', async t => {
  const url = await listen(
    t,
    createServer(async (req, res) => {
      await wait(25)
      res.end()
    })
  )
  const f = flow(http('slow', url, {success: 'next', threshold: 1, slowAsError: true}), http('next', url))
  const r = await runFlowLoad(f, one)
  assert.equal(r.ok, false)
  assert.equal(r.services[0].stats.slow, 1)
  assert.equal(r.services[0].samples[0].issue, 'threshold')
  assert.equal(r.services[1].stats.mean, null)
})

test('lista vacía, inválida y límite global distinguen omisiones de fallos y detienen el trabajo', async t => {
  let response = '[]'
  const url = await listen(
    t,
    createServer((req, res) => res.end(response))
  )
  const f = listFlow(url, {concurrency: 1})
  const empty = await runFlowLoad(f, one)
  assert.equal(empty.services[1].skipped, 1)
  assert.equal(empty.services[1].stats.count, 0)
  response = '{}'
  const invalid = await runFlowLoad(f, one)
  assert.equal(invalid.services[1].listErrors, 1)
  assert.equal(invalid.stats.errors, 1)
  response = JSON.stringify(Array(600).fill({}))
  const limited = await runFlowLoad(f, one)
  assert.equal(limited.state, 'budget')
  assert.equal(limited.stats.count, 0)
  assert.equal(limited.services[1].stats.count, 499)
  assert.deepEqual(limited.services[1].stats.statuses, {input: 499})
})

test('detener conserva tiempos de servicios terminados y excluye el flujo incompleto', async t => {
  const controller = new AbortController()
  const url = await listen(
    t,
    createServer((req, res) => (req.url === '/' ? res.end() : controller.abort()))
  )
  const r = await runFlowLoad(flow(http('a', url, {success: 'b'}), http('b', url + '/slow')), one, {
    signal: controller.signal
  })
  assert.equal(r.state, 'cancelled')
  assert.equal(r.stats.count, 0)
  assert.deepEqual(
    r.services.map(s => s.stats.count),
    [1, 0]
  )
})

test('Bash requiere consentimiento adicional y solo se exportan tiempos y códigos', async t => {
  const f = flow(node('a', 'bash', {command: 'printf sensible', success: 'b'}), node('b', 'bash', {command: 'exit 3'}))
  const url = await listen(t, cuyman())
  const html = await (await fetch(url)).text()
  const token = html.match(/name="cuyman" content="([^"]+)"/)[1]
  const submit = allowBash =>
    fetch(url + '/load', {
      method: 'POST',
      headers: {Origin: url, 'Content-Type': 'application/json', 'X-CuyMan': token, 'Sec-Fetch-Site': 'same-origin'},
      body: JSON.stringify({
        action: 'start',
        id: crypto.randomUUID(),
        plan: one,
        confirmed: true,
        flow: f,
        allowBash
      })
    })
  assert.equal((await submit('true')).status, 400)
  const response = await (await submit(true)).text()
  assert.doesNotMatch(response, /sensible|printf/)
  const r = JSON.parse(response.trim().split('\n').at(-1))
  assert.equal(r.stats.errors, 1)
  assert.equal(r.services[0].stats.errors, 0)
  assert.deepEqual(r.services[1].stats.statuses, {'exit 3': 1})
})
