// Socket.IO, MQTT y gRPC contra sus servidores de referencia: aedes, socket.io y grpc-js.
import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {PassThrough} from 'node:stream'
import grpc from '@grpc/grpc-js'
import protoLoader from '@grpc/proto-loader'
import {ReflectionService} from '@grpc/reflection'
import {Aedes} from 'aedes'
import {Server as SocketServer} from 'socket.io'
import {createWebSocketStream, WebSocketServer} from 'ws'
import {liveConnections} from '../live.js'
import {fillBinary, readPacket} from '../live-io.js'
import {parseProtos, sample} from '../live-grpc.js'
import {packetReader} from '../live-mqtt.js'

const dir = mkdtempSync(join(tmpdir(), 'cm-proto-'))
const connections = liveConnections()
const cleanup = []
const listen = async server => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  cleanup.push(() => server.close())
  return server.address().port
}
after(async () => {
  connections.stop()
  for (const close of cleanup.reverse()) await close()
  rmSync(dir, {recursive: true, force: true})
})

// Abre una conexión y llama a `step` con cada novedad. Devuelve todas al cerrarse.
async function session(command, step = () => {}) {
  const res = Object.assign(new PassThrough(), {writeHead() {}})
  const lines = []
  let id
  await connections.connect({headers: [], timeout: 5, ...command}, res).catch(async error => {
    await once(res.destroy(), 'close') // Como hace el servidor al responder con el error.
    throw error
  })
  let rest = ''
  for await (const chunk of res) {
    const parts = (rest + chunk).split('\n')
    rest = parts.pop()
    for (const part of parts) {
      const line = JSON.parse(part)
      lines.push(line)
      id ??= line.head?.id
      await step(line, cmd => connections.handle({id, ...cmd}), lines)
    }
  }
  return lines
}
const messages = lines => lines.flatMap(line => line.message ?? [])
const notes = lines => lines.flatMap(line => line.note?.data ?? [])

// ---------- Socket.IO
let io
before(async () => {
  const server = http.createServer()
  const sockets = new SocketServer(server, {pingInterval: 300, pingTimeout: 300})
  io = 'http://127.0.0.1:' + (await listen(server))
  cleanup.push(() => sockets.close())
  sockets.on('connection', socket => {
    socket.emit('hola', {
      token: socket.handshake.auth.token,
      sala: socket.handshake.query.sala,
      x: socket.handshake.headers['x-prueba']
    })
    socket.on('eco', (...args) => {
      const ack = typeof args.at(-1) === 'function' ? args.pop() : undefined
      socket.emit('eco', ...args)
      ack?.('ok', args.length)
    })
    socket.on('pregunta', () => socket.emit('dime', 1, () => {}))
    socket.on('fuera', () => socket.disconnect())
  })
  sockets
    .of('/privado')
    .use((socket, next) => next(socket.handshake.auth.token === 'abc' ? undefined : Error('sin permiso')))
  sockets.of('/privado').on('connection', socket => socket.emit('dentro'))
})

test('Socket.IO: eventos, varios argumentos, confirmación, binario y autenticación', async () => {
  const lines = await session(
    {kind: 'io', url: io + '/?sala=uno', handshake: {token: 'abc'}, headers: [['X-Prueba', 'si']]},
    async ({head, message}, run) => {
      if (head) await run({action: 'send', event: 'eco', text: '{"a": 1}', list: false, ack: true})
      if (message?.tag) await run({action: 'send', event: 'eco', text: '[1, "dos", null]', list: true})
      if (message?.data === '[1,"dos",null]') await run({action: 'send', event: 'eco', text: 'texto {'})
      if (message?.data === '"texto {"') await run({action: 'send', event: 'eco', base64: 'AP8='})
      if (message?.data.includes('base64')) await run({action: 'send', event: 'pregunta', text: ''})
      if (message?.name === 'dime') await run({action: 'close'})
    }
  )
  assert.match(lines[0].head.detail, /^sid /)
  assert.deepEqual(
    messages(lines).map(({name, data, tag}) => [name, data, tag]),
    [
      ['hola', '{"token":"abc","sala":"uno","x":"si"}', undefined],
      ['eco', '{"a":1}', undefined],
      ['eco', '["ok",1]', 'confirmación'],
      ['eco', '[1,"dos",null]', undefined],
      ['eco', '"texto {"', undefined],
      ['eco', '{"base64":"AP8="}', undefined],
      ['dime', '1', 'pide confirmación']
    ]
  )
  assert.equal(lines.at(-1).close.error, undefined)
})

