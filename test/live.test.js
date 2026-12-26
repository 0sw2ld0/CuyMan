// Eventos SSE y WebSocket con servidores reales: lectura, límites, cierres y credenciales.
import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtempSync, rmSync} from 'node:fs'
import http from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createGzip, constants} from 'node:zlib'
import {WebSocket, WebSocketServer} from 'ws'
import {runCollection, select} from '../client.js'
import {maxLive} from '../live.js'
import {createServer} from '../server.js'
import {eventReader, liveLog, readLines} from '../public/live.js'
import {exportCollection, importCollection, pair, prepare, request} from '../public/model.js'
import {liveConfig, methodForUrl, prepareMessage, prepareSession, urlForMethod} from '../public/session.js'

const dir = mkdtempSync(join(tmpdir(), 'cm-vivo-'))
let app, api, sockets, origin, base, token, seen
const event = (n, name) => `${name ? `event: ${name}\n` : ''}data: ${n}\n\n`

before(async () => {
  app = createServer({agentHome: dir, workflowOptions: {dir, notify: () => {}}}).listen(0, '127.0.0.1')
  await once(app, 'listening')
  origin = 'http://127.0.0.1:' + app.address().port
  token = (await (await fetch(origin)).text()).match(/name="cuyman" content="([^"]+)"/)[1]
  api = http.createServer(async (req, res) => {
    if (req.url === '/salto') return res.writeHead(302, {Location: '/lento'}).end()
    if (req.url === '/cookie') return res.writeHead(200, {'Set-Cookie': 'sesion=abc'}).end()
    const zip = req.url === '/gzip'
    res.writeHead(200, {'Content-Type': 'text/event-stream', ...(zip ? {'Content-Encoding': 'gzip'} : {})})
    const out = zip ? createGzip({flush: constants.Z_SYNC_FLUSH}) : res
    if (zip) out.pipe(res)
    out.write(event(1, 'inicio'))
    if (req.url === '/grande') {
      for (let i = 0; i < 10 && !res.destroyed; i++)
        if (!res.write('data: ' + 'x'.repeat(1024 * 1024) + '\n\n'))
          await Promise.race([once(res, 'drain'), once(res, 'close')])
      return res.end()
    }
    if (req.url === '/infinito') return
    if (req.url === '/corte') return setTimeout(() => res.destroy(), 50)
    setTimeout(() => out.end(event(2)), req.url === '/lento' ? 1300 : 60)
  })
  sockets = new WebSocketServer({noServer: true, handleProtocols: names => (names.has('chat.v2') ? 'chat.v2' : false)})
  api.on('upgrade', (req, socket, head) => {
    seen = req
    if (req.url === '/no')
      return socket.end('HTTP/1.1 401 Unauthorized\r\nContent-Length: 11\r\nConnection: close\r\n\r\nfalta token')
    sockets.handleUpgrade(req, socket, head, client => {
      if (req.url === '/adios') client.close(4001, 'sin saldo')
      if (req.url === '/corte') client.terminate()
      client.on('message', (data, binary) => client.send(data, {binary}))
    })
  })
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  base = '127.0.0.1:' + api.address().port
})
after(() => {
  app.stopFlows()
  for (const client of sockets.clients) client.terminate()
  for (const server of [app, api]) {
    server.closeAllConnections()
    server.close()
  }
  rmSync(dir, {recursive: true, force: true})
})

const post = (path, body, options) =>
  fetch(origin + path, {
    method: 'POST',
    headers: {'content-type': 'application/json', origin, 'x-cuyman': token, 'sec-fetch-site': 'same-origin'},
    body: JSON.stringify(body),
    ...options
  })
const watch = (path, extra) =>
  post('/send', {method: 'GET', url: 'http://' + base + path, headers: [], body: '', timeout: 5, live: true, ...extra})
async function collect(response) {
  const lines = []
  await readLines(response, line => lines.push({...line, received: performance.now()}))
  return lines
}
const textOf = lines => lines.map(line => (line.chunk ? Buffer.from(line.chunk, 'base64').toString() : '')).join('')

