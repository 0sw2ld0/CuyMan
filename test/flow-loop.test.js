import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {once} from 'node:events'
import {executeFlow, validateFlow, workflows} from '../workflows.js'
import {mkdtempSync, readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {previewRequest} from '../public/flow-json.js'
import {loopField} from '../public/flow-vars.js'
import {bulkPreview} from '../public/retry-bulk.js'

async function fixture(t, data, path = ['usuarios'], handle) {
  const calls = []
  const app = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/list') return res.end(JSON.stringify(data))
    calls.push(req.url)
    if (handle && req.url.startsWith('/item/')) return handle(req.url, res, req)
    if (req.url === '/item/2') res.statusCode = 422
    res.end(JSON.stringify({url: req.url}))
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => {
    app.close()
    app.closeAllConnections()
  })
  const url = 'http://127.0.0.1:' + app.address().port
  const node = (id, route) => ({
    id,
    name: id,
    type: 'http',
    url: url + route,
    method: 'GET',
    x: 0,
    y: 0,
    headers: '{}',
    body: ''
  })
  const source = {...node('a', '/list'), success: 'b', recordBody: false}
  const target = {
    ...node('b', '/item/{{id}}'),
    forEach: {from: 'a', path},
    success: 'ok',
    error: 'bad',
    bindings: {id: {from: 'a', field: 'json', path: path.length ? 'usuarios.0.id' : '0'}}
  }
  const flow = {
    id: 'test',
    name: 'Lista',
    nodes: [source, target, node('ok', '/ok/{{previousStatus}}'), node('bad', '/bad/{{previousStatus}}')],
    entry: 'a',
    zone: 'America/Lima',
    timeout: 3,
    enabled: false
  }
  const events = []
  const controller = new AbortController()
  const run = () =>
    executeFlow(flow, controller.signal, (state, n, info) => {
      if (state !== 'start') events.push({state, id: n.id, ...info})
    })
  return {run, events, calls, flow, target, controller}
}

test('itera en orden, comparte el mismo elemento entre campos y solo ejecuta una vez el paso posterior', async t => {
  const data = {
    relleno: 'a'.repeat(9000),
    usuarios: [
      {id: 1, tag: 'a'},
      {id: 3, tag: 'b'}
    ],
    pagina: 7
  }
  const {run, events, calls, target, flow} = await fixture(t, data)
  target.url += '?tag={{tag}}&p={{pagina}}'
  target.bindings.tag = {from: 'a', field: 'json', path: 'usuarios.1.tag'}
  target.bindings.pagina = {from: 'a', field: 'json', path: 'pagina'}
  assert.equal(loopField(target.bindings.tag, target.forEach), 'usuarios[*].tag')
  assert.equal(loopField(target.bindings.pagina, target.forEach), undefined)
  const preview = previewRequest(flow, target, new Map([['a', {jsonText: JSON.stringify(data)}]]))
  assert.match(preview.url, /\/item\/1\?tag=a&p=7$/)
  assert.equal(await run(), 'success')
  assert.deepEqual(calls, ['/item/1?tag=a&p=7', '/item/3?tag=b&p=7', '/ok/200'])
  assert.deepEqual(
    events.filter(e => e.id === 'b').map(e => [e.iteration, e.total]),
    [
      [1, 2],
      [2, 2]
    ]
  )
  assert.equal(events[0].details.response.body, undefined)
})

test('recorre una lista raíz y continúa tras un error HTTP sin perder la ruta de error', async t => {
  const {run, calls, events} = await fixture(t, [1, 2, 3], [])
  assert.equal(await run(), 'error')
  assert.deepEqual(calls, ['/item/1', '/item/2', '/item/3', '/bad/422'])
  assert.equal(events.find(e => e.state === 'error').iteration, 2)
})

test('si falta un campo, omite solo esa solicitud y registra el error', async t => {
  const {run, calls, events} = await fixture(t, {usuarios: [{id: 1}, {}, {id: 3}]})
  assert.equal(await run(), 'error')
  assert.deepEqual(calls, ['/item/1', '/item/3', '/bad/-1'])
  assert.match(events[2].details.error, /usuarios\[\*\]\.id/)
})

