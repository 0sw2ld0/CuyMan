// Socket.IO, MQTT y gRPC en la interfaz, contra sus servidores de referencia.
import {once} from 'node:events'
import http from 'node:http'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import net from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import grpc from '@grpc/grpc-js'
import protoLoader from '@grpc/proto-loader'
import {ReflectionService} from '@grpc/reflection'
import {Aedes} from 'aedes'
import {Server as SocketServer} from 'socket.io'
import {test, expect} from './fixtures.js'

const proto = `syntax = "proto3";
package tienda;
message Pedido { string cliente = 1; int32 unidades = 2; }
message Recibo { string texto = 1; int32 total = 2; }
service Pedidos {
  rpc Crear (Pedido) returns (Recibo);
  rpc Seguir (Pedido) returns (stream Recibo);
  rpc Sumar (stream Pedido) returns (Recibo);
}`
const dir = mkdtempSync(join(tmpdir(), 'cm-e2e-proto-'))
const file = join(dir, 'pedidos.proto')
let io, broker, tcp, rpc, mudo, ports

test.beforeAll(async () => {
  const web = http.createServer()
  io = new SocketServer(web)
  io.on('connection', socket => {
    socket.emit('bienvenida', {usuario: socket.handshake.auth.usuario ?? 'nadie'})
    socket.on('sumar', (a, b, done) => done(a + b))
    socket.on('eco', data => socket.emit('eco', data))
  })
  broker = await Aedes.createBroker()
  broker.authenticate = (client, user, password, done) => done(null, user === 'cuy' && String(password) === 'maiz')
  tcp = net.createServer(broker.handle)

  writeFileSync(file, proto)
  const definition = protoLoader.loadSync(file, {keepCase: true})
  const {Pedidos} = grpc.loadPackageDefinition(definition).tienda
  const service = {
    Crear: ({request, metadata}, done) =>
      request.unidades > 0
        ? done(null, {
            texto: 'Pedido de ' + request.cliente + ' · ' + metadata.get('x-tienda'),
            total: request.unidades
          })
        : done({code: grpc.status.INVALID_ARGUMENT, details: 'Pide al menos una unidad'}),
    Seguir(call) {
      for (const texto of ['Recibido', 'En camino', 'Entregado']) call.write({texto})
      call.end()
    },
    Sumar(call, done) {
      let total = 0
      call.on('data', ({unidades}) => (total += unidades))
      call.on('end', () => done(null, {texto: 'Suma', total}))
    }
  }
  const start = async reflection => {
    const server = new grpc.Server()
    server.addService(Pedidos.service, service)
    if (reflection) new ReflectionService(definition).addToServer(server)
    const port = await new Promise((resolve, reject) =>
      server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (e, p) => (e ? reject(e) : resolve(p)))
    )
    return {server, port}
  }
  rpc = await start(true)
  mudo = await start(false)
  web.listen(0, '127.0.0.1')
  tcp.listen(0, '127.0.0.1')
  await Promise.all([once(web, 'listening'), once(tcp, 'listening')])
  ports = {io: web.address().port, mqtt: tcp.address().port, grpc: rpc.port, mudo: mudo.port}
})
test.afterAll(async () => {
  rpc.server.forceShutdown()
  mudo.server.forceShutdown()
  await io.close()
  tcp.close()
  await new Promise(resolve => broker.close(resolve))
  rmSync(dir, {recursive: true, force: true})
})
test.beforeEach(async ({page}) => {
  await page.goto('/')
  await expect(page.locator('#response .status')).toHaveText('200 OK')
  await page.locator('.strip [data-act=new]').click()
})
const shot = (page, name) =>
  process.env.CUYMAN_SHOTS && page.screenshot({path: `${process.env.CUYMAN_SHOTS}/${name}.png`})
const items = page => page.locator('.liveItem:not(.note)')
const notes = page => page.locator('.liveItem.note')
const tab = (page, id) => page.locator(`#fields [data-id=${id}]`).click()
const status = page => page.locator('#response .status')