test('Socket.IO: espacios de nombres, rechazo y desconexión del servidor', async () => {
  await assert.rejects(session({kind: 'io', url: io + '/privado'}), /sin permiso/)
  await assert.rejects(session({kind: 'io', url: io + '/no-existe'}), /Invalid namespace/)
  await assert.rejects(session({kind: 'io', url: io, path: '/otra'}), /404|400|cerró|hang up/)
  const inside = await session(
    {kind: 'io', url: io + '/privado', handshake: {token: 'abc'}},
    ({message}, run) => message && run({action: 'close'})
  )
  assert.equal(messages(inside)[0].name, 'dentro')
  const out = await session(
    {kind: 'io', url: io},
    ({head}, run) => head && run({action: 'send', event: 'fuera', text: ''})
  )
  assert.match(out.at(-1).close.error, /espacio de nombres/)
  await session({kind: 'io', url: io}, async ({head}, run) => {
    if (!head) return
    await assert.rejects(run({action: 'send', event: '', text: ''}), /nombre del evento/)
    await assert.rejects(run({action: 'send', event: 'connect', text: ''}), /reservado/)
    await assert.rejects(run({action: 'send', event: 'x', text: '{}', list: true}), /lista JSON/)
    await run({action: 'close'})
  })
})

test('Socket.IO: responde a los latidos del servidor', async () => {
  const start = Date.now()
  const lines = await session({kind: 'io', url: io}, ({head}, run) => {
    if (head) setTimeout(() => run({action: 'close'}), 1500)
  })
  assert.ok(Date.now() - start > 1400, 'el servidor cortó la conexión')
  assert.equal(lines.at(-1).close.error, undefined)
})

test('Socket.IO: lee paquetes con todos sus campos', () => {
  assert.deepEqual(readPacket('2/admin,7["hola",1]'), {type: 2, count: 0, nsp: '/admin', ack: 7, data: ['hola', 1]})
  assert.deepEqual(readPacket('51-["x",{"_placeholder":true,"num":0}]').count, 1)
  assert.deepEqual(readPacket('2["a,b"]'), {type: 2, count: 0, nsp: '/', ack: undefined, data: ['a,b']})
  assert.equal(readPacket('2{'), undefined)
  assert.deepEqual(fillBinary([{a: {_placeholder: true, num: 0}}], [Buffer.from('x')]), [{a: {base64: 'eA=='}}])
})

// ---------- MQTT
let broker, mqtt, mqttWs
before(async () => {
  broker = await Aedes.createBroker({heartbeatInterval: 60000})
  broker.authenticate = (client, user, password, done) =>
    user === 'malo' ? done(Object.assign(Error('no'), {returnCode: 4})) : done(null, true)
  broker.authorizeSubscribe = (client, sub, done) => done(null, sub.topic === 'vedado' ? null : sub)
  mqtt = 'mqtt://127.0.0.1:' + (await listen(net.createServer(broker.handle)))
  const server = http.createServer()
  new WebSocketServer({server}).on('connection', (socket, req) => broker.handle(createWebSocketStream(socket), req))
  mqttWs = 'ws://127.0.0.1:' + (await listen(server)) + '/mqtt'
  cleanup.push(() => new Promise(resolve => broker.close(resolve)))
})

for (const over of ['TCP', 'WebSocket'])
  test('MQTT por ' + over + ': se suscribe, publica con cada QoS y cancela', async () => {
    const topic = 'casa/' + over
    const subs = [{topic: 'casa/#', qos: 2}]
    const lines = await session(
      {kind: 'mqtt', url: over === 'TCP' ? mqtt : mqttWs, clientId: 'prueba-' + over, subs},
      async ({note, message}, run, all) => {
        if (note?.data.startsWith('Suscrito a casa'))
          for (const qos of [0, 1, 2]) await run({action: 'send', topic, qos, text: 'hola ' + qos})
        if (messages(all).length === 3 && message) await run({action: 'send', topic, base64: 'AP8='})
        if (message?.binary) await run({action: 'subscribe', subs: [{topic: 'vedado', qos: 0}]})
        if (note?.failed) await run({action: 'close'})
      }
    )
    assert.match(lines[0].head.detail, new RegExp('3.1.1 · cliente prueba-' + over))
    assert.deepEqual(
      messages(lines).map(({name, data, tag}) => [name, data, tag]),
      [
        [topic, 'hola 0', undefined],
        [topic, 'hola 1', 'QoS 1'],
        [topic, 'hola 2', 'QoS 2'],
        [topic, 'AP8=', undefined]
      ]
    )
    assert.deepEqual(notes(lines), [
      'Suscrito a casa/# · QoS 2',
      'Suscripción cancelada · casa/#',
      'No se pudo suscribir a vedado. error sin especificar (128)'
    ])
    assert.equal(lines.at(-1).close.error, undefined)
  })

