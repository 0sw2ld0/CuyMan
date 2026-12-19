import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {executeFlow, validateFlow} from '../workflows.js'
import {runFlow} from '../flow-client.js'
import {shareFlow} from '../flow-share.js'
import {matches} from '../flow-control.js'

async function api(t, handle) {
  const log = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const row = {url: req.url, method: req.method, auth: req.headers.authorization, trace: req.headers.trace, body}
    log.push(row)
    const [status, data] = await handle(row, log)
    res.writeHead(status)
    res.end(JSON.stringify(data))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  return {log, url: 'http://127.0.0.1:' + server.address().port}
}
const node = (id, type, props = {}) => ({id, name: id, type, x: 10, y: 10, success: '', error: '', ...props})
const http = (id, url, success = '', error = '') =>
  node(id, 'http', {method: 'GET', url, body: '', headers: '{}', success, error})
const flow = (...nodes) => ({
  nodes,
  entry: nodes[0].id,
  id: 'demo',
  name: 'Demo',
  timeout: 3,
  zone: 'UTC',
  enabled: false
})
function privateFlow(url) {
  const a = http('a', url + '/privado?id={{id}}', 'ok', 'refresh')
  Object.assign(a, {
    method: 'PUT',
    headers: '{"authorization":"Bearer viejo","trace":"{{id}}"}',
    body: '{"id":"{{id}}"}',
    bindings: {id: {value: '42'}}
  })
  const refresh = node('refresh', 'condition', {
    mode: 'refresh',
    method: 'POST',
    tokenPath: 'data.access_token',
    url: url + '/refresh',
    body: '{"refresh_token":"{{secreto}}"}',
    bindings: {secreto: {value: 'clave-demo'}},
    headers: '{}',
    error: 'fail'
  })
  const ok = http('ok', url + '/ok?id={{id}}')
  ok.bindings = {id: {from: 'a', field: 'json', path: ['id']}}
  return flow(a, refresh, ok, http('fail', url + '/error'))
}
test('401 → renovación privada → misma solicitud recuperada y JSON actualizado, sin emitir error', async t => {
  const {url, log} = await api(t, ({auth, url}) =>
    url === '/refresh'
      ? [200, {data: {access_token: 'nuevo123'}}]
      : auth === 'Bearer viejo'
        ? [401, {}]
        : [200, {id: 9, echo: auth}]
  )
  const f = privateFlow(url),
    events = []
  assert.equal(await executeFlow(f, new AbortController().signal, (s, n, d) => events.push([s, n.id, d])), 'success')
  assert.deepEqual(
    log.map(r => r.url),
    ['/privado?id=42', '/refresh', '/privado?id=42', '/ok?id=9']
  )
  assert.deepEqual(log[2], {...log[0], auth: 'Bearer nuevo123'})
  assert.equal(log[1].body, '{"refresh_token":"clave-demo"}')
  assert(!events.some(([s]) => s === 'error'))
  assert(events.some(([s, id]) => s === 'recovered' && id === 'a'))
  assert.doesNotMatch(JSON.stringify(events), /nuevo123|clave-demo/)
  assert.match(f.nodes[0].headers, /viejo/)
  f.nodes[1].body = '{"refresh_token":"literal"}'
  const shared = shareFlow({action: 'exportFlow', flow: f})
  assert.doesNotMatch(JSON.stringify(shared), /viejo|literal|clave-demo/)
  assert.equal(
    shareFlow({action: 'importFlow', document: shared.document}).draft.nodes[1].tokenPath,
    'data.access_token'
  )
})
test('403, segundo 401, token ausente y fallo de renovación conservan el error sin bucle', async t => {
  for (const [code, reply, count] of [
    [403, [200, {}], 2],
    [401, [200, {data: {access_token: 'nuevo'}}], 4],
    [401, [200, {}], 3],
    [401, [500, {}], 3]
  ]) {
    const {url, log} = await api(t, r => (r.url === '/refresh' ? reply : r.url === '/error' ? [200, {}] : [code, {}]))
    const report = await runFlow(privateFlow(url))
    assert.equal(report.ok, false)
    assert.equal(report.counts.recovered, 0)
    assert.equal(log.length, count)
    assert.equal(log.at(-1).url, '/error')
  }
})
function parallel(url, policy = 'all') {
  return flow(
    node('p', 'parallel', {success: 'a', error: 'b', join: 'j'}),
    http('a', url + '/a', 'j'),
    http('b', url + '/b', 'j'),
    node('j', 'join', {policy, success: 'test', error: 'err'}),
    node('test', 'condition', {mode: 'route', rule: 'json', path: 'B.ok', equals: 'true', success: 'yes', error: 'no'}),
    ...['yes', 'no', 'err'].map(id => http(id, url + '/' + id))
  )
}
test('dos solicitudes se solapan, unión espera a ambas y dispara una sola continuación', async t => {
  let release
  const gate = new Promise(r => {
    release = r
  })
  const {url, log} = await api(t, async r => {
    if (r.url === '/a') await gate
    if (r.url === '/b') release()
    return [200, {v: r.url.slice(1)}]
  })
  const f = parallel(url)
  const yes = f.nodes.find(n => n.id === 'yes')
  yes.url += '?a={{a}}&b={{b}}'
  yes.bindings = {a: {from: 'a', field: 'json', path: ['v']}, b: {from: 'b', field: 'json', path: ['v']}}
  const report = await runFlow(
    shareFlow({action: 'importFlow', document: shareFlow({action: 'exportFlow', flow: f}).document}).draft
  )
  assert.equal(report.ok, true)
  assert.equal(report.results.filter(r => r.id === 'j').length, 1)
  assert.equal(log.length, 3)
  assert.equal(log.at(-1).url, '/yes?a=a&b=b')
  f.nodes[2].success = 'a'
  assert.throws(() => validateFlow(f), /separadas/)
})
test('unión por todas o una, con salida condicional tras un fallo', async t => {
  const {url, log} = await api(t, r => [r.url === '/b' ? 500 : 200, {}])
  assert.equal((await runFlow(parallel(url))).ok, false)
  assert.equal(log.at(-1).url, '/err')
  assert.equal((await runFlow(parallel(url, 'any'))).ok, true)
  assert.equal(log.at(-1).url, '/no')
})
test('reintento acotado, tiempo agotado, cancelación y fallo anterior independiente', async t => {
  const {url, log} = await api(t, (r, log) => [r.url === '/bad' ? 403 : log.length === 1 ? 503 : 200, {}])
  const c = node('c', 'condition', {mode: 'retry', rule: 'status', codes: '500-599', delay: 0, attempts: 2})
  const f = flow(http('a', url, '', 'c'), c)
  assert.equal((await runFlow(f)).counts.recovered, 1)
  assert.equal(log.length, 2)
  assert(matches({rule: 'timeout'}, {status: -1, output: 'Tiempo de espera agotado.'}))
  log.length = 0
  c.delay = 10000
  const abort = new AbortController()
  assert.equal(
    await executeFlow(f, abort.signal, (s, n) => {
      if (s === 'start' && n.id === 'c') abort.abort()
    }),
    'cancelled'
  )
  assert.equal(log.length, 1)
  const other = await api(t, r =>
    r.url === '/bad'
      ? [403, {}]
      : r.url === '/refresh'
        ? [200, {data: {access_token: 'nuevo123'}}]
        : r.auth === 'Bearer viejo'
          ? [401, {}]
          : [200, {id: 9}]
  )
  const p = privateFlow(other.url)
  p.nodes.unshift(http('before', other.url + '/bad', '', 'a'))
  p.entry = 'before'
  const report = await runFlow(p)
  assert.equal(report.counts.recovered, 1)
  assert.equal(report.ok, false)
})
