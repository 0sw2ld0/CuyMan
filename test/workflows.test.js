import {test} from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {once} from 'node:events'
import {mkdtemp, stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {requirements} from '../public/flow-vars.js'
import {executeFlow, validateFlow, workflows} from '../workflows.js'

const shell = (id, command) => ({id, type: 'bash', name: id, x: 0, y: 0, command})
const flow = nodes => ({
  id: 'demo',
  entry: nodes[0].id,
  name: 'Prueba',
  nodes,
  timeout: 3,
  enabled: false,
  cron: '*/5 * * * *',
  zone: 'America/Lima'
})
async function service(t) {
  const app = http.createServer((req, res) => {
    res.setHeader('Set-Cookie', 'token=oculto')
    res.setHeader('Content-Type', 'application/json')
    setTimeout(() => res.end(JSON.stringify({result: 'ok', password: 'secreto'})), 65)
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => app.close())
  return {
    id: 'a',
    name: 'Estado',
    type: 'http',
    method: 'GET',
    url: 'http://127.0.0.1:' + app.address().port + '/?token=privado',
    headers: '{"Authorization":"Bearer prueba"}',
    body: '',
    x: 0,
    y: 0,
    threshold: 10
  }
}
test('valida cron, referencias, ciclos y umbrales', () => {
  const f = flow([shell('a', 'printf ok')])
  validateFlow(f)
  assert.throws(() => validateFlow({...f, enabled: true, cron: 'wrong'}), /cinco/)
  assert.throws(() => validateFlow({...f, entry: 'absent'}), /destino/)
  f.nodes[0].success = 'a'
  assert.throws(() => validateFlow(f), /ciclo/)
})
test('detecta servicios lentos y permite convertir la alerta en ruta de error', async t => {
  const n = await service(t)
  for (const strict of [false, true]) {
    const log = []
    const f = flow([
      {...n, slowAsError: strict, success: 'ok', error: 'bad'},
      shell('ok', 'printf "%s" "$CUYMAN_PREVIOUS_STATUS"'),
      shell('bad', 'printf error')
    ])
    const state = await executeFlow(f, new AbortController().signal, (state, node, info) =>
      log.push({state, node, info})
    )
    assert.equal(state, strict ? 'error' : 'success')
    assert.equal(log[1].info.slow, true)
    assert.ok(log[1].info.ms >= 60)
    assert.equal(log[3].info.output, strict ? 'error' : '200')
    assert.equal(log[1].info.details.request.headers.Authorization, '***')
    assert.equal(log[1].info.details.response.body.password, '***')
    assert.equal(log[1].info.details.response.headers.find(([k]) => k === 'Set-Cookie')[1], '***')
    assert.ok(!log[1].info.details.request.url.includes('privado'))
  }
})
test('separación entre código y datos Bash, salida de error y cancelación', async () => {
  const events = []
  const f = flow([
    {...shell('a', `printf '%s' '$(printf literal)'`), success: 'b'},
    shell('b', 'printf "%s" "$CUYMAN_PREVIOUS_OUTPUT" >&2; exit 3')
  ])
  const result = await executeFlow(f, new AbortController().signal, (s, n, d) => events.push(d))
  assert.equal(result, 'error')
  assert.equal(events[3].status, 3)
  assert.equal(events[3].details.stderr, '$(printf literal)')
  const controller = new AbortController()
  const pending = executeFlow(flow([shell('stop', 'sleep 4')]), controller.signal, () => {})
  controller.abort()
  assert.equal(await pending, 'cancelled')
})
test('persiste horario, datos de ejecución, avisa de inicio, lentitud y fin y evita solapamiento', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cuyman-test-'))
  const notifications = []
  const opts = {dir, port: 1234, notify: (title, msg) => notifications.push({title, msg})}
  let m = workflows(opts)
  t.after(() => m.close())
  const f = {...flow([await service(t)]), enabled: true, cron: '0 9 * * 1-5'}
  const next = m.handle({action: 'save', flow: f}).next.demo
  assert.ok(next > Date.now())
  assert.equal((await stat(join(dir, 'flows-1234.json'))).mode & 0o777, 0o600)
  m.handle({action: 'run', id: 'demo'})
  assert.throws(() => m.handle({action: 'run', id: 'demo'}), /ejecución/)
  for (let i = 0; i < 100 && m.handle({action: 'status'}).running.length; i++) await wait(20)
  assert.deepEqual(
    notifications.map(n => n.title),
    ['CuyMan · Inicio', 'CuyMan · Servicio lento', 'CuyMan · Finalizado']
  )
  m.close()
  m = workflows(opts)
  const history = m.handle({action: 'list'})
  assert.equal(history.flows.length, 1)
  const e = history.events.find(e => e.slow)
  assert.equal(e.threshold, 10)
  const info = m.handle({action: 'detail', id: e.id})
  assert.equal(info.details.response.body.result, 'ok')
  assert.equal(info.event.cron, f.cron)
  assert.equal(m.handle({action: 'delete', id: f.id}).flows.length, 0)
})

test('variables de HTTP y Bash, valores fijos, JSON, cabeceras y protección del historial', async t => {
  const serviceNode = await service(t)
  const final = {
    ...serviceNode,
    id: 'c',
    method: 'POST',
    url: '{{baseUrl}}/{{id}}',
    headers: '{"X-Test":"{{token}}"}',
    body: '{"dato":"{{id}}"}',
    bindings: {
      baseUrl: {value: serviceNode.url.split('/?')[0]},
      id: {from: 'a', field: 'json', path: 'result'},
      token: {value: 'confidencial'}
    }
  }
  const middle = {
    ...shell('b', 'printf "%s" "$CUYMAN_VAR_id"'),
    bindings: {id: {from: 'a', field: 'json', path: 'result'}},
    success: 'c'
  }
  const f = flow([{...serviceNode, success: 'b'}, middle, final])
  const logs = []
  assert.equal(
    await executeFlow(f, new AbortController().signal, (s, n, d) => {
      if (d) logs.push(d)
    }),
    'success'
  )
  assert.equal(logs[1].output, 'ok')
  assert.equal(logs[2].details.request.body.dato, 'ok')
  assert.equal(logs[2].details.request.headers['X-Test'], '***')
  assert.match(logs[2].details.request.url, /\/ok$/)
  final.bindings.id.path = 'inexistente'
  const failed = []
  assert.equal(await executeFlow(f, new AbortController().signal, (s, n, d) => failed.push(d)), 'error')
  assert.match(failed.at(-1).output, /inexistente/)
  assert.equal(failed.at(-1).details.request, undefined)
})

test('un paso HTTP genera datos de prueba sin pedirlos y registra los que envió', async t => {
  const node = await service(t)
  let received
  const app = http.createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    received = {url: req.url, body: JSON.parse(body)}
    res.end('{}')
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => app.close())
  Object.assign(node, {
    method: 'POST',
    url: `http://127.0.0.1:${app.address().port}/{{$randomInt}}`,
    body: '{"correo":"{{$randomEmail}}","texto":"{{$randomLoremParagraphs}}"}'
  })
  assert.deepEqual(requirements(node), [])
  const logs = []
  const run = executeFlow(flow([node]), new AbortController().signal, (s, n, d) => d && logs.push(d))
  assert.equal(await run, 'success')
  assert.match(received.url, /^\/\d+$/)
  assert.match(received.body.texto, /\n\n/)
  assert.ok(logs[0].details.request.url.endsWith(received.url))
  assert.deepEqual(logs[0].details.request.body, received.body)
})

