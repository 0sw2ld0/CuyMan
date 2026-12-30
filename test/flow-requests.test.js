// Solicitudes completas de una colección como pasos de un flujo: scripts, autorización, variables y cookies.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {createHash} from 'node:crypto'
import {execFile} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp, readFile, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {promisify} from 'node:util'
import {checkup, diagnose} from '../public/flow-doctor.js'
import {stageRuntime} from '../background.js'
import {debuggerSession} from '../debug.js'
import {runFlowLoad} from '../flow-load.js'
import {readBody} from '../http.js'
import {linkProblem, linkStep, outdated, outdatedSteps, syncRequests, variableOrigin} from '../public/flow-requests.js'
import {bindFields} from '../public/flow-json.js'
import {dependencies} from '../public/flow-vars.js'
import {pair, request} from '../public/model.js'
import {connectScheduler} from '../scheduler.js'
import {shareFlow} from '../flow-share.js'
import {executeFlow, validateFlow, workflows} from '../workflows.js'

const hash = text => createHash('sha256').update(text).digest('hex')

// Da un token, lo exige en las demás rutas y recuerda lo que recibe.
async function service(t) {
  const seen = []
  const app = http.createServer(async (req, res) => {
    const body = (await readBody(req, 1e6)).toString()
    const {pathname, searchParams} = new URL(req.url, 'http://x')
    seen.push({method: req.method, path: pathname, query: Object.fromEntries(searchParams), headers: req.headers, body})
    res.setHeader('Content-Type', 'application/json')
    if (pathname === '/token') {
      res.setHeader('Set-Cookie', 'sesion=abc; Path=/')
      return res.end(JSON.stringify({access_token: 'secreto-1', cliente: {id: 'C-7'}, lista: ['a', 'b', 'c', 'd']}))
    }
    if (req.headers.authorization !== 'Bearer secreto-1') res.statusCode = 401
    if (pathname === '/lento') await wait(5 + 20 * Math.random())
    res.end(JSON.stringify({ok: res.statusCode === 200, body, firma: req.headers['x-firma']}))
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => app.close())
  return {seen, base: 'http://127.0.0.1:' + app.address().port}
}

function catalog(base) {
  const token = request('Token', 'POST', '{{baseUrl}}/token')
  Object.assign(token, {
    format: 'urlencoded',
    encoded: [pair('grant', 'client'), pair('reto', '{{reto}}')],
    events: [
      {listen: 'prerequest', code: "pm.environment.set('reto', utils.firma('hola'))"},
      {
        listen: 'test',
        code: "pm.test('hay token', () => pm.response.to.have.status(200))\npm.environment.set('token', pm.response.json().access_token)"
      }
    ]
  })
  const order = request('Pedido', 'POST', '{{baseUrl}}/pedidos/:id?origen={{canal}}')
  Object.assign(order, {
    format: 'JSON',
    body: '{"cliente": "{{cliente}}", "vuelta": {{$randomInt}}}',
    auth: {type: 'inherit'},
    pathVars: [pair('id', '{{cliente}}')],
    folders: ['Ventas'],
    folderKeys: ['ventas'],
    events: [{listen: 'test', code: "pm.test('aceptado', () => pm.expect(pm.response.json().ok).to.equal(true))"}]
  })
  const c = {
    id: 'c1',
    name: 'Tienda',
    vars: [pair('canal', 'web')],
    auth: {type: 'bearer', secret: '{{token}}'},
    items: [token, order],
    events: [{listen: 'prerequest', code: 'utils = {firma: text => CryptoJS.SHA256(text).toString()}'}],
    folderEvents: {
      ventas: [{listen: 'prerequest', code: "pm.request.headers.upsert({key: 'X-Firma', value: utils.firma('v')})"}]
    }
  }
  const env = {id: 'e1', name: 'QA', vars: [pair('baseUrl', base), pair('token', 'viejo'), pair('apagada', 'x', false)]}
  return {collections: [c], envs: [env], envId: 'e1', globals: []}
}
function build(db, list = db.collections[0].items) {
  const nodes = list.map((r, i) => {
    const n = {id: 'n' + i, type: 'http', x: 300 * i, y: 0, success: '', error: ''}
    linkStep(n, r, db.collections[0], db, true)
    return n
  })
  for (const [i, n] of nodes.entries()) n.success = nodes[i + 1]?.id ?? ''
  const flow = {
    ...{id: 'demo', name: 'Tienda', entry: 'n0', nodes, timeout: 20},
    ...{enabled: false, cron: '*/5 * * * *', zone: 'America/Lima', mac: false}
  }
  syncRequests(flow, db)
  return flow
}
async function run(flow, options) {
  const log = []
  const state = await executeFlow(flow, new AbortController().signal, (s, n, d) => log.push([s, n.name, d]), options)
  return {state, log, done: log.filter(([s]) => s !== 'start')}
}

test('un flujo encadena solicitudes con scripts heredados, autorización, formulario, variables y cookies', async t => {
  const {seen, base} = await service(t)
  const db = catalog(base)
  const flow = build(db)
  flow.nodes[1].bindings = {cliente: {from: 'n0', field: 'json', path: 'cliente.id'}}
  validateFlow(flow)
  const {state, done} = await run(flow)
  assert.equal(state, 'success', JSON.stringify(done.map(([s, n, d]) => [s, n, d.output])))

  const [first, second] = seen
  assert.equal(new URLSearchParams(first.body).get('reto'), hash('hola'))
  assert.equal(second.path, '/pedidos/C-7')
  assert.equal(second.query.origen, 'web')
  assert.equal(second.headers.authorization, 'Bearer secreto-1')
  assert.equal(second.headers['x-firma'], hash('v'))
  assert.equal(second.headers.cookie, 'sesion=abc')
  assert.match(second.body, /^\{"cliente": "C-7", "vuelta": \d+\}$/)
  assert.deepEqual(
    done[1][2].details.tests.map(row => [row.name, row.ok]),
    [['aceptado', true]]
  )

  // El historial no guarda el token, ni lo que cambió un script llega al entorno del flujo.
  const history = JSON.stringify(done.map(([, , d]) => d.details))
  assert.ok(!history.includes('secreto-1'))
  assert.equal(flow.scope.environment.vars.find(v => v.key === 'token').value, 'viejo')
  assert.deepEqual(
    flow.scope.environment.vars.map(v => v.key),
    ['baseUrl', 'token']
  )
})

test('una prueba fallida sigue la ruta de error y sin scripts solo se envía la solicitud', async t => {
  const {seen, base} = await service(t)
  const db = catalog(base)
  const [token] = db.collections[0].items
  token.events.push({listen: 'test', code: "pm.test('imposible', () => pm.expect(1).to.equal(2))"})
  const flow = build(db, [token])
  let {state, done} = await run(flow)
  assert.equal(state, 'error')
  assert.equal(done[0][2].status, 200)
  assert.match(done[0][2].details.error, /imposible/)

  flow.nodes[0].request.scripts = false
  ;({state, done} = await run(flow))
  assert.equal(state, 'error')
  assert.match(done[0][2].output, /«reto»/)
  assert.equal(seen.length, 1, 'sin su variable no llega a enviarse')

  token.events = [{listen: 'prerequest', code: 'pm.execution.skipRequest()'}]
  syncRequests(flow, db)
  flow.nodes[0].request.scripts = true
  ;({state, done} = await run(flow))
  assert.equal(state, 'success')
  assert.match(done[0][2].details.reason, /omitió/)
  assert.equal(seen.length, 1)
})

test('las peticiones simultáneas de una lista no mezclan las variables de sus scripts', async t => {
  const {seen, base} = await service(t)
  const db = catalog(base)
  const [token] = db.collections[0].items
  const each = request('Cada uno', 'GET', '{{baseUrl}}/lento?item={{item}}&marca={{marca}}')
  each.auth = {type: 'inherit'}
  each.events = [
    {
      listen: 'prerequest',
      code: "pm.environment.set('marca', 'm-' + pm.iterationData.get('item'))\nawait new Promise(r => setTimeout(r, 30 * Math.random()))"
    }
  ]
  db.collections[0].items.push(each)
  const flow = build(db, [token, each])
  Object.assign(flow.nodes[1], {
    forEach: {from: 'n0', path: ['lista'], concurrency: 4},
    bindings: {item: {from: 'n0', field: 'json', path: 'lista.0'}}
  })
  const {state} = await run(flow)
  assert.equal(state, 'success')
  const marks = seen.filter(r => r.path === '/lento').map(r => r.query)
  assert.equal(marks.length, 4)
  for (const {item, marca} of marks) assert.equal(marca, 'm-' + item)
})

test('el paso se actualiza desde la colección, avisa de lo que falta y rechaza lo que no puede guardar', () => {
  const db = catalog('http://127.0.0.1')
  const [c] = db.collections
  const flow = build(db)
  const [first, second] = flow.nodes
  assert.equal(syncRequests(flow, db), false)
  c.items[1].url = '{{baseUrl}}/pedidos'
  assert.ok(outdated(second, db))
  assert.deepEqual(outdatedSteps(flow, db), [second])
  assert.ok(syncRequests(flow, db))
  assert.equal(second.url, '{{baseUrl}}/pedidos')
  assert.deepEqual(outdatedSteps(flow, db), [])
  // Un script de la colección afecta a todas sus solicitudes.
  c.events[0].code += '\n// cambio'
  assert.deepEqual(outdatedSteps(flow, db), [first, second])
  syncRequests(flow, db)
  validateFlow(flow)
  assert.throws(() => validateFlow({...flow, nodes: [{...first, url: 'http://otro'}, second]}), /Revisa la solicitud/)

  // Nada es obligatorio: el valor puede venir del entorno, la colección o un script.
  const {needs, missing} = dependencies(flow).get('n1')
  assert.deepEqual(missing, [])
  assert.deepEqual(needs.map(i => i.key).sort(), ['baseUrl', 'cliente', 'token'])
  assert.match(variableOrigin(flow, first, 'baseUrl'), /QA/)
  assert.match(variableOrigin(flow, first, 'reto'), /Token/)
  assert.equal(variableOrigin(flow, second, 'cliente'), undefined)
  const linked = bindFields(first, second, [{keys: ['cliente', 'id'], mode: 'existing', key: 'cliente'}])
  assert.deepEqual(linked.bindings.cliente, {from: 'n0', field: 'json', path: 'cliente.id'})
  assert.throws(() => bindFields(first, second, [{keys: ['a'], mode: 'query', key: 'a'}]))

  // Si la solicitud desaparece, el flujo conserva su copia.
  c.items.pop()
  assert.equal(syncRequests(flow, db), false)
  assert.equal(second.url, '{{baseUrl}}/pedidos')

  const upload = {...request('Subir', 'POST', 'http://x'), format: 'binary'}
  assert.match(linkProblem(upload, c), /archivos/)
  assert.match(linkProblem({...request('WS', 'WS', 'ws://x')}, c), /HTTP/)
  assert.match(
    linkProblem({...request('K', 'GET', 'http://x'), auth: {type: 'bearer', secret: '{{vault:a}}'}}, c),
    /Llavero/
  )
})

test('al compartir viajan los scripts apagados, sin entorno, credenciales ni valores privados', () => {
  const db = catalog('http://privado.interno')
  const [c] = db.collections
  c.items[1].headers = [pair('X-Api-Key', 'literal-privado')]
  c.items[1].body = '{"password": "clave-privada"}'
  const {document, external} = shareFlow({action: 'exportFlow', flow: build(db)})
  const text = JSON.stringify(document)
  assert.equal(document.version, 2)
  for (const secret of ['privado.interno', 'viejo', 'literal-privado', 'clave-privada'])
    assert.ok(!text.includes(secret), secret)
  assert.ok(external.includes('baseUrl') && external.includes('token'))

  const {draft} = shareFlow({
    action: 'importFlow',
    document: JSON.parse(text.replaceAll('"scripts":false', '"scripts":true'))
  })
  assert.deepEqual(
    draft.nodes.map(n => n.request.scripts),
    [false, false]
  )
  assert.equal(draft.nodes[0].request.item.events.length, 3)
  validateFlow(draft)
})

test('borra una ejecución, un flujo o todo el historial, también del disco', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cm-historial-'))
  const engine = workflows({dir, port: 1, notify: () => {}})
  t.after(() => engine.close())
  const {base} = await service(t)
  const flow = build(catalog(base), [catalog(base).collections[0].items[0]])
  const other = {...structuredClone(flow), id: 'otro'}
  const finish = async id => {
    while (engine.handle({action: 'status'}).running.includes(id)) await wait(10)
  }
  for (const f of [flow, other]) {
    engine.handle({action: 'save', flow: f})
    for (let i = 0; i < 2; i++) {
      engine.handle({action: 'run', id: f.id})
      if (!i) assert.throws(() => engine.handle({action: 'clearHistory', id: f.id}), /Espera/)
      await finish(f.id)
    }
  }
  const runs = id =>
    new Set(
      engine
        .handle({action: 'status'})
        .events.filter(e => e.flow === id)
        .map(e => e.run)
    )
  const [last] = runs('demo')
  const gone = engine.handle({action: 'status'}).events.find(e => e.run === last)
  assert.throws(() => engine.handle({action: 'clearHistory'}), /Elige un flujo/)
  assert.equal(engine.handle({action: 'clearHistory', id: 'demo', run: last}).reset, true)
  assert.equal(runs('demo').size, 1)
  assert.throws(() => engine.handle({action: 'detail', id: gone.id}), /no disponible/)
  // Otra ventana que seguía desde un registro borrado recibe la lista completa.
  assert.equal(engine.handle({action: 'status', since: gone.id}).reset, true)

  engine.handle({action: 'clearHistory', id: 'demo'})
  assert.equal(runs('demo').size, 0)
  assert.equal(runs('otro').size, 2)
  engine.handle({action: 'clearHistory', all: true})
  const stored = JSON.parse(await readFile(join(dir, 'flows-1.json'), 'utf8'))
  assert.deepEqual([stored.events, stored.details, stored.flows.length], [[], [], 2])
})

