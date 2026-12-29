import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {openApi} from '../openapi.js'
import {prepare, request, storable, exportCollection, importCollection, curl} from '../public/model.js'
import {differences} from '../public/diff.js'
import {mockServer} from '../mock.js'
import {captureRoutes, flowCall, mockEnvironment} from '../public/mock-capture.js'
import {debuggerSession} from '../debug.js'
import {newAuth} from '../public/auth.js'
import {vaultChannel} from '../vault.js'
import {createServer} from '../server.js'
import {once} from 'node:events'

test('OpenAPI YAML importa referencias, operaciones, ejemplos y parámetros opcionales', () => {
  const {collection: c} = openApi(`openapi: 3.1.0
info: {title: Tienda}
servers: [{url: "https://tienda.example/api/"}]
paths:
  /items/{id}:
    parameters:
      - {in: path, name: id, example: 22, required: true}
    post:
      summary: Editar
      tags: [Items]
      parameters:
        - {in: query, name: lang, example: español, required: true}
        - {in: header, name: X-Preview}
      requestBody:
        content:
          application/json:
            schema: {$ref: '#/components/schemas/Item'}
components:
  schemas:
    Item:
      type: object
      properties:
        price: {type: number, example: 5}
        id: {type: integer, readOnly: true}`)
  const r = c.items[0]
  assert.equal(c.name, 'Tienda')
  assert.deepEqual(r.folders, ['Items'])
  assert.equal(r.headers[0].enabled, false)
  assert.equal(
    prepare(r, {vars: [...c.vars, {key: 'baseUrl', value: 'http://localhost', enabled: true}]}, 10).url,
    'https://tienda.example/api/items/22?lang=espa%C3%B1ol'
  )
  assert.deepEqual(JSON.parse(r.body), {price: 5})
  assert.equal(importCollection(exportCollection(c)).collection.items[0].method, 'POST')
})
test('Swagger 2 genera formularios y no descarga referencias remotas', () => {
  const {collection: c, warnings} = openApi(
    JSON.stringify({
      swagger: '2.0',
      host: 'example.org',
      basePath: '/v1',
      paths: {
        '/upload': {
          post: {parameters: [{name: 'file', in: 'formData', type: 'file'}, {$ref: 'https://example.invalid/data'}]}
        }
      }
    })
  )
  assert.equal(c.items[0].parts[0].type, 'file')
  assert.equal(c.vars[0].value, 'https://example.org/v1')
  assert.match(warnings[0], /externas/)
  assert.throws(() => openApi('{"paths":{}}'), /Swagger/)
})
test('comparación JSON distingue ausencias, tipos, posiciones y claves con puntos', () => {
  const left = '{"a.b":[{"id":1}],"gone":null,"ok":true}'
  const right = '{"ok":true,"a.b":[{"id":"1"}],"new":false}'
  assert.deepEqual(
    differences(left, right).rows.map(r => [r.path, r.kind]),
    [
      ['$["a.b"][0].id', 'Cambio'],
      ['$.gone', 'Eliminado'],
      ['$.new', 'Añadido']
    ]
  )
  assert.equal(differences(left, right, 1).truncated, true)
  assert.deepEqual(differences('{"a":1,"b":2}', '{"b":2,"a":1}').rows, [])
  assert.equal(differences('texto', 'otro').rows[0].path, 'Cuerpo')
})
const route = {method: 'GET', path: '/items/:id', body: '{"n":5}', json: true, status: 200, delay: 30}
test('mock local acepta rutas, demoras y errores, mantiene la configuración ante datos inválidos y se detiene', async t => {
  const mock = mockServer()
  t.after(mock.close)
  const {origin} = await mock.handle({action: 'start', rows: [route, {...route, path: '/items/fail', status: 503}]})
  assert.match(origin, /^http:\/\/127\.0\.0\.1:/)
  const start = Date.now()
  assert.deepEqual(await (await fetch(origin + '/items/1?q=secret')).json(), {n: 5})
  assert.ok(Date.now() - start >= 25)
  assert.equal((await fetch(origin + '/items/fail')).status, 503)
  assert.equal((await fetch(origin + '/items/1', {method: 'POST'})).status, 404)
  await assert.rejects(mock.handle({action: 'start', rows: [route, route]}), /duplicada/)
  const info = await mock.handle({action: 'status'})
  assert.equal(info.hits.length, 3)
  assert.ok(!JSON.stringify(info).includes('secret'))
  await mock.handle({action: 'stop'})
  await assert.rejects(fetch(origin + '/items/1'))
})
test('OpenAPI elige API key, Digest u OAuth 2.0 y deja las credenciales como variables', () => {
  const security = name => ({responses: {}, security: [{[name]: ['leer', 'crear']}]})
  const spec = {
    openapi: '3.0.0',
    info: {title: 'x'},
    servers: [{url: 'https://x.pe'}],
    paths: {'/a': {get: security('clave'), post: security('oauth'), put: security('digest')}},
    components: {
      securitySchemes: {
        clave: {type: 'apiKey', in: 'query', name: 'api_key'},
        digest: {type: 'http', scheme: 'Digest'},
        oauth: {
          type: 'oauth2',
          flows: {
            implicit: {authorizationUrl: 'https://x.pe/i'},
            authorizationCode: {authorizationUrl: 'https://x.pe/entrar', tokenUrl: 'https://x.pe/token'}
          }
        }
      }
    }
  }
  const {collection: c} = openApi(JSON.stringify(spec))
  const [get, post, put] = c.items.map(r => r.auth)
  assert.deepEqual([get.type, get.key, get.secret, get.place], ['apikey', 'api_key', '{{clave}}', 'query'])
  assert.deepEqual([post.grant, post.authUrl, post.scope], ['authorization_code', 'https://x.pe/entrar', 'leer crear'])
  assert.deepEqual([post.clientId, post.secret], ['{{clientId}}', '{{clientSecret}}'])
  assert.equal(put.type, 'digest')
  assert.deepEqual(
    c.vars.map(v => v.key),
    ['openapiBaseUrl', 'clave', 'clientId', 'clientSecret']
  )
})
test('Llavero mantiene solo la referencia y consume un permiso para el origen autorizado', async t => {
  const app = createServer()
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => app.close())
  const origin = 'http://127.0.0.1:' + app.address().port
  const channel = vaultChannel(),
    signal = new AbortController().signal
  for (const type of ['basic', 'bearer']) {
    const r = request('Eco', 'GET', origin + '/api/eco')
    r.auth = {type, user: 'user', secret: '{{vault:qa}}'}
    const p = prepare(storable(r), {vars: []}, 3)
    assert.equal(p.vault.name, 'qa')
    assert.equal(p.headers.length, 0)
    assert.throws(() => curl(p), /Llavero/)
    const item = {ticket: type, name: 'qa', origin, secret: 'claveFicticia'}
    p.vault.ticket = type
    channel.receive(JSON.stringify(item))
    await assert.rejects(channel.authorizedSend({...p, url: 'https://example.invalid'}, signal), /destino/)
    channel.receive(JSON.stringify(item))
    const reply = await channel.authorizedSend(p, signal)
    const text = Buffer.from(reply.data, 'base64').toString()
    assert.ok(!text.includes('claveFicticia'))
    assert.match(JSON.parse(text).cabeceras.authorization, /^(Basic|Bearer) \*\*\*$/)
    await assert.rejects(channel.authorizedSend(p, signal), /caducado/)
  }
  // Los demás tipos reciben el secreto en el servidor, y tampoco lo devuelven.
  const key = request('Eco', 'GET', origin + '/api/eco')
  key.auth = {...newAuth('apikey'), key: 'X-Clave', secret: '{{vault:qa}}'}
  const p = prepare(storable(key), {vars: []}, 3)
  assert.ok(!JSON.stringify(p).includes('claveFicticia'))
  p.vault.ticket = 'apikey'
  channel.receive(JSON.stringify({ticket: 'apikey', name: 'qa', origin, secret: 'claveFicticia'}))
  const {data} = await channel.authorizedSend(p, signal)
  assert.equal(JSON.parse(Buffer.from(data, 'base64')).cabeceras['x-clave'], '***')
  for (const [auth, expected] of [
    [{type: 'awsv4', user: 'id'}, /^AWS4-HMAC-SHA256 Credential=id\//],
    [{type: 'jwt', payload: '{"a":1}'}, /^Bearer ey/]
  ]) {
    const signed = request('Eco', 'GET', origin + '/api/eco')
    signed.auth = {...newAuth(auth.type), ...auth, secret: '{{vault:qa}}'}
    const payload = prepare(storable(signed), {vars: []}, 3)
    payload.vault.ticket = auth.type
    channel.receive(JSON.stringify({ticket: auth.type, name: 'qa', origin, secret: 'claveFicticia'}))
    const reply = await channel.authorizedSend(payload, signal)
    assert.match(JSON.parse(Buffer.from(reply.data, 'base64')).cabeceras.authorization, expected)
  }
  key.auth.place = 'query'
  assert.throws(() => prepare(key, {vars: []}, 3), /Llavero no funciona/)
})
test('depuración hace pausas reales, respeta rutas, inspecciona y permite detener sin lanzar Bash', async t => {
  const mock = mockServer(),
    debug = debuggerSession()
  t.after(mock.close)
  t.after(debug.stop)
  const {origin} = await mock.handle({action: 'start', rows: [route, {...route, path: '/err', status: 500}]})
  const base = {type: 'http', x: 0, y: 0, headers: '{}', method: 'GET', body: ''}
  const flow = {
    id: 'flow',
    name: 'flujo',
    zone: 'UTC',
    enabled: true,
    timeout: 3,
    entry: 'a',
    nodes: [
      {...base, id: 'a', name: 'a', url: origin + '/items/1', success: 'b'},
      {
        ...base,
        id: 'b',
        name: 'b',
        url: origin + '/err',
        headers: '{"X-Id":"{{id}}","X-Token":"{{token}}"}',
        bindings: {id: {from: 'a', field: 'json', path: ['n']}, token: {value: 'noMostrar'}},
        error: 'c'
      },
      {id: 'c', type: 'bash', name: 'c', x: 0, y: 0, command: 'echo "$CUYMAN_PREVIOUS_STATUS"'}
    ]
  }
  assert.throws(() => debug.handle({action: 'start', flow}), /Bash/)
  const first = debug.handle({action: 'start', flow, bash: true})
  const cmd = (action, pause) => debug.handle({id: first.id, action, pause, points: ['c']})
  async function paused() {
    for (let i = 0; i < 100; i++) {
      await wait(12)
      const s = cmd('status')
      if (s.state !== 'running') return s
    }
    throw Error('No se detuvo')
  }
  assert.equal(first.node, 'a')
  assert.equal((await mock.handle({action: 'status'})).hits.length, 0)
  cmd('step', 1)
  const b = await paused()
  assert.equal(b.node, 'b')
  assert.deepEqual(b.inspection.vars, [{id: '5', token: '***'}])
  assert.throws(() => cmd('step', 1), /procesada/)
  cmd('continue', 2)
  const c = await paused()
  assert.equal(c.node, 'c')
  assert.equal(c.inspection.vars[0].previousStatus, '500')
  assert.deepEqual(
    c.trace.map(r => r.code),
    [200, 500]
  )
  assert.equal(cmd('stop').state, 'cancelled')
  assert.throws(() => cmd('status'), /finalizó/)
})