test('lista vacía termina sin solicitudes ni ejecución del resto de la rama', async t => {
  const {run, calls, events} = await fixture(t, {usuarios: []})
  assert.equal(await run(), 'success')
  assert.deepEqual(calls, [])
  assert.equal(events.at(-1).state, 'skipped')
  assert.equal(events.at(-1).total, 0)
})

test('lista ausente o excesiva falla antes de ejecutar el primer elemento', async t => {
  for (const data of [{}, {usuarios: [{id: 1}, {id: 2}]}]) {
    const {run, calls, target, events} = await fixture(t, data)
    target.forEach.limit = 1
    assert.equal(await run(), 'error')
    assert.deepEqual(calls, ['/bad/-1'])
    assert.match(events[1].details.error, /lista/)
  }
})

test('valida el origen, el límite, las claves con puntos y la cancelación entre elementos', async t => {
  const {flow, target, controller, calls} = await fixture(t, {'mi.lista': [1, 3]}, ['mi.lista'])
  target.bindings.id.path = ['mi.lista', '0']
  target.forEach.limit = 0
  assert.throws(() => validateFlow(flow), /máximo/)
  target.forEach.limit = 2
  target.forEach.from = 'bad'
  assert.throws(() => validateFlow(flow), /origen/)
  target.forEach.from = 'a'
  const result = await executeFlow(flow, controller.signal, (state, n) => {
    if (n.id === 'b' && state === 'success') controller.abort()
  })
  assert.equal(result, 'cancelled')
  assert.deepEqual(calls, ['/item/1'])
})

test(
  'mantiene dos peticiones en curso, repone cada hueco y espera al último resultado pendiente',
  {timeout: 6000},
  async t => {
    const gates = Array.from({length: 4}, () => Promise.withResolvers())
    let active = 0,
      peak = 0
    const {flow, target, calls, events, run} = await fixture(t, [1, 2, 3, 4], [], (url, res) => {
      active++
      peak = Math.max(active, peak)
      res.on('finish', () => active--)
      const id = Number(url.split('/').at(-1))
      gates[id - 1].resolve(() => {
        res.statusCode = 200 + id
        res.end(JSON.stringify({id}))
      })
    })
    target.forEach.concurrency = 2
    flow.timeout = 5
    const pending = run()
    const [one, two, three, four] = gates.map(g => g.promise)
    const releaseOne = await one
    for (const pendingResponse of [two, three, four]) {
      const release = await pendingResponse
      release()
    }
    assert.deepEqual([...calls].sort(), ['/item/1', '/item/2', '/item/3', '/item/4'])
    assert.equal(peak, 2)
    releaseOne()
    assert.equal(await pending, 'success')
    assert.equal(calls.at(-1), '/ok/204')
    const done = events.filter(e => e.id === 'b')
    assert.deepEqual(
      done.map(e => e.completed),
      [1, 2, 3, 4]
    )
    assert.deepEqual(
      done.map(e => e.iteration),
      [2, 3, 4, 1]
    )
    assert.equal(done.at(-1).active, 0)
  }
)

test('los errores paralelos siguen el orden original del array y producen una sola salida', async t => {
  const responses = new Map()
  const {target, calls, events, run} = await fixture(t, [1, 2, 3], [], (url, res) => {
    responses.set(Number(url.split('/').at(-1)), res)
    if (responses.size === 3) {
      for (const i of [2, 1, 0]) {
        const response = responses.get(i + 1)
        response.statusCode = 410 + i
        response.end('{}')
      }
    }
  })
  target.forEach.concurrency = 8
  assert.equal(await run(), 'error')
  assert.equal(calls.length, 4)
  assert.equal(calls.at(-1), '/bad/410')
  assert.equal(events.filter(e => e.id === 'b').at(-1).errors, 3)
})

