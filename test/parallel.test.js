import test from 'node:test'
import {mockServer} from '../mock.js'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mkdtemp, readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join as filePath} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {executeFlow, validateFlow, workflows} from '../workflows.js'
import {shareFlow} from '../flow-share.js'
import {describeFlow, runFlow} from '../flow-client.js'
import {routes, downstream, nextBranch, dependencies} from '../public/flow-vars.js'
import {parallelBlock, addBranch, nestBranch, branchSteps} from '../public/flow-guides.js'
import {arrangeFlow, createsCycle, nodeHeight, fitView, connectionPath} from '../public/flow-view.js'

async function server(t, handler) {
  const http = createServer(async (req, res) => {
    const status = await handler(req.url)
    res.writeHead(status)
    res.end(JSON.stringify({id: req.url.slice(1)}))
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  t.after(() => http.close())
  return 'http://127.0.0.1:' + http.address().port
}
function build(url = 'http://localhost') {
  let seq = 0
  function make(type, x = 0, y = 0) {
    const id = 'n' + ++seq
    return {
      type,
      id,
      x,
      y,
      name: id,
      success: '',
      error: '',
      ...(type === 'http' ? {method: 'GET', url: url + '/' + id, headers: '{}', body: ''} : {})
    }
  }
  const [fork, a, b, join] = parallelBlock(make, 0, 0)
  const end = make('http')
  join.success = end.id
  const flow = {
    id: 'demo',
    entry: fork.id,
    nodes: [fork, a, b, join, end],
    name: 'Demo',
    zone: 'UTC',
    enabled: false,
    timeout: 3
  }
  const c = addBranch(flow, fork, make)
  const inner = nestBranch(flow, fork, 'C', make)
  const child = flow.nodes.find(n => n.id === inner.join)
  const d = addBranch(flow, inner, make)
  return {flow, fork, a, b, c, d, join, inner, child, end, make}
}
test('cinco servicios se solapan, cada unión sucede una vez y sus resultados quedan disponibles', async t => {
  let release
  const gate = new Promise(r => {
    release = r
  })
  const log = []
  const url = await server(t, async path => {
    log.push(path)
    if (log.length === 5) release()
    await gate
    return 200
  })
  const {flow, fork, c, d, join, inner, child, end} = build(url)
  end.url += '?c={{c}}&d={{d}}&interna={{inner}}&externa={{outer}}'
  end.bindings = Object.fromEntries(
    [
      ['c', c, 'id'],
      ['d', d, 'id'],
      ['inner', child, 'C.ok'],
      ['outer', join, 'C.ok']
    ].map(([k, n, path]) => [k, {from: n.id, field: 'json', path}])
  )
  const doc = shareFlow({action: 'exportFlow', flow}).document
  const {draft, missing} = shareFlow({action: 'importFlow', document: doc})
  assert.deepEqual(missing, [])
  assert.deepEqual(describeFlow(draft).steps[0].branches, {A: fork.branches.A, B: fork.branches.B, C: inner.id})
  draft.nodes.reverse()
  const report = await runFlow(draft, {includeOutput: true})
  assert.equal(report.ok, true)
  assert.equal(log.length, 6)
  assert.equal(log.at(-1), '/' + end.id + '?c=' + c.id + '&d=' + d.id + '&interna=true&externa=true')
  const joins = report.results.filter(r => r.type === 'join')
  assert.deepEqual(
    joins.map(r => r.id),
    [child.id, join.id]
  )
  assert(joins.every(j => j.output.C.ok))
})
test('cada nivel decide entre todas o al menos una y espera incluso las ramas fallidas', async t => {
  const url = await server(t, async path => (path === '/falla' ? 503 : 200))
  const {flow, d, child, join, end} = build(url)
  d.url = url + '/falla'
  for (const [inside, outside, success] of [
    ['all', 'all', false],
    ['any', 'all', true],
    ['all', 'any', true]
  ]) {
    child.policy = inside
    join.policy = outside
    const report = await runFlow(flow, {includeOutput: true})
    const joins = report.results.filter(r => r.type === 'join')
    assert.equal(report.ok, success)
    assert.equal(joins[0].output.C.status, 503)
    assert.equal(joins[1].output.C.ok, inside === 'any')
    assert.equal(report.results.filter(r => r.id === end.id).length, Number(success))
  }
})
test('varios paralelos anidados por rama y ordenación sin superposiciones', () => {
  const {flow, fork, inner, make, join} = build()
  const first = nestBranch(flow, fork, 'A', make)
  nestBranch(flow, fork, 'B', make)
  nestBranch(flow, inner, 'C', make)
  nestBranch(flow, first, 'B', make)
  assert.equal(branchSteps(flow, fork, 'B').size, 4)
  for (let i = 0; i < 25; i++) addBranch(flow, fork, make)
  validateFlow(flow)
  assert.equal(nextBranch(fork), 'AC')
  assert.equal(downstream(flow, fork.id).size, flow.nodes.length)
  assert(createsCycle(flow.nodes, join.id, fork.id))
  arrangeFlow(flow)
  const view = fitView(flow.nodes, 900, 650)
  for (const n of flow.nodes) {
    assert((n.y + nodeHeight(n)) * view.z + view.y < 630)
    for (const other of flow.nodes)
      if (other !== n && other.x === n.x) {
        assert(n.y + nodeHeight(n) <= other.y || other.y + nodeHeight(other) <= n.y)
      }
  }
  assert(connectionPath(fork, 'C', join).startsWith('M' + (fork.x + 226) + ' ' + (fork.y + 167) + ' '))
})
test('se rechazan cruces, ciclos en la tercera rama, entradas externas y uniones reutilizadas', () => {
  for (const mutate of [
    ({c, join}) => {
      c.success = join.id
    },
    ({inner, join}) => {
      inner.join = join.id
    },
    ({d, fork}) => {
      d.success = fork.id
    },
    ({a, c}) => {
      a.error = c.id
    },
    ({fork, inner}) => {
      fork.branches.B = inner.id
    },
    ({fork}) => {
      fork.branches = {A: fork.branches.A}
    },
    ({fork}) => {
      fork.branches.invalid = 'n2'
    }
  ]) {
    const state = build()
    mutate(state)
    assert.throws(() => validateFlow(state.flow))
  }
  const {flow, fork, a, c, d} = build()
  assert(!dependencies(flow).get(a.id).sources.includes(c))
  assert(!dependencies(flow).get(c.id).sources.includes(d))
  assert.equal(routes(fork).A, a.id)
})
test('cancelar durante el paralelo detiene ambos niveles antes de sus uniones', async t => {
  const controller = new AbortController()
  let count = 0
  const url = await server(t, async () => {
    if (++count === 5) controller.abort()
    return 200
  })
  const {flow, end} = build(url)
  const events = []
  const result = await executeFlow(flow, controller.signal, (state, n) => events.push(n))
  assert.equal(result, 'cancelled')
  assert(!events.some(n => n.type === 'join' || n === end))
})

function simple(url) {
  const f = build(url)
  f.fork.branches.C = f.c.id
  f.c.success = f.join.id
  f.flow.nodes = [f.fork, f.a, f.b, f.c, f.join, f.end]
  f.flow.mac = false
  return f
}
async function scheduler(t, flow) {
  const dir = await mkdtemp(filePath(tmpdir(), 'branches-'))
  const start = () => workflows({dir, port: 4177, notify() {}})
  let app = start()
  const call = (action, extra = {}) => app.handle({action, id: flow.id, ...extra})
  const save = () => call('save', {flow: structuredClone(flow)})
  save()
  t.after(() => app.close())
  return {
    call,
    save,
    restart() {
      app.close()
      app = start()
    },
    disk: () => readFile(filePath(dir, 'flows-4177.json'), 'utf8'),
    async run(group, selection) {
      if (!group) call('run')
      else call('retryBranches', {group: group.id, start: group.node, selection})
      for (let i = 0; i < 500; i++) {
        const data = call('status')
        if (!data.running.length) return data
        await wait(10)
      }
      assert.fail('La ejecución no terminó')
    }
  }
}

test('cada paralelo limita las ramas completas y conserva el límite al compartir', async t => {
  let active = 0,
    peak = 0
  const log = []
  const url = await server(t, async path => {
    log.push(path)
    peak = Math.max(peak, ++active)
    await wait(35)
    active--
    return 200
  })
  const {flow, fork, a, b, c, end} = simple(url)
  for (const concurrency of [1, 2, 3]) {
    fork.concurrency = concurrency
    const copy = shareFlow({action: 'importFlow', document: shareFlow({action: 'exportFlow', flow}).document}).draft
    assert.equal(describeFlow(copy).steps[0].concurrency, concurrency)
    log.length = peak = 0
    const report = await runFlow(copy)
    assert.equal(report.ok, true)
    assert.equal(peak, concurrency)
    assert.equal(log.at(-1), '/' + end.id)
    if (concurrency === 1)
      assert.deepEqual(
        log,
        [a, b, c, end].map(n => '/' + n.id)
      )
  }
  for (const bad of [0, -1, 1.5, 4, '2', null]) {
    fork.concurrency = bad
    assert.throws(() => validateFlow(flow), /simultáneas/)
  }
})
test('reintentar selección no repite aciertos, entradas ni continuación y sobrevive un reinicio', async t => {
  const calls = []
  let ready = false
  const url = await server(t, async path => {
    calls.push(path)
    return !ready && ['/bad1', '/bad2'].includes(path) ? 503 : 200
  })
  const {flow, fork, a, b, c, join, make} = simple(url)
  const input = make('http')
  input.success = fork.id
  flow.entry = input.id
  flow.nodes.unshift(input)
  a.url = url + '/bad1'
  b.url = url + '/bad2'
  c.url = url + '/good'
  join.policy = 'any'
  const app = await scheduler(t, flow)
  const first = await app.run()
  assert.equal(first.events[0].state, 'success')
  const [batch] = first.branchRetries
  assert.deepEqual(
    batch.failed.map(b => b.key),
    ['A', 'B']
  )
  app.restart()
  assert.deepEqual(app.call('status').branchRetries, [batch])
  const retry = selection => app.call('retryBranches', {group: batch.id, start: fork.id, selection})
  for (const selection of [[], ['C'], ['A', 'A'], ['X']]) assert.throws(() => retry(selection), /fallidas/)
  b.url = url + '/changed'
  app.save()
  assert.throws(() => retry(['B']), /cambió/)
  b.url = url + '/bad2'
  fork.concurrency = 1
  app.save()
  calls.length = 0
  ready = true
  const one = await app.run(batch, ['B'])
  assert.deepEqual(calls, ['/bad2'])
  assert.equal(one.events[0].retryOf, batch.run)
  assert.deepEqual(
    one.branchRetries[0].failed.map(b => b.key),
    ['A']
  )
  assert.throws(() => retry(['A']), /pendientes/)
  app.restart()
  const two = await app.run(one.branchRetries[0])
  assert.deepEqual(calls, ['/bad2', '/bad1'])
  assert.deepEqual(two.branchRetries, [])
  assert.equal(two.events[0].state, 'success')
  assert.equal(
    two.events.filter(e => e.run === two.events[0].run && e.type === 'join' && e.state === 'success').length,
    1
  )
})
test('los paralelos anidados no repiten sus ramas sanas al reintentar desde el padre o el hijo', async t => {
  const calls = []
  let ready = false
  const url = await server(t, async path => {
    calls.push(path)
    return !ready && path === '/bad' ? 502 : 200
  })
  for (const retryParent of [true, false]) {
    const {flow, fork, inner, d} = build(url)
    fork.concurrency = 1
    inner.concurrency = 2
    d.url = url + '/bad'
    const app = await scheduler(t, flow)
    ready = false
    const first = await app.run()
    assert.equal(first.branchRetries.length, 2)
    const batch = first.branchRetries.find(g => g.node === (retryParent ? fork.id : inner.id))
    calls.length = 0
    ready = true
    const second = await app.run(batch)
    assert.deepEqual(calls, ['/bad'])
    assert.deepEqual(second.branchRetries, [])
    assert.equal(second.events[0].state, 'success')
  }
})
test('los datos de ramas con historial desactivado permanecen en memoria y se respetan las entradas originales', async t => {
  const calls = []
  const url = await server(t, async path => {
    calls.push(path)
    return path.startsWith('/retry') ? 503 : 200
  })
  for (const recordBody of [true, false]) {
    const {flow, fork, b, make} = simple(url)
    const input = make('http')
    Object.assign(input, {recordBody, success: fork.id})
    flow.entry = input.id
    flow.nodes.unshift(input)
    b.url = url + '/retry?id={{id}}'
    b.bindings = {id: {from: input.id, field: 'json', path: ['id']}}
    const app = await scheduler(t, flow)
    const [batch] = (await app.run()).branchRetries
    assert.equal(batch.volatile, !recordBody)
    const saved = JSON.parse(await app.disk())
    assert.equal(saved.branchRetries.length, recordBody ? 1 : 0)
    if (recordBody) app.restart()
    calls.length = 0
    const after = await app.run(batch)
    assert.deepEqual(calls, ['/retry?id=' + input.id])
    assert.equal(after.branchRetries.length, 1)
    app.restart()
    assert.equal(app.call('status').branchRetries.length, recordBody ? 1 : 0)
  }
})

test('cancelar el reintento conserva las ramas no terminadas y no inicia ramas en espera', async t => {
  const calls = []
  let retry = false,
    app
  const url = await server(t, async path => {
    calls.push(path)
    if (!retry) return 503
    if (calls.length === 2) app.call('stop')
    return 200
  })
  const {flow, fork, a, b} = simple(url)
  fork.concurrency = 1
  app = await scheduler(t, flow)
  const [batch] = (await app.run()).branchRetries
  calls.length = 0
  retry = true
  const data = await app.run(batch)
  assert.equal(data.events[0].state, 'cancelled')
  assert.deepEqual(calls, ['/' + a.id, '/' + b.id])
  assert.deepEqual(
    data.branchRetries[0].failed.map(f => f.key),
    ['B', 'C']
  )
})
test('ejecutar desde el paralelo conserva las ramas para reintento y no activa su continuación', async t => {
  const log = []
  let retry = false
  const url = await server(t, async path => {
    log.push(path)
    return !retry && path === '/bad' ? 503 : 200
  })
  const {flow, fork, a} = simple(url)
  a.url = url + '/bad'
  const app = await scheduler(t, flow)
  app.call('runFrom', {flow, start: fork.id})
  for (let i = 0; i < 500 && app.call('status').running.length; i++) await wait(10)
  const [batch] = app.call('status').branchRetries
  assert.equal(batch.node, fork.id)
  log.length = 0
  retry = true
  assert.equal((await app.run(batch)).events[0].state, 'success')
  assert.deepEqual(log, ['/bad'])
})

test('el paralelo reintenta solo la rama transitoria, espera y conserva la configuración al compartir', async t => {
  const mock = mockServer()
  t.after(mock.close)
  const {flow, fork, a, b, c, end} = simple('http://localhost')
  const rows = [a, b, c, end].map(n => ({
    method: 'GET',
    path: '/' + n.id,
    body: '{}',
    json: true,
    status: 200,
    delay: 0,
    initialFailures: n === b ? 2 : 0
  }))
  const {origin} = await mock.handle({action: 'start', rows})
  for (const n of [a, b, c, end]) n.url = origin + '/' + n.id
  Object.assign(fork, {
    concurrency: 1,
    retries: 2,
    retryDelayMs: 10,
    retryOverrides: {B: {retryDelayMs: 45}, C: {retries: 0}}
  })
  const copy = shareFlow({action: 'importFlow', document: shareFlow({action: 'exportFlow', flow}).document}).draft
  const [node] = describeFlow(copy).steps
  assert.equal(node.retries, 2)
  assert.deepEqual(node.retryOverrides, fork.retryOverrides)
  const result = await runFlow(copy)
  assert.equal(result.ok, true)
  assert.equal(result.counts.retrying, 2)
  assert.equal(result.counts.error, 0)
  assert.deepEqual(
    result.results.filter(r => r.branch === 'B').map(r => [r.status, r.branchAttempt, r.branchDelayMs]),
    [
      [503, 1, 45],
      [503, 2, 45],
      [200, 3, 45]
    ]
  )
  const hits = (await mock.handle({action: 'status'})).hits.slice().reverse()
  assert.deepEqual(
    hits.map(h => h.path),
    [a, b, b, b, c, end].map(n => '/' + n.id)
  )
  assert.ok(hits[3].time - hits[2].time >= 40 && hits[2].time - hits[1].time >= 40)
})

test('al agotar los intentos permite cambiar la política y reejecutar solo las fallidas', async t => {
  let failures = 0
  const calls = []
  const url = await server(t, async path => {
    calls.push(path)
    return path === '/bad' && ++failures <= 3 ? 503 : 200
  })
  const {flow, fork, b} = simple(url)
  b.url = url + '/bad'
  Object.assign(fork, {retries: 2, retryDelayMs: 0, retryOverrides: {B: {retries: 1}}})
  const app = await scheduler(t, flow)
  const first = await app.run()
  assert.equal(first.events[0].state, 'error')
  assert.equal(failures, 2)
  const [group] = first.branchRetries
  assert.deepEqual(
    group.failed.map(b => b.key),
    ['B']
  )
  fork.retryOverrides.B.retries = 2
  app.save()
  calls.length = 0
  const next = await app.run(group)
  assert.deepEqual(calls, ['/bad', '/bad'])
  assert.equal(next.events[0].state, 'success')
  assert.deepEqual(next.branchRetries, [])
})

test('cancelar durante la espera libera la plaza sin ejecutar otras ramas ni la unión', async t => {
  const controller = new AbortController(),
    calls = []
  const {flow, fork, a} = simple(
    await server(t, async path => {
      calls.push(path)
      return 503
    })
  )
  Object.assign(fork, {concurrency: 1, retries: 3, retryDelayMs: 5000})
  const state = await executeFlow(flow, controller.signal, state => {
    if (state === 'retrying') setTimeout(() => controller.abort(), 10)
  })
  assert.equal(state, 'cancelled')
  assert.deepEqual(calls, ['/' + a.id])
})

test('el paralelo anidado conserva aciertos y no multiplica el presupuesto del hijo', async t => {
  const calls = []
  const {flow, fork, inner, d} = build(
    await server(t, async path => {
      calls.push(path)
      return path === '/bad' && calls.filter(p => p === path).length < 4 ? 502 : 200
    })
  )
  d.url = new URL('/bad', d.url).href
  Object.assign(fork, {retries: 1, retryDelayMs: 0})
  Object.assign(inner, {retries: 2, retryDelayMs: 0})
  const result = await runFlow(flow)
  assert.ok(result.ok)
  assert.equal(result.counts.error, 0)
  assert.equal(calls.filter(path => path === '/bad').length, 4)
  assert.equal(calls.length, 9)
})

test('rechaza intentos, esperas y excepciones de rama inválidos', () => {
  for (const rule of [
    {retries: -1},
    {retries: 21},
    {retryDelayMs: -10},
    {retryDelayMs: 3600001},
    {retryOverrides: {B: {retries: 1.2}}},
    {retryOverrides: {Z: {retries: 1}}},
    {retryOverrides: {A: {other: 3}}},
    {retryOverrides: null}
  ]) {
    const {flow, fork} = simple()
    Object.assign(fork, rule)
    assert.throws(() => validateFlow(flow), /reintentos|espera/)
  }
})