test('ejecutar desde un paso conserva lo que guardaron los scripts anteriores', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cm-parcial-'))
  const engine = workflows({dir, port: 1, notify: () => {}})
  t.after(() => engine.close())
  const {seen, base} = await service(t)
  const db = catalog(base)
  db.collections[0].items[1].url = '{{baseUrl}}/pedidos'
  db.collections[0].items[1].pathVars = []
  db.collections[0].items[1].body = '{}'
  const flow = build(db)
  const last = async source => {
    while (engine.handle({action: 'status'}).running.length) await wait(10)
    return engine.handle({action: 'status'}).events.find(e => !e.node && e.source === source)?.state
  }
  // Sin una ejecución previa se usan los cambios de los pasos probados a mano.
  const changes = [['environment', 'token', 'secreto-1', 'c1']]
  engine.handle({action: 'runFrom', id: 'demo', flow, start: 'n1', changes})
  assert.equal(await last('partial'), 'success')
  engine.handle({action: 'save', flow})
  engine.handle({action: 'run', id: 'demo'})
  assert.equal(await last('manual'), 'success')
  engine.handle({action: 'runFrom', id: 'demo', flow, start: 'n1'})
  assert.equal(await last('partial'), 'success')
  assert.deepEqual(
    seen.map(r => r.path),
    ['/pedidos', '/token', '/pedidos', '/pedidos']
  )
})