test('cancelar en paralelo interrumpe las solicitudes activas y deja la cola sin iniciar', async t => {
  const {target, controller, calls, run, events} = await fixture(t, [1, 2, 3, 4], [], () => {
    if (calls.length === 2) controller.abort()
  })
  target.forEach.concurrency = 2
  assert.equal(await run(), 'cancelled')
  assert.equal(calls.length, 2)
  assert.equal(events.filter(e => e.state === 'cancelled').length, 2)
  assert.equal(events.at(-1).active, 0)
})

test('el modo predeterminado conserva la ejecución secuencial y valida la concurrencia', async t => {
  const {flow, target, events, run} = await fixture(t, [1, 3], [])
  await run()
  assert.ok(events.filter(e => e.iteration).every(e => e.concurrency === 1 && e.active === 0))
  for (const invalid of [null, '2', 0, -1, 1.5, 65]) {
    target.forEach.concurrency = invalid
    assert.throws(() => validateFlow(flow), /simultáneas/)
  }
  target.forEach.concurrency = 64
  validateFlow(flow)
})

test('un reintento exitoso cumple la espera y no desvía la ruta final', async t => {
  const times = []
  const {target, run, events, calls} = await fixture(t, [1, 2, 3], [], (path, res) => {
    if (path === '/item/2') {
      times.push(performance.now())
      if (times.length < 3) res.statusCode = 503
    }
    res.end('{}')
  })
  Object.assign(target.forEach, {retries: 2, retryDelayMs: 40, concurrency: 2})
  assert.equal(await run(), 'success')
  assert.equal(times.length, 3)
  assert.ok(times[1] - times[0] >= 37 && times[2] - times[1] >= 37)
  assert.equal(calls.filter(s => s === '/item/1').length, 1)
  assert.equal(calls.at(-1), '/ok/200')
  assert.deepEqual(
    events.filter(e => e.iteration === 2).map(e => [e.state, e.attempt]),
    [
      ['retrying', 1],
      ['retrying', 2],
      ['success', 3]
    ]
  )
  assert.equal(events.at(-2).errors, 0)
})

test('la cancelación interrumpe la espera sin nuevos envíos', {timeout: 2000}, async t => {
  const {target, flow, controller, calls} = await fixture(t, [2, 1], [])
  Object.assign(target.forEach, {retries: 5, retryDelayMs: 60000})
  const state = await executeFlow(flow, controller.signal, s => {
    if (s === 'retrying') setTimeout(() => controller.abort(), 15)
  })
  assert.equal(state, 'cancelled')
  assert.deepEqual(calls, ['/item/2'])
})

test('rechaza reintentos y tiempos inválidos antes de iniciar el recorrido', async t => {
  const {flow, target} = await fixture(t, [1], [])
  for (const p of [
    {retries: -1},
    {retries: 21},
    {retries: 1.1},
    {retryDelayMs: 3600001},
    {retryDelayMs: -10},
    {retryDelayMs: null}
  ]) {
    target.forEach = {from: 'a', path: [], ...p}
    assert.throws(() => validateFlow(flow), /reintentos|espera/)
  }
})

async function settled(manager) {
  for (let i = 0; i < 300; i++) {
    const s = manager.handle({action: 'status'})
    if (!s.running.length) return s
    await wait(10)
  }
  assert.fail('No terminó la ejecución')
}