test('lee eventos SSE cortados en cualquier punto', () => {
  const text =
    '\uFEFF: aviso\nevent: precio\r\ndata: {"a":\r\ndata: 1}\nid: 7\n\ndata:sin espacio\r\rretry: 5\n\nevent: vacio\n\ndata\n\n'
  const expected = [
    {name: 'precio', id: '7', data: '{"a":\n1}'},
    {name: 'message', id: undefined, data: 'sin espacio'},
    {name: 'message', id: undefined, data: ''}
  ]
  for (let i = 0; i <= text.length; i++) {
    const reader = eventReader()
    assert.deepEqual(
      [...reader.push(text.slice(0, i)), ...reader.push(text.slice(i)), ...reader.end()],
      expected,
      'corte ' + i
    )
  }
  const letters = eventReader()
  assert.deepEqual([...text].flatMap(c => letters.push(c)).concat(letters.end()), expected)
})

test('un evento sin su línea vacía final se marca como incompleto', () => {
  const reader = eventReader()
  assert.deepEqual(reader.push('data: uno\n\ndata: do'), [{name: 'message', id: undefined, data: 'uno'}])
  assert.deepEqual(reader.end(), [{name: 'message', id: undefined, data: 'do', partial: true}])
})

test('el registro conserva lo último dentro de sus límites', () => {
  const few = liveLog({rows: 3})
  for (let i = 1; i <= 5; i++) few.add({kind: 'in', data: String(i), size: 1})
  assert.deepEqual(
    few.rows.map(row => row.data),
    ['3', '4', '5']
  )
  assert.deepEqual([few.total, few.dropped], [5, 2])
  const small = liveLog({bytes: 10})
  for (const size of [6, 6, 40]) small.add({kind: 'in', data: '', size})
  assert.deepEqual(
    small.rows.map(row => row.size),
    [40]
  )
  small.clear()
  assert.deepEqual([small.rows.length, small.total, small.dropped], [0, 0, 0])
})

test('entrega los eventos SSE según llegan y no les aplica el tiempo de espera', async () => {
  const lines = await collect(await watch('/lento', {timeout: 1}))
  assert.equal(lines[0].head.status, 200)
  assert.equal(textOf(lines), event(1, 'inicio') + event(2))
  const chunks = lines.filter(line => line.chunk)
  assert.ok(chunks.at(-1).received - chunks[0].received > 800, 'los eventos llegaron juntos')
  const {end} = lines.at(-1)
  assert.equal(end.size, textOf(lines).length)
  assert.equal(end.ended, undefined)
})

test('sin pedirlo en vivo, o si no es SSE, la respuesta llega completa', async () => {
  const whole = await watch('/', {live: false})
  assert.match(whole.headers.get('content-type'), /^application\/json/)
  assert.equal(Buffer.from((await whole.json()).data, 'base64').toString(), event(1, 'inicio') + event(2))
  const plain = await post('/send', {method: 'GET', url: origin + '/api/uuid', headers: [], body: '', live: true})
  assert.match(plain.headers.get('content-type'), /^application\/json/)
})

test('sigue una redirección, descomprime y corta al llegar al límite', async () => {
  const moved = await collect(await watch('/salto', {redirects: true}))
  assert.equal(moved.at(-1).end.redirects.length, 1)
  assert.equal(moved.at(-1).end.url, 'http://' + base + '/lento')
  assert.equal(textOf(await collect(await watch('/gzip'))), event(1, 'inicio') + event(2))
  const big = await collect(await watch('/grande'))
  assert.deepEqual(big.at(-1).end.ended, {limit: 8})
  assert.equal(big.at(-1).end.size, 8 * 1024 * 1024)
})

test('avisa si el servidor corta los eventos a medias', async () => {
  const {end} = (await collect(await watch('/corte'))).at(-1)
  assert.match(end.ended.error, /a medias/)
})

const open = (path, extra, options) =>
  post('/socket', {action: 'open', url: 'ws://' + base + path, headers: [], timeout: 5, ...extra}, options)