test('un agente anterior rechaza las solicitudes vinculadas en vez de enviar solo su URL', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cm-ag-'))
  const actions = []
  const agent = http.createServer(async (req, res) => {
    const {action} = JSON.parse(await readBody(req, 1e6))
    actions.push(action)
    res.end(JSON.stringify(action === 'clearHistory' ? {error: 'Acción inválida.'} : {events: [], running: []}))
  })
  agent.listen(join(dir, 'cron.sock'))
  await once(agent, 'listening')
  t.after(() => agent.close())
  const client = connectScheduler(4177, dir)
  await assert.rejects(client.handle({action: 'save', flow: build(catalog('http://x'))}), /background install/)
  await assert.rejects(client.handle({action: 'clearHistory', id: 'demo'}), /background install/)
  assert.ok(!actions.includes('save'))
})

test('el agente de segundo plano ejecuta los scripts con su propia copia de las librerías', async t => {
  const {base} = await service(t)
  const dir = await mkdtemp(join(tmpdir(), 'cm-runtime-'))
  stageRuntime(dir)
  const db = catalog(base)
  db.collections[0].items[0].events[1].code +=
    "\npm.test('librerías', () => pm.expect([_.last([1, 2]), cheerio.load('<b>x</b>')('b').text(), require('moment')('2026-12-29').format('DD'), xml2Json('<a>1</a>').a].join()).to.equal('2,x,29,1'))"
  const flow = build(db, [db.collections[0].items[0]])
  await writeFile(join(dir, 'flujo.json'), JSON.stringify(flow))
  const code = `
    import {readFileSync} from 'node:fs'
    const {executeFlow} = await import('./workflows.js')
    const state = await executeFlow(JSON.parse(readFileSync('flujo.json', 'utf8')), new AbortController().signal,
      (s, n, d) => s === 'error' && console.log(d.output, JSON.stringify(d.details.tests)))
    console.log(state)`
  const {stdout} = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', code], {cwd: dir})
  assert.equal(stdout.trim(), 'success')
})