test('repite solo fallidos originales tras reiniciar y elimina los recuperados sin repetir otras etapas', async t => {
  let phase = 0
  const data = [1, 2, 3, 4]
  const {target, flow, calls} = await fixture(t, data, [], (url, res) => {
    if ((url === '/item/2' && phase < 1) || (url === '/item/4' && phase < 2)) res.statusCode = 503
    res.end('{}')
  })
  flow.mac = false
  flow.nodes[0].recordBody = true
  Object.assign(target.forEach, {retries: 1, retryDelayMs: 5, concurrency: 2})
  const dir = mkdtempSync(join(tmpdir(), 'cm-retry-'))
  const manager = () => workflows({dir, port: 17})
  let m = manager()
  t.after(() => m.close())
  m.handle({action: 'save', flow})
  m.handle({action: 'run', id: flow.id})
  const before = await settled(m)
  assert.equal(before.events[0].state, 'error')
  assert.deepEqual(before.pending[0].positions, [2, 4])
  assert.equal(calls.filter(s => s === '/item/2').length, 2)
  assert.equal(calls.at(-1), '/bad/503')
  assert.equal(typeof JSON.parse(readFileSync(join(dir, 'flows-17.json'))).pending[0], 'string')
  m.close()
  m = manager()
  calls.length = 0
  phase++
  data.splice(0, 4, 7, 8, 9)
  const group = before.pending[0].id
  const retry = {action: 'retry', group, id: flow.id}
  m.handle(retry)
  assert.throws(() => m.handle(retry), /ejecución/)
  const after = await settled(m)
  assert.deepEqual(calls.sort(), ['/item/2', '/item/4', '/item/4'])
  assert.deepEqual(after.pending[0].positions, [4])
  assert.equal(after.events[0].retryOf, before.events[0].run)
  assert.equal(after.events[0].source, 'retry')
  assert.throws(() => m.handle(retry), /disponible/)
  phase++
  calls.length = 0
  m.handle({...retry, group: after.pending[0].id})
  const last = await settled(m)
  assert.equal(last.events[0].state, 'success')
  assert.deepEqual(last.pending, [])
  assert.deepEqual(calls, ['/item/4'])
  assert.equal(last.events[1].originalPosition, 4)
  assert.equal(last.events[1].originalTotal, 4)
})

test('respeta cuerpos no guardados y evita reenviar entradas a otro destino', async t => {
  const {flow, calls} = await fixture(t, [2], [])
  flow.mac = false
  const opts = {dir: mkdtempSync(join(tmpdir(), 'cm-retry-')), port: 12}
  const m = workflows(opts)
  m.handle({action: 'save', flow})
  m.handle({action: 'run', id: flow.id})
  const [group] = (await settled(m)).pending
  assert.equal(group.volatile, true)
  const changed = structuredClone(flow)
  changed.nodes[1].url += '?otro=1'
  m.handle({action: 'save', flow: changed})
  assert.throws(() => m.handle({action: 'retry', id: flow.id, group: group.id}), /cambiaron/)
  assert.deepEqual(calls, ['/item/2', '/bad/422'])
  m.close()
  const reopened = workflows(opts)
  assert.deepEqual(reopened.handle({action: 'list'}).pending, [])
  reopened.close()
})

test('inspecciona un fallo, edita un elemento y conserva los no elegidos al reiniciar', async t => {
  const data = {pagina: 7, usuarios: [{id: 1}, {id: 2, token: 'privado'}, {id: 3}]}
  const {flow, target, calls} = await fixture(t, data, ['usuarios'], (url, res) => {
    if (/^\/item\/[23]\?/.test(url)) res.statusCode = 422
    res.end(JSON.stringify({motivo: 'Verifica el ID', password: 'oculta'}))
  })
  target.url += '?p={{pagina}}'
  target.bindings.pagina = {from: 'a', field: 'json', path: 'pagina'}
  flow.mac = false
  flow.nodes[0].recordBody = true
  const opts = {dir: mkdtempSync(join(tmpdir(), 'cm-choice-')), port: 19}
  let m = workflows(opts)
  t.after(() => m.close())
  m.handle({action: 'save', flow})
  m.handle({action: 'run', id: flow.id})
  const [group] = (await settled(m)).pending
  m.close()
  m = workflows(opts)
  calls.length = 0
  const get = {action: 'failures', id: flow.id, group: group.id}
  assert.deepEqual(
    m.handle(get).items.map(r => r.position),
    [2, 3]
  )
  assert.deepEqual(m.handle({...get, positions: [2]}).items, [{position: 2, item: {id: 2, token: '***'}}])
  for (const positions of [[], [1, 2], [2, 2], '2']) assert.throws(() => m.handle({...get, positions}))
  assert.throws(() => m.handle({...get, id: 'otro'}), /disponible/)
  const info = m.handle({...get, position: 2})
  assert.deepEqual(info.item, {id: 2, token: '***'})
  assert.equal(info.failure.status, 422)
  assert.match(info.failure.request.url, /item\/2/)
  assert.deepEqual(info.failure.response.body, {motivo: 'Verifica el ID', password: '***'})
  assert.doesNotMatch(JSON.stringify(info), /privado|oculta/)
  const retry = {...get, action: 'retry'}
  for (const selection of [
    [],
    [{position: 1}],
    [{position: 2}, {position: 2}],
    [{position: 2, item: {id: 44}}],
    [{position: 2}, {position: 3, item: {}}]
  ]) {
    assert.throws(() => m.handle({...retry, selection}))
  }
  assert.deepEqual(calls, [])
  m.handle({...retry, selection: [{position: 2, item: {...info.item, id: 22}}]})
  const [left] = (await settled(m)).pending
  assert.deepEqual(calls, ['/item/22?p=7'])
  assert.deepEqual(left.positions, [3])
  assert.throws(() => m.handle(get), /disponible/)
  m.close()
  m = workflows(opts)
  assert.deepEqual(m.handle({...get, group: left.id, position: 3}).item, {id: 3})
})