test('las ramas deben garantizar el origen antes de programar o ejecutar', async () => {
  const a = {...shell('a', 'printf 1'), success: 'b', error: 'c'}
  const b = {...shell('b', 'printf 2'), success: 'c'}
  const c = {...shell('c', 'printf "%s" "$CUYMAN_VAR_numero"'), bindings: {numero: {from: 'b', field: 'output'}}}
  const f = flow([a, b, c])
  assert.throws(() => validateFlow({...f, enabled: true}), /numero/)
  let started = false
  await assert.rejects(
    executeFlow(f, new AbortController().signal, () => {
      started = true
    }),
    /numero/
  )
  assert.equal(started, false)
  c.bindings.numero.from = 'a'
  validateFlow({...f, enabled: true})
})

test('el canvas detecta las ubicaciones de las variables y omite el cuerpo de GET', async () => {
  const {requirements, dependencies} = await import('../public/flow-vars.js')
  const req = {
    id: 'api',
    type: 'http',
    method: 'POST',
    url: '{{ baseUrl }}/usuarios/{{id}}',
    headers: '{"X-ID":"{{id}}","Authorization":"Bearer {{token}}"}',
    body: '{"id":"{{id}}","nombre":"{{nombre}}"}'
  }
  const items = requirements(req)
  assert.deepEqual(
    items.map(i => i.key),
    ['baseUrl', 'id', 'token', 'nombre']
  )
  assert.deepEqual(items[1].fields, ['URL', 'Cabeceras', 'Cuerpo'])
  assert.deepEqual(
    requirements({...req, method: 'GET'}).map(i => i.key),
    ['baseUrl', 'id', 'token']
  )
  const first = shell('a', 'printf "%s" "$CUYMAN_PREVIOUS_STATUS"')
  assert.equal(dependencies(flow([first])).get('a').missing[0].key, 'previousStatus')
})

test('las posiciones pueden ser negativas o distantes pero deben ser números finitos', () => {
  const step = {...shell('a', 'printf ok'), x: -1e9, y: 100000}
  validateFlow(flow([step]))
  for (const invalid of [null, '-12', NaN, Infinity, -Infinity]) {
    assert.throws(() => validateFlow(flow([{...step, y: invalid}])), /Paso inválido/)
  }
})