test('MQTT: mensajes retenidos, credenciales y errores claros', async () => {
  await session({kind: 'mqtt', url: mqtt}, async ({head}, run) => {
    if (!head) return
    await run({action: 'send', topic: 'fijo', text: 'guardado', retain: true, qos: 1})
    await assert.rejects(run({action: 'send', topic: 'a/+', text: ''}), /no puede llevar/)
    await assert.rejects(run({action: 'send', topic: '', text: ''}), /tema del mensaje/)
    await run({action: 'close'})
  })
  const later = await session(
    {kind: 'mqtt', url: mqtt, username: 'ana', password: 'x', subs: [{topic: 'fijo', qos: 0}]},
    ({message}, run) => message && run({action: 'close'})
  )
  assert.deepEqual([messages(later)[0].data, messages(later)[0].tag], ['guardado', 'retenido'])
  await assert.rejects(session({kind: 'mqtt', url: mqtt, username: 'malo'}), /usuario o contraseña incorrectos \(134\)/)
  await assert.rejects(session({kind: 'mqtt', url: 'mqtt://127.0.0.1:1'}), /ECONNREFUSED/)
  await assert.rejects(session({kind: 'mqtt', url: 'http://127.0.0.1'}), /mqtt:\/\/ o mqtts:\/\//)
  await assert.rejects(session({kind: 'mqtt', url: io.replace('http', 'mqtt')}), /no habla MQTT/)
})

test('MQTT 5: lee las propiedades y los motivos del servidor', async () => {
  // Servidor mínimo: acepta con propiedades, confirma, publica y se despide con un motivo.
  const seen = []
  const port = await listen(
    net.createServer(socket => {
      const read = packetReader(({type, flags, body}) => {
        seen.push([type, flags, body.toString('hex')])
        if (type === 1) socket.write(Buffer.from('2006000003210014', 'hex'))
        if (type === 8)
          socket.write(Buffer.concat([Buffer.from('9004', 'hex'), body.subarray(0, 2), Buffer.from('0001', 'hex')]))
        if (type === 3) {
          socket.write(Buffer.from('300a0001740501000461' + '6862', 'hex').subarray(0, 0))
          socket.write(
            Buffer.concat([Buffer.from([0x30, 3 + 3 + 2]), Buffer.from('000174' + '020101' + '6869', 'hex')])
          )
          socket.end(Buffer.from('e0028b00', 'hex'))
        }
      })
      socket.on('data', read)
      socket.on('error', () => {})
    })
  )
  const lines = await session(
    {kind: 'mqtt', url: 'mqtt://127.0.0.1:' + port, version: 5, clientId: 'c', subs: [{topic: 't', qos: 1}]},
    ({note}, run) => (note ? run({action: 'send', topic: 't', text: 'x'}) : undefined)
  )
  assert.equal(seen[0][2], '00044d515454050200' + '3c00' + '000163')
  assert.deepEqual(seen[2], [3, 0, '0001740078'])
  assert.deepEqual(
    messages(lines).map(m => [m.name, m.data]),
    [['t', 'hi']]
  )
  assert.match(lines.at(-1).close.error, /el servidor se apaga \(139\)/)
})

test('MQTT: junta paquetes cortados en cualquier punto', () => {
  const big = Buffer.concat([Buffer.from([0x30, 0xc8, 0x01]), Buffer.alloc(200, 7)])
  const all = Buffer.concat([big, Buffer.from([0xd0, 0]), big])
  for (let i = 0; i <= all.length; i++) {
    const found = []
    const read = packetReader(({type, body}) => found.push([type, body.length]))
    read(all.subarray(0, i))
    read(all.subarray(i))
    assert.deepEqual(
      found,
      [
        [3, 200],
        [13, 0],
        [3, 200]
      ],
      'corte ' + i
    )
  }
  assert.throws(() => packetReader(() => {})(Buffer.from('30ffffffff', 'hex')), /no habla MQTT/)
})

// ---------- gRPC
const proto = `syntax = "proto3";
package tienda.v1;
import "google/protobuf/timestamp.proto";
enum Estado { NUEVO = 0; PAGADO = 1; }
message Pedido {
  string cliente_id = 1;
  int64 total = 2;
  Estado estado = 3;
  repeated string articulos = 4;
  map<string, int32> cantidades = 5;
  google.protobuf.Timestamp creado = 6;
  oneof pago { string tarjeta = 7; bytes vale = 8; }
  bool fallar = 9;
}
message Aviso { string texto = 1; int32 numero = 2; }
service Tienda {
  rpc Crear(Pedido) returns (Pedido);
  rpc Seguir(Pedido) returns (stream Aviso);
  rpc Sumar(stream Aviso) returns (Aviso);
  rpc Charlar(stream Aviso) returns (stream Aviso);
  rpc Lento(Aviso) returns (Aviso);
}`
let api
before(async () => {
  writeFileSync(join(dir, 'tienda.proto'), proto)
  const loaded = protoLoader.loadSync(join(dir, 'tienda.proto'), {keepCase: true, longs: String, enums: String})
  const {Tienda} = grpc.loadPackageDefinition(loaded).tienda.v1
  const server = new grpc.Server({'grpc.default_compression_algorithm': 2})
  server.addService(Tienda.service, {
    Crear({request, metadata}, done) {
      if (request.fallar) {
        const error = {code: grpc.status.NOT_FOUND, details: 'No hay cliente «ñ»', metadata: new grpc.Metadata()}
        error.metadata.set('pista', 'revisa')
        return done(error)
      }
      const auth = metadata.get('authorization')[0]
      done(null, {...request, articulos: [...(request.articulos ?? []), ...(auth ? [auth] : [])]})
    },
    Seguir(call) {
      for (let numero = 1; numero <= 3; numero++) call.write({texto: 'paso', numero})
      call.end()
    },
    Sumar(call, done) {
      let numero = 0
      call.on('data', item => (numero += item.numero))
      call.on('end', () => done(null, {texto: 'suma', numero}))
    },
    Charlar(call) {
      call.on('data', item => call.write({...item, texto: item.texto.toUpperCase()}))
      call.on('end', () => call.end())
    },
    Lento() {}
  })
  new ReflectionService(loaded).addToServer(server)
  const port = await new Promise((resolve, reject) =>
    server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (e, n) => (e ? reject(e) : resolve(n)))
  )
  api = 'grpc://127.0.0.1:' + port
  cleanup.push(() => server.forceShutdown())
})
const describe = extra => connections.handle({action: 'describe', url: api, timeout: 5, ...extra})
const call = (method, extra, step) =>
  session({kind: 'grpc', url: api, method: 'tienda.v1.Tienda/' + method, ...extra}, step)