test('el mock cuenta fallos por ruta, valida los códigos y reinicia al aplicar', async t => {
  const mock = mockServer()
  t.after(mock.close)
  const rows = [
    {...route, delay: 0, initialFailures: 2, failureStatus: 429},
    {...route, path: '/items/fijo', delay: 0}
  ]
  const {origin} = await mock.handle({action: 'start', rows})
  const get = id => fetch(origin + '/items/' + id)
  assert.equal((await get('fijo')).status, 200)
  const one = await get('1')
  assert.equal(one.status, 429)
  assert.deepEqual(await one.json(), {error: 'Fallo simulado', intento: 1})
  for (const rule of [
    {initialFailures: -1},
    {initialFailures: 1.5},
    {initialFailures: 1001},
    {failureStatus: 399},
    {failureStatus: 600}
  ]) {
    await assert.rejects(mock.handle({action: 'start', rows: [{...route, ...rule}]}), /fallos/)
  }
  assert.equal((await get('2')).status, 429)
  assert.equal((await get('1')).status, 200)
  const state = await mock.handle({action: 'status'})
  assert.ok(state.rows.every(r => !('called' in r)))
  await mock.handle({action: 'start', rows: state.rows})
  assert.equal((await get('2')).status, 429)
})

test('las llamadas ejecutadas se convierten en rutas y conservan estado, tipo y cuerpo', async t => {
  const json = [['Content-Type', 'application/json; charset=utf-8']]
  const call = (method, path, status, body, headers = json) => ({
    ...{name: method + ' ' + path, method, url: 'https://api.ejemplo.com/v1' + path, status, headers, body}
  })
  const {rows, added, repeated, skipped, first} = captureRoutes(
    [
      call('GET', '/usuarios?pagina=1', 500, '{"error":1}'),
      call('GET', '/usuarios?pagina=2', 200, '[1]'),
      call('GET', '/usuarios', 503, '{"error":2}'),
      call('POST', '/usuarios', 201, {id: 7}),
      call('GET', '/informe', 200, '<b>hola</b>', [['content-type', 'text/html; charset=utf-8']]),
      call('GET', '/roto', 200, 'no es json'),
      call('GET', '/grande', 200, 'x'.repeat(1024 * 1024 + 1)),
      {name: 'Foto', problem: 'La respuesta no es texto.'},
      {...call('GET', '/caido', -1, ''), name: 'Caído'}
    ],
    [{method: 'GET', path: '/v1/usuarios', status: 200, delay: 0, json: true, body: 'vieja'}]
  )
  assert.deepEqual([added, repeated, skipped.length], [4, 2, 3])
  assert.equal(first.path, '/v1/usuarios')
  assert.deepEqual(
    rows.map(r => [r.method, r.path, r.status, r.json]),
    [
      ['GET', '/v1/usuarios', 200, true],
      ['POST', '/v1/usuarios', 201, true],
      ['GET', '/v1/informe', 200, false],
      ['GET', '/v1/roto', 200, false]
    ]
  )
  const mock = mockServer()
  t.after(mock.close)
  const {origin} = await mock.handle({action: 'start', rows})
  const get = async (path, init) => {
    const res = await fetch(origin + path, init)
    return [res.status, res.headers.get('content-type'), await res.text()]
  }
  assert.deepEqual(await get('/v1/usuarios?pagina=9'), [200, 'application/json; charset=utf-8', '[1]'])
  assert.equal((await get('/v1/usuarios', {method: 'POST'}))[0], 201)
  assert.deepEqual(await get('/v1/informe'), [200, 'text/html; charset=utf-8', '<b>hola</b>'])
  // Las rutas y su origen siguen ahí al volver a abrir el diálogo.
  assert.equal((await mock.handle({action: 'status'})).rows[0].source, 'https://api.ejemplo.com')
  await assert.rejects(mock.handle({action: 'start', rows: [{...rows[0], type: 'a\r\nX: 1'}]}), /contenido/)

  // Una llamada del historial llega con el cuerpo ya interpretado y los secretos ocultos.
  const event = {step: 'Token'}
  const response = {status: 200, headers: json, body: {access_token: '***'}}
  const request = {method: 'POST', url: 'https://sso.ejemplo.com/token'}
  assert.match(
    captureRoutes([flowCall({event, details: {request, response}})]).rows[0].body,
    /"access_token": "\*\*\*"/
  )
  const silent = {request, response: {status: 200, headers: json}, recordBody: false}
  assert.match(captureRoutes([flowCall({event, details: silent})]).skipped[0], /^Token · .*cuerpos/)
})