// Abre un WebSocket y llama a `step` con cada novedad.
async function session(path, extra, step = () => {}) {
  const response = await open(path, extra)
  assert.equal(response.status, 200, response.status === 200 ? '' : (await response.json()).error)
  const lines = []
  let id
  await readLines(response, line => {
    lines.push(line)
    id ??= line.head?.id
    step(line, cmd => post('/socket', {id, ...cmd}))
  })
  return lines
}

test('WebSocket envía y recibe texto y binario, y cierra en orden', async () => {
  const lines = await session('/', {}, async ({head, message}, run) => {
    if (head) {
      await run({action: 'send', text: 'hola ñ'})
      await run({action: 'send', base64: 'AP8='})
    }
    if (message?.binary) await run({action: 'close'})
  })
  assert.equal(lines[0].head.status, 101)
  const messages = lines.flatMap(line => line.message ?? [])
  assert.deepEqual(
    messages.map(({data, binary, size}) => ({data, binary, size})),
    [
      {data: 'hola ñ', binary: false, size: 7},
      {data: 'AP8=', binary: true, size: 2}
    ]
  )
  assert.equal(lines.at(-1).close.code, 1000)
  const late = await post('/socket', {action: 'send', id: lines[0].head.id, text: 'x'})
  assert.equal(late.status, 400)
})

test('WebSocket lleva cabeceras, autorización calculada, subprotocolo y cookies de la sesión', async () => {
  await post('/send', {method: 'GET', url: 'http://' + base + '/cookie', headers: [], body: '', cookies: true})
  const auth = {
    type: 'jwt',
    algorithm: 'HS256',
    secret: 'x',
    payload: '{"a":1}',
    headers: '{}',
    prefix: 'Bearer',
    place: 'header'
  }
  const headers = [
    ['X-Prueba', 'uno'],
    ['Sec-WebSocket-Protocol', 'chat.v1, chat.v2']
  ]
  const [{head}] = await session('/', {headers, auth, cookies: true}, ({head}, run) => head && run({action: 'close'}))
  assert.equal(head.protocol, 'chat.v2')
  assert.equal(seen.headers['x-prueba'], 'uno')
  assert.equal(seen.headers.cookie, 'sesion=abc')
  assert.match(seen.headers.authorization, /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/)
  assert.equal(seen.headers.origin, undefined)
})