test('corrige campos ausentes y conserva la última edición y su error al volver a fallar', async t => {
  const {flow, calls} = await fixture(t, {usuarios: [{}]})
  flow.mac = false
  const m = workflows({dir: mkdtempSync(join(tmpdir(), 'cm-fix-')), port: 18})
  t.after(() => m.close())
  m.handle({action: 'save', flow})
  m.handle({action: 'run', id: flow.id})
  const [group] = (await settled(m)).pending
  const get = {action: 'failures', id: flow.id, group: group.id, position: 1}
  assert.match(m.handle(get).failure.message, /usuarios.*id/)
  const retry = {id: flow.id, action: 'retry', group: group.id}
  calls.length = 0
  assert.throws(() => m.handle({...retry, selection: [{position: 1}]}), /Corrige/)
  m.handle({...retry, selection: [{position: 1, item: {id: 2}}]})
  const [left] = (await settled(m)).pending
  const latest = m.handle({...get, group: left.id})
  assert.deepEqual(latest.item, {id: 2})
  assert.equal(latest.failure.status, 422)
  m.handle({...retry, group: left.id, selection: [{position: 1, item: {id: 33}}]})
  assert.deepEqual((await settled(m)).pending, [])
  assert.deepEqual(calls, ['/item/2', '/item/33'])
})

test('edita valores primitivos en una lista raíz y conserva su posición original', async t => {
  const {flow, calls} = await fixture(t, [2, 3, 2], [])
  flow.mac = false
  const m = workflows({dir: mkdtempSync(join(tmpdir(), 'cm-scalar-')), port: 20})
  t.after(() => m.close())
  m.handle({action: 'save', flow})
  m.handle({action: 'run', id: flow.id})
  const [group] = (await settled(m)).pending
  calls.length = 0
  m.handle({id: flow.id, action: 'retry', group: group.id, selection: [{position: 3, item: 0}]})
  const after = await settled(m)
  assert.deepEqual(after.pending[0].positions, [1])
  assert.deepEqual(calls, ['/item/0'])
  assert.equal(after.events[1].originalPosition, 3)
})