test('gRPC: lee los mismos servicios por reflexión y desde un .proto', async () => {
  const remote = await describe()
  const local = await describe({url: 'grpc://127.0.0.1:1', protos: [{name: 'tienda.proto', text: proto}]})
  assert.deepEqual(remote, local)
  const [{name, methods}] = remote.services
  assert.equal(name, 'tienda.v1.Tienda')
  assert.deepEqual(
    methods.map(m => [m.name, m.client, m.server]),
    [
      ['Crear', false, false],
      ['Seguir', false, true],
      ['Sumar', true, false],
      ['Charlar', true, true],
      ['Lento', false, false]
    ]
  )
  assert.deepEqual(JSON.parse(methods[0].example), {
    cliente_id: '',
    total: '0',
    estado: 'NUEVO',
    articulos: [''],
    cantidades: {},
    creado: '2026-01-01T00:00:00Z',
    tarjeta: '',
    fallar: false
  })
})

test('gRPC: los cuatro tipos de llamada', async () => {
  const text = JSON.stringify({
    cliente_id: 'a1',
    total: '9007199254740993',
    estado: 'PAGADO',
    cantidades: {pan: 2},
    creado: '2026-12-26T10:00:00Z',
    vale: 'AP8='
  })
  const one = await call('Crear', {text, headers: [['Authorization', 'Bearer x']]})
  assert.deepEqual(JSON.parse(messages(one)[0].data), {
    clienteId: 'a1',
    total: '9007199254740993',
    estado: 'PAGADO',
    articulos: ['Bearer x'],
    cantidades: {pan: 2},
    creado: '2026-12-26T10:00:00Z',
    vale: 'AP8='
  })
  assert.deepEqual([one.at(-1).close.status, one.at(-1).close.failed], ['0 OK', false])
  const many = await call('Seguir', {text: '{}'})
  assert.deepEqual(
    messages(many).map(m => JSON.parse(m.data).numero),
    [1, 2, 3]
  )
  const sum = await call('Sumar', {}, async ({head}, run) => {
    if (!head) return
    for (const numero of [2, 3]) await run({action: 'send', text: JSON.stringify({numero})})
    await run({action: 'end'})
  })
  assert.deepEqual(JSON.parse(messages(sum)[0].data), {texto: 'suma', numero: 5})
  const chat = await call('Charlar', {}, async ({head, message}, run) => {
    if (head) {
      await assert.rejects(run({action: 'send', text: '{"nada": 1}'}), /no encaja con Aviso.*nada/)
      await run({action: 'send', text: '{"texto": "hola"}'})
    }
    if (message) await run({action: 'end'})
  })
  assert.equal(JSON.parse(messages(chat)[0].data).texto, 'HOLA')
  assert.equal(chat.at(-1).close.status, '0 OK')
})