test('WebSocket explica los cierres y las conexiones rechazadas', async () => {
  const [, {close}] = await session('/adios')
  assert.deepEqual([close.code, close.reason], [4001, 'sin saldo'])
  assert.equal((await session('/corte')).at(-1).close.code, 1006)
  const error = async (path, extra) => {
    const response = await open(path, extra)
    assert.equal(response.status, 400)
    return (await response.json()).error
  }
  assert.match(await error('/no'), /401 Unauthorized.*falta token/)
  assert.match(await error('/', {url: 'http://' + base}), /ws:\/\//)
  assert.match(await error('/', {auth: {type: 'digest'}}), /Digest/)
  assert.match(await error('/', {vault: {name: 'x'}}), /Llavero/)
  assert.match(await error('/', {headers: [['Sec-WebSocket-Key', 'x']]}), /automáticamente/)
})

test('al cerrar la pestaña se corta la conexión, y no se abren más de las que caben', async () => {
  await Promise.all([...sockets.clients].map(client => once(client, 'close')))
  const controllers = Array.from({length: maxLive}, () => new AbortController())
  for (const {signal} of controllers) assert.equal((await open('/', {}, {signal})).status, 200)
  assert.match((await (await open('/')).json()).error, /conexiones en vivo/)
  assert.match((await (await watch('/infinito')).json()).error, /conexiones en vivo/)
  const closed = [...sockets.clients].map(client => once(client, 'close'))
  assert.equal(closed.length, maxLive)
  for (const controller of controllers) controller.abort()
  await Promise.all(closed)
  await session('/', {}, ({head}, run) => head && run({action: 'close'}))
})

test('el eco de prueba rechaza páginas web de otro origen y otras rutas', async () => {
  const connect = (path, options) =>
    new Promise(resolve => {
      const client = new WebSocket(origin.replace('http', 'ws') + path, options)
      client.on('open', () => (client.terminate(), resolve('abierto')))
      client.on('error', error => resolve(error.message))
    })
  assert.equal(await connect('/api/eco'), 'abierto')
  assert.match(await connect('/api/eco', {origin: 'https://otro.example'}), /404/)
  assert.match(await connect('/'), /404/)
})

test('la ruta de WebSocket exige la sesión de la app', async () => {
  const response = await fetch(origin + '/socket', {
    method: 'POST',
    headers: {'content-type': 'application/json', origin},
    body: '{}'
  })
  assert.equal(response.status, 403)
})

test('prepara la conexión y los mensajes con variables', () => {
  const env = {vars: [pair('base', 'https://api.example.com'), pair('n', '3')]}
  const r = request('Precios', 'WS', '{{base}}/precios?n={{n}}')
  r.auth = {type: 'bearer', secret: 'abc'}
  assert.deepEqual(prepareSession(r, env, 9), {
    kind: 'ws',
    url: 'wss://api.example.com/precios?n=3',
    headers: [['Authorization', 'Bearer abc']],
    timeout: 9
  })
  assert.throws(() => prepare(r, env), /solo admite solicitudes HTTP/)
  assert.throws(() => prepare(request('', 'GET', 'ws://x'), env), /método WS/)
  assert.throws(() => prepareSession(request('', 'WS', 'ftp://x'), env), /ws:\/\//)
  assert.deepEqual(prepareMessage({...r, format: 'JSON', body: '{"n": {{n}}}'}, env), {text: '{"n": 3}'})
  assert.throws(() => prepareMessage({...r, format: 'JSON', body: '{'}, env), /JSON inválido/)
  assert.throws(() => prepareMessage({...r, format: 'Ninguno', body: ''}, env), /Escribe un mensaje/)
})

test('prepara Socket.IO, MQTT y gRPC con variables', () => {
  const env = {vars: [pair('base', 'https://api.example.com'), pair('sala', 'norte')]}
  const io = {...request('', 'IO', '{{base}}/chat?v=1'), format: 'JSON', body: '["{{sala}}", 2]'}
  io.live = {event: 'unir {{sala}}', ack: true, list: true, handshake: '{"token": "{{sala}}"}'}
  assert.deepEqual(prepareSession(io, env, 9), {
    kind: 'io',
    url: 'https://api.example.com/chat?v=1',
    headers: [],
    timeout: 9,
    handshake: {token: 'norte'}
  })
  assert.deepEqual(prepareMessage(io, env), {event: 'unir norte', ack: true, list: true, text: '["norte", 2]'})
  assert.throws(() => prepareMessage({...io, live: {}}, env), /nombre del evento/)
  assert.throws(() => prepareSession({...io, live: {handshake: '[1]'}}, env), /objeto JSON/)

  const mqtt = {...request('', 'MQTT', 'mqtts://broker.example.com'), format: 'Texto', body: ''}
  mqtt.auth = {type: 'basic', user: '{{sala}}', secret: 'clave'}
  mqtt.live = {
    topic: 'casa/{{sala}}',
    qos: 1,
    retain: true,
    subs: [
      {topic: 'casa/{{sala}}/#', qos: 2},
      {topic: 'apagada', enabled: false}
    ]
  }
  assert.deepEqual(prepareSession(mqtt, env, 9), {
    kind: 'mqtt',
    url: 'mqtts://broker.example.com',
    headers: [],
    timeout: 9,
    version: 4,
    clientId: '',
    keepalive: 60,
    subs: [{topic: 'casa/norte/#', qos: 2}],
    username: 'norte',
    password: 'clave'
  })
  // Un mensaje vacío borra el retenido.
  assert.deepEqual(prepareMessage(mqtt, env), {topic: 'casa/norte', qos: 1, retain: true, text: ''})
  assert.throws(() => prepareSession({...mqtt, auth: {type: 'bearer', secret: 'x'}}, env), /Basic Auth/)

  const grpc = {...request('', 'GRPC', '{{base}}'), format: 'Ninguno', body: ''}
  assert.throws(() => prepareSession(grpc, env), /Elige en Servicio/)
  grpc.live = {call: 'saludo.Saludos/Hola', protos: [{name: 'a.proto', text: 'x'}]}
  assert.deepEqual(prepareSession(grpc, env, 9), {
    kind: 'grpc',
    url: 'grpcs://api.example.com',
    headers: [],
    timeout: 9,
    method: 'saludo.Saludos/Hola',
    protos: [], // Con reflexión, los archivos guardados no se envían.
    text: '{}'
  })
})

test('el esquema y el método van juntos', () => {
  assert.equal(methodForUrl('mqtt://x', 'GET'), 'MQTT')
  assert.equal(methodForUrl('grpcs://x', 'WS'), 'GRPC')
  assert.equal(methodForUrl('wss://x', 'MQTT'), 'MQTT') // MQTT también viaja por WebSocket.
  assert.equal(methodForUrl('https://x', 'IO'), 'IO')
  assert.equal(methodForUrl('https://x', 'MQTT'), 'GET')
  assert.equal(methodForUrl('{{base}}/x', 'POST'), 'POST')
  assert.equal(urlForMethod('https://x/y', 'GRPC'), 'grpcs://x/y')
  assert.equal(urlForMethod('ws://x', 'POST'), 'http://x')
  assert.equal(urlForMethod('', 'MQTT'), 'mqtts://')
  assert.equal(urlForMethod('mqtts://', 'GET'), '')
  assert.equal(urlForMethod('{{base}}/x', 'WS'), '{{base}}/x')
})

test('los datos de cada protocolo se guardan en la colección y se validan al importar', () => {
  const items = [
    {...request('Sala', 'IO', 'https://x.example/chat'), live: {event: 'hola', ack: true}},
    {...request('Sensor', 'MQTT', 'mqtt://x.example:1883'), live: {topic: 'a/b', subs: [{topic: 'a/#', qos: 1}]}},
    {...request('Saludo', 'GRPC', 'grpcs://x.example'), live: {call: 'a.B/C'}}
  ]
  const doc = exportCollection({id: 'c', name: 'Vivo', items})
  const back = importCollection(structuredClone(doc)).collection.items
  assert.deepEqual(
    back.map(r => [r.method, r.url]),
    items.map(r => [r.method, r.url])
  )
  assert.deepEqual(
    [liveConfig(back[0]).event, liveConfig(back[1]).subs[0].qos, liveConfig(back[2]).call],
    ['hola', 1, 'a.B/C']
  )
  doc.item[1]._cuyman = {topic: 7, qos: 9, keepalive: -1, version: 'x', subs: 'no'}
  const bad = importCollection(doc).collection.items[1]
  assert.deepEqual(liveConfig(bad), {
    topic: '',
    qos: 0,
    retain: false,
    version: 4,
    clientId: '',
    keepalive: 5,
    subs: []
  })
})

test('una colección conserva sus WebSocket y la ejecución los omite', async () => {
  const c = {
    id: 'c',
    name: 'Vivo',
    items: [{...request('Eco', 'WS', 'wss://api.example.com/eco'), format: 'JSON', body: '{}'}]
  }
  const doc = exportCollection(c)
  const {collection} = importCollection(doc)
  assert.deepEqual(
    [collection.items[0].method, collection.items[0].url, collection.items[0].body],
    ['WS', 'wss://api.example.com/eco', '{}']
  )
  doc.item[0].request.method = 'GET' // Así lo escribiría otra herramienta.
  assert.equal(importCollection(doc).collection.items[0].method, 'WS')
  const reports = []
  assert.equal(await runCollection(select(doc).collection, {}, report => reports.push(report)), true)
  assert.deepEqual([reports[0].skipped, reports[0].ok], [true, true])
  await runCollection(select(doc, 'Eco').collection, {}, report => reports.push(report))
  assert.match(reports[1].error, /solo están disponibles en la app/)
})