test('la terminal pide decidir sobre los scripts y puede cambiar las variables del flujo', async t => {
  const {base} = await service(t)
  const dir = await mkdtemp(join(tmpdir(), 'cm-cli-'))
  const flow = build(catalog('http://127.0.0.1:1'), [catalog(base).collections[0].items[0]])
  const {document} = shareFlow({action: 'exportFlow', flow})
  const file = join(dir, 'Tienda.cuyman.flow.json')
  await writeFile(file, JSON.stringify(document))
  const cli = (...args) =>
    promisify(execFile)(process.execPath, ['cli.js', 'flow', ...args, '--json'], {cwd: new URL('..', import.meta.url)})
  const info = JSON.parse((await cli('describe', file)).stdout)
  assert.equal(info.hasScripts, true)
  assert.equal(info.steps[0].collection, 'Tienda')
  await assert.rejects(cli('run', file), e => /--scripts o --skip-scripts/.test(e.stdout + e.stderr))
  const report = JSON.parse((await cli('run', file, '--scripts', '--var', 'baseUrl=' + base)).stdout)
  assert.equal(report.state, 'success')
})

test('el depurador se detiene en cada solicitud y oculta el token que guardó el script', async t => {
  const {seen, base} = await service(t)
  const db = catalog(base)
  db.envs[0].vars.push(pair('cliente', 'C-1'))
  const debug = debuggerSession()
  t.after(() => debug.stop())
  let state = debug.handle({action: 'start', flow: build(db)})
  const settle = async () => {
    const {id} = state
    for (let i = 0; i < 200 && state.state === 'running'; i++) {
      await wait(20)
      state = debug.handle({action: 'status', id})
    }
  }
  for (const [i, node] of ['n0', 'n1'].entries()) {
    await settle()
    assert.deepEqual([state.state, state.node, seen.length], ['paused', node, i])
    assert.equal(state.inspection.error, undefined)
    assert.doesNotMatch(JSON.stringify(state), /secreto-1/)
    state = debug.handle({action: 'step', id: state.id, pause: state.pause, points: []})
  }
  await settle()
  assert.equal(state.state, 'success', JSON.stringify(state))
  assert.equal(seen[1].headers.authorization, 'Bearer secreto-1')
  assert.doesNotMatch(JSON.stringify(state), /secreto-1/)
})