test.describe('evento reservado', () => {
  test.use({expectedError: /status of 400/})
  test('Socket.IO: se conecta con datos, emite eventos y pide confirmación', async ({page}) => {
    await page.locator('#method').selectOption('IO')
    await expect(page.locator('#url')).toHaveValue('https://')
    await page.locator('#url').fill(`http://127.0.0.1:${ports.io}`)
    await tab(page, 'Ajustes')
    await page.locator('[data-live-setting=handshake]').fill('{"usuario": "Cuy"}')
    await shot(page, 'io-ajustes')
    await page.locator('#send').click()
    await expect(status(page)).toHaveText('Conectado')
    // Al conectar se abre el editor del mensaje.
    await expect(page.locator('#ioEvent')).toBeVisible()
    await expect(items(page)).toHaveCount(1)
    await expect(items(page).first()).toContainText('bienvenida')
    await expect(items(page).first()).toContainText('"Cuy"')
    await page.locator('#ioEvent').fill('sumar')
    await page.locator('#format').selectOption('JSON')
    await page.locator('#ioList').check()
    await page.locator('#ioAck').check()
    await page.locator('#payload').fill('[2, 3]')
    await page.locator('#sendMessage').click()
    await expect(items(page)).toHaveCount(3)
    await expect(items(page).last()).toContainText('confirmación')
    await expect(items(page).last()).toContainText('5')
    await page.locator('#ioEvent').fill('eco')
    await page.locator('#ioAck').uncheck()
    await page.locator('#ioList').uncheck()
    await page.locator('#payload').fill('{"hola": true}')
    await page.keyboard.press('ControlOrMeta+Enter')
    await expect(items(page)).toHaveCount(5)
    await shot(page, 'io')
    // Reenviar recupera el evento además del texto.
    await page.locator('.liveItem.out').first().locator('.liveRow').click()
    await page.getByRole('button', {name: 'Editar y reenviar'}).click()
    await expect(page.locator('#ioEvent')).toHaveValue('sumar')
    await page.locator('#ioEvent').fill('connect')
    await page.locator('#sendMessage').click()
    await expect(notes(page).last()).toContainText('nombre reservado')
    await page.locator('#send').click()
    await expect(status(page)).toHaveText('Desconectado')
  })
})

test('MQTT: se suscribe, publica y cambia las suscripciones conectado', async ({page}) => {
  await page.locator('#url').pressSequentially(`mqtt://127.0.0.1:${ports.mqtt}`)
  await expect(page.locator('#method')).toHaveValue('MQTT')
  await expect(page.locator('#fields [data-id=Scripts]')).toHaveCount(0)
  await tab(page, 'Autorización')
  await page.locator('#auth').selectOption('basic')
  await page.locator('#user').fill('cuy')
  await page.locator('#secret').fill('maiz')
  await tab(page, 'Suscripciones')
  await expect(page.locator('#applySubs')).toBeDisabled()
  await page.locator('.sub input[placeholder]').first().pressSequentially('casa/#')
  await expect(page.locator('.sub')).toHaveCount(2)
  await expect(page.locator('.sub input[placeholder]').first()).toBeFocused()
  await page.locator('.sub select').first().selectOption('1')
  await page.locator('#send').click()
  await expect(notes(page).last()).toContainText('Suscrito a casa/# · QoS 1')
  await page.locator('#mqttTopic').fill('casa/sala')
  await page.locator('#mqttQos').selectOption('1')
  await page.locator('#payload').fill('21.5')
  await page.locator('#sendMessage').click()
  await expect(items(page)).toHaveCount(2)
  await expect(page.locator('.liveItem.in')).toContainText('casa/sala')
  await expect(page.locator('.liveItem.in')).toContainText('21.5')
  await shot(page, 'mqtt')
  await tab(page, 'Suscripciones')
  await page.locator('.sub input[placeholder]').last().fill('patio')
  await page.getByRole('button', {name: 'Quitar suscripción'}).first().click()
  await expect(page.locator('.sub')).toHaveCount(2)
  await page.locator('#applySubs').click()
  await expect(notes(page).filter({hasText: 'Suscripción cancelada · casa/#'})).toHaveCount(1)
  await expect(notes(page).filter({hasText: 'Suscrito a patio'})).toHaveCount(1)
  await shot(page, 'mqtt-suscripciones')
  await page.locator('#send').click()
  await expect(status(page)).toHaveText('Desconectado')
})