test('reenvía dos cuerpos POST corregidos en paralelo y restaura valores protegidos', async t => {
  const data = {usuarios: [1, 2, 3].map(id => ({id, perfil: {token: 'secreto-' + id}}))}
  const bodies = []
  const {flow, target} = await fixture(t, data, ['usuarios'], async (url, res, req) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const body = JSON.parse(text)
    bodies.push(body)
    if (body.id < 10) res.statusCode = 400
    res.end('{}')
  })
  flow.mac = false
  Object.assign(target, {method: 'POST', body: '{{usuario}}', url: target.url.replace('{{id}}', 'guardar')})
  target.bindings = {usuario: {from: 'a', field: 'json', path: 'usuarios.0'}}
  target.forEach.concurrency = 2
  const m = workflows({dir: mkdtempSync(join(tmpdir(), 'cm-post-')), port: 21})
  t.after(() => m.close())
  m.handle({action: 'save', flow})
  m.handle({action: 'run', id: flow.id})
  const [group] = (await settled(m)).pending
  bodies.length = 0
  const inspect = {action: 'failures', id: flow.id, group: group.id, positions: [3, 1]}
  const {items} = m.handle(inspect)
  assert.doesNotMatch(JSON.stringify(items), /secreto/)
  for (const row of items) row.item.id *= 10
  const preview = bulkPreview(items, ['perfil', 'ciudad'], 'Lima', true)
  assert.deepEqual(
    m.handle(inspect).items.map(r => r.item.id),
    [1, 3]
  )
  assert.deepEqual(bodies, [])
  const selection = preview.map(({position, after}) => ({position, item: after}))
  m.handle({action: 'retry', id: flow.id, group: group.id, selection})
  const after = await settled(m)
  assert.deepEqual(after.pending[0].positions, [2])
  assert.deepEqual(
    bodies.sort((a, b) => a.id - b.id),
    [
      {id: 10, perfil: {token: 'secreto-1', ciudad: 'Lima'}},
      {id: 30, perfil: {token: 'secreto-3', ciudad: 'Lima'}}
    ]
  )
})

test('desde nodo recupera el historial compatible tras reiniciar sin repetir el origen ni guardar el borrador', async t => {
  const {calls, flow, target} = await fixture(t, {usuarios: [{id: 1}, {id: 3}]})
  const options = {dir: mkdtempSync(join(tmpdir(), 'cm-from-')), port: 25}
  flow.mac = false
  flow.nodes[0].recordBody = true
  const m = workflows(options)
  m.handle({action: 'save', flow})
  const args = {id: flow.id, flow, start: 'b'}
  assert.throws(() => m.handle({...args, action: 'runFrom'}), /Falta la respuesta/)
  m.handle({action: 'run', id: flow.id})
  await settled(m)
  calls.length = 0
  const next = workflows(options)
  target.url += '?draft=1'
  const preview = next.handle({...args, action: 'previewFrom'})
  assert.deepEqual(
    preview.sources.map(s => s.name),
    ['a']
  )
  assert.throws(() => next.handle({...args, action: 'runFrom', expectedSources: []}), /Han cambiado/)
  assert.deepEqual(calls, [])
  next.handle({...args, action: 'runFrom', expectedSources: preview.sources})
  const {events} = await settled(next)
  assert.equal(events[0].source, 'partial')
  assert.equal(
    events.some(e => e.run === events[0].run && e.node === 'a'),
    false
  )
  assert.deepEqual(calls, ['/item/1?draft=1', '/item/3?draft=1', '/ok/200'])
  assert.doesNotMatch(next.handle({action: 'list'}).flows[0].nodes[1].url, /draft/)
  flow.nodes[0].url += '/other'
  assert.throws(() => next.handle({...args, action: 'runFrom'}), /Falta la respuesta/)
})

test('desde nodo usa muestras, respeta la ruta de error y permite ramas sueltas en el borrador', async t => {
  const {calls, flow} = await fixture(t, {})
  flow.mac = false
  const m = workflows({dir: mkdtempSync(join(tmpdir(), 'cm-test-from-')), port: 25})
  flow.nodes.push({...flow.nodes[0], id: 'loose', success: ''})
  assert.throws(() => validateFlow(flow), /Conecta/)
  const sample = {
    id: 'a',
    status: 200,
    jsonText: JSON.stringify({usuarios: [{id: 1, token: '***'}, {id: 2}]}),
    time: Date.now()
  }
  const args = {id: flow.id, flow, start: 'b', samples: [sample]}
  assert.equal(m.handle({...args, action: 'previewFrom'}).sources[0].test, true)
  m.handle({...args, action: 'runFrom'})
  await settled(m)
  assert.deepEqual(calls, ['/item/1', '/item/2', '/bad/422'])
  assert.deepEqual(m.handle({action: 'list'}).flows, [])
  sample.jsonText = JSON.stringify({usuarios: [{id: 1}, {id: '***'}]})
  assert.throws(() => m.handle({...args, action: 'runFrom'}), /valores ocultos/)
})