test('la prueba de carga ejecuta los scripts por usuario y cuenta las pruebas fallidas', async t => {
  const {seen, base} = await service(t)
  const db = catalog(base)
  db.envs[0].vars.push(pair('cliente', 'C-1'))
  db.collections[0].items[1].events.push({
    listen: 'test',
    code: "pm.test('imposible', () => pm.expect(1).to.equal(2))"
  })
  const result = await runFlowLoad(build(db), {users: 3, iterations: 2, thresholdMs: 20000})
  const [token, order] = result.services
  assert.equal(seen.length, 12)
  assert.ok(seen.filter(r => r.path !== '/token').every(r => r.headers.authorization === 'Bearer secreto-1'))
  assert.deepEqual([token.stats.count, token.stats.errors], [6, 0])
  assert.deepEqual([order.stats.count, order.stats.errors], [6, 6])
  assert.ok(order.samples.every(s => s.status === 200 && s.issue === 'tests' && !s.ok))
  assert.equal(result.ok, false)
  assert.doesNotMatch(JSON.stringify(result), /secreto-1|C-1|127\.0\.0\.1/)
})

test('el doctor dice qué variable falta o está vacía y qué script la guarda', async t => {
  const {base} = await service(t)
  const db = catalog(base)
  const [c] = db.collections
  const [env] = db.envs
  env.vars = [pair('baseUrl', base), pair('token', ''), pair('cliente', 'C-1', false)]
  const texts = flow =>
    checkup(flow, db).flatMap(({node, issues}) => issues.map(i => [node.name, i.text, i.hint].join(' | ')))

  // El paso anterior guarda el token; lo único que falta es la variable desactivada.
  let found = texts(build(db))
  assert.equal(found.length, 1, found.join('\n'))
  assert.match(found[0], /^Pedido \| Falta la variable «cliente» en el entorno «QA»\. \| Está desactivada/)

  // Con sus scripts apagados, nadie guarda el token ni el reto.
  const off = build(db)
  off.nodes[0].request.scripts = false
  found = texts(off)
  assert.ok(
    found.some(text => /Token \| Falta la variable «reto».*script previo de esta solicitud.*desactivado/.test(text))
  )
  assert.ok(
    found.some(text =>
      /Pedido \| La variable «token» está vacía\. \| La guarda el script de «Token», que está desac/.test(text)
    )
  )

  // Si la solicitud que lo guarda no está en el flujo o va después, lo dice.
  found = texts(build(db, [c.items[1]]))
  assert.ok(
    found.some(text => /«token» está vacía.*script de «Token» \(Tienda\)\. Añade/.test(text)),
    found.join('\n')
  )
  found = texts(build(db, [c.items[1], c.items[0]]))
  assert.ok(found.some(text => /«token» está vacía.*no va antes de este paso/.test(text)))

  // Valor en otro entorno, y valor en ninguno.
  env.vars = [pair('baseUrl', base)]
  db.envs.push({id: 'e2', name: 'Producción', vars: [pair('cliente', 'C-9')]})
  assert.ok(texts(build(db)).some(text => /«cliente».*Tiene valor en el entorno «Producción»/.test(text)))
  db.envs.pop()
  assert.ok(texts(build(db)).some(text => /«cliente».*Escribe su valor en el entorno «QA»/.test(text)))
})