test('gRPC: lee los servicios del servidor y llama en los tres sentidos', async ({page}) => {
  await page.locator('#url').fill(`grpc://127.0.0.1:${ports.grpc}`)
  await expect(page.locator('#method')).toHaveValue('GRPC')
  await expect(page.locator('#send')).toContainText('Llamar')
  await page.locator('#loadServices').click()
  await expect(page.locator('#grpcCall optgroup[label="tienda.Pedidos"] option')).toHaveCount(3)
  await page.locator('#grpcCall').selectOption('tienda.Pedidos/Crear')
  await expect(page.locator('#inputs')).toContainText('Recibe Pedido y devuelve Recibo.')
  await shot(page, 'grpc-servicio')
  await tab(page, 'Cabeceras')
  await page.locator('#inputs').getByLabel('Clave').first().fill('x-tienda')
  await page.locator('#inputs').getByLabel('Valor').first().fill('Lima')
  await tab(page, 'Cuerpo')
  await expect(page.locator('#payload')).toHaveValue(/"cliente"/)
  await expect(page.locator('#sendMessage')).toBeHidden()
  await page.locator('#payload').fill('{"cliente": "Ana", "unidades": 2}')
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(status(page)).toHaveText('0 OK')
  await expect(items(page)).toHaveCount(2)
  await expect(items(page).last()).toContainText('Pedido de Ana · Lima')
  await shot(page, 'grpc')
  await page.locator('#payload').fill('{}')
  await page.locator('#send').click()
  await expect(status(page)).toHaveText('3 INVALID_ARGUMENT')
  await expect(notes(page).last()).toContainText('Pide al menos una unidad')

  await tab(page, 'Servicio')
  await page.locator('#grpcCall').selectOption('tienda.Pedidos/Seguir')
  await page.locator('#send').click()
  await expect(items(page).last()).toContainText('Entregado')
  await expect(status(page)).toHaveText('0 OK')

  await tab(page, 'Servicio')
  await page.locator('#grpcCall').selectOption('tienda.Pedidos/Sumar')
  await page.locator('#send').click()
  await expect(status(page)).toHaveText('En curso')
  for (const unidades of [4, 5]) {
    await page.locator('#payload').fill(`{"unidades": ${unidades}}`)
    await page.locator('#sendMessage').click()
  }
  await shot(page, 'grpc-flujo')
  await page.locator('#endMessages').click()
  await expect(status(page)).toHaveText('0 OK')
  await expect(items(page).last()).toContainText('9')
  await expect(page.locator('#endMessages')).toBeHidden()
})

test.describe('sin reflexión', () => {
  test.use({expectedError: /status of 400/})
  test('gRPC: usa los archivos .proto y los guarda con la solicitud', async ({page}) => {
    await page.locator('#url').fill(`grpc://127.0.0.1:${ports.mudo}`)
    await page.locator('#loadServices').click()
    await expect(page.locator('#inputs [role=alert]')).toContainText('no ofrece reflexión')
    await page.locator('#grpcSource').selectOption('files')
    await page.locator('#protoFiles').setInputFiles(file)
    await expect(page.locator('#inputs')).toContainText('pedidos.proto')
    await page.locator('#grpcCall').selectOption('tienda.Pedidos/Crear')
    await shot(page, 'grpc-archivos')
    await tab(page, 'Cuerpo')
    await page.locator('#payload').fill('{"cliente": "Luz", "unidades": 1}')
    await page.locator('#send').click()
    await expect(items(page).last()).toContainText('Pedido de Luz')
    await page.locator('#payload').fill('{"unidades": "muchas"}')
    await page.locator('#send').click()
    await expect(page.locator('#response')).toContainText('El mensaje no encaja con Pedido. tienda.Pedido.unidades')
    await expect(status(page)).toHaveText('No se llamó')
    // El método se conserva al cambiar de pestaña, aunque los servicios se carguen de nuevo.
    await page.locator('#method').selectOption('GET')
    await expect(page.locator('#url')).toHaveValue(`http://127.0.0.1:${ports.mudo}`)
    await page.locator('#method').selectOption('GRPC')
    await tab(page, 'Servicio')
    await expect(page.locator('#grpcCall')).toHaveValue('tienda.Pedidos/Crear')
  })
})