test('gRPC: estados de error, plazo, cancelación y mensajes no válidos', async () => {
  const missing = await call('Crear', {text: '{"fallar": true}'})
  assert.deepEqual([missing.at(-1).close.status, missing.at(-1).close.reason], ['5 NOT_FOUND', 'No hay cliente «ñ»'])
  assert.ok(missing.some(({update}) => update?.headers.some(([k, v]) => k.endsWith('pista') && v === 'revisa')))
  const slow = await call('Lento', {text: '{}', timeout: 1})
  assert.equal(slow.at(-1).close.status, '4 DEADLINE_EXCEEDED')
  const stopped = await call('Lento', {text: '{}'}, ({head}, run) => head && run({action: 'close'}))
  assert.match(stopped.at(-1).close.reason, /cancelada/)
  await assert.rejects(call('Crear', {text: '{"estado": "ROTO"}'}), /no encaja con Pedido/)
  await assert.rejects(call('Crear', {text: '{'}), /no encaja con Pedido/)
  await assert.rejects(call('Nada', {text: '{}'}), /no tiene el método/)
  await assert.rejects(session({kind: 'grpc', url: api}), /Elige el método/)
  await assert.rejects(describe({url: 'grpc://127.0.0.1:1'}), /ECONNREFUSED/)
})

test('gRPC: explica los .proto incompletos y crea ejemplos recursivos', () => {
  const file = text => [{name: 'a.proto', text}]
  assert.throws(() => parseProtos(file('syntax = "proto3"; message A {')), /^Error: a\.proto: /)
  const other = 'syntax = "proto3"; import "comun/b.proto"; message A { B b = 1; }'
  assert.throws(() => parseProtos(file(other)), /Añade también comun\/b\.proto/)
  const root = parseProtos([
    ...file(other),
    {
      name: 'b.proto',
      text: 'syntax = "proto3"; import "google/protobuf/wrappers.proto"; message B { B hijo = 1; google.protobuf.Int32Value n = 2; }'
    }
  ])
  assert.deepEqual(sample(root.lookupType('A')), {b: {hijo: {hijo: {hijo: {}, n: 0}, n: 0}, n: 0}})
})

test('los nuevos protocolos no admiten el Llavero ni Digest', async () => {
  for (const [kind, url] of [
    ['io', io],
    ['mqtt', mqtt],
    ['grpc', api]
  ]) {
    await assert.rejects(session({kind, url, vault: {name: 'x'}}), /Llavero/)
    await assert.rejects(session({kind, url, auth: {type: 'digest'}}), /Digest/)
  }
  await assert.rejects(session({kind: 'toString', url: io}), /Acción desconocida/)
})