test('la consola del historial no guarda el token que escribió un script', async t => {
  const {base} = await service(t)
  const db = catalog(base)
  const [token, order] = db.collections[0].items
  // «acceso» no parece un secreto por su nombre: se reconoce por la respuesta y por la cabecera enviada.
  token.events[1].code =
    "pm.environment.set('acceso', pm.response.json().access_token)\nconsole.log('uno', pm.response.json().access_token)"
  db.collections[0].auth.secret = '{{acceso}}'
  order.events[0].code =
    "console.log('dos', pm.environment.get('acceso'), pm.response.json().ok)\npm.test('igual', () => pm.expect(pm.environment.get('acceso')).to.equal('otro'))"
  db.envs[0].vars.push(pair('cliente', 'C-1'))
  const {done} = await run(build(db))
  const [first, second] = done.map(([, , d]) => d.details)
  assert.deepEqual(first.logs, ['uno ***'])
  assert.deepEqual(second.logs, ['dos *** true'])
  assert.match(second.tests[0].error, /\*\*\*/)
  assert.ok(!JSON.stringify(done).includes('"logs":["uno secreto'))
  assert.ok(!JSON.stringify([first, second]).includes('secreto-1'))
})

test('el diagnóstico de una llamada usa lo que se envió, sin guardar valores', async t => {
  const {base} = await service(t)
  const db = catalog(base)
  const [, order] = db.collections[0].items
  db.envs[0].vars.push(pair('cliente', 'C-1'))
  const explain = async flow => {
    const {done} = await run(flow)
    const [state, name, detail] = done.at(-1)
    const node = flow.nodes.find(n => n.name === name)
    const event = {state, node: node.id, status: detail.status, ms: detail.ms}
    return {detail, issues: diagnose(event, detail.details, {flow, node, db})}
  }
  // Va solo: usa el token viejo del entorno y el servicio lo rechaza.
  let {detail, issues} = await explain(build(db, [order]))
  assert.equal(detail.status, 401)
  assert.match(issues[0].text, /rechazó la credencial/)
  assert.ok(issues.some(i => /Falló la prueba «aceptado»/.test(i.text)))
  assert.deepEqual(detail.details.setup, {
    ...{environment: 'QA', auth: 'bearer', scripts: {total: 3, on: true}},
    ...{missing: [], empty: []}
  })

  // Sin la variable no llega a enviarse, y el registro conserva el motivo.
  db.envs[0].vars = db.envs[0].vars.filter(v => v.key !== 'cliente')
  ;({detail, issues} = await explain(build(db, [order])))
  assert.equal(detail.details.request, undefined)
  assert.deepEqual(detail.details.setup.missing, ['cliente'])
  assert.match(issues[0].text, /Falta la variable «cliente» en el entorno «QA»/)
  assert.equal(issues.length, 1)

  // Un servidor apagado se explica por su código, no por el texto del error.
  db.envs[0].vars = [pair('baseUrl', 'http://127.0.0.1:1'), pair('token', 'x'), pair('cliente', 'C-1')]
  ;({issues} = await explain(build(db, [order])))
  assert.match(issues[0].hint, /Revisa el puerto/)
  assert.deepEqual((await explain(build(catalog(base), [catalog(base).collections[0].items[0]]))).issues, [])
})