test('el entorno del mock copia el elegido y solo cambia las direcciones simuladas', () => {
  const row = (key, value, enabled = true) => ({key, value, enabled})
  const db = {
    envId: 'e1',
    globals: [row('sso', 'https://sso.ejemplo.com')],
    collections: [{vars: [row('api', 'https://otro.ejemplo.com'), row('pagos', 'https://api.ejemplo.com/pagos')]}],
    envs: [{id: 'e1', name: 'QA', vars: [row('api', 'https://api.ejemplo.com/v1'), row('user', 'ana')]}]
  }
  const origins = ['https://api.ejemplo.com', 'https://sso.ejemplo.com', 'https://fija.ejemplo.com']
  const first = mockEnvironment(db, origins, 'http://127.0.0.1:5001')
  assert.deepEqual([first.changed, first.literal], [3, ['https://fija.ejemplo.com']])
  assert.equal(first.env.name, 'Mock · QA')
  assert.deepEqual(Object.fromEntries(first.env.vars.map(v => [v.key, v.value])), {
    ...{api: 'http://127.0.0.1:5001/v1', user: 'ana'},
    ...{pagos: 'http://127.0.0.1:5001/pagos', sso: 'http://127.0.0.1:5001'}
  })
  assert.equal(db.envs[0].vars[0].value, 'https://api.ejemplo.com/v1')

  // Con otro puerto actualiza el mismo entorno, aunque ahora sea el elegido.
  db.envId = first.env.id
  const again = mockEnvironment(db, origins, 'http://127.0.0.1:6002')
  assert.equal(again.env, first.env)
  assert.equal(db.envs.length, 2)
  assert.equal(again.env.vars[0].value, 'http://127.0.0.1:6002/v1')

  // Un dominio que solo empieza igual no cuenta, y sin variables no se crea nada.
  const none = {
    envId: 'x',
    globals: [],
    collections: [],
    envs: [{id: 'x', name: 'A', vars: [row('u', 'https://api.ejemplo.com.mx')]}]
  }
  assert.deepEqual([mockEnvironment(none, origins, 'http://127.0.0.1:1').changed, none.envs.length], [0, 1])
})
