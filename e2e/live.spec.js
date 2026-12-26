// Eventos SSE y WebSocket en la interfaz, con la API de prueba y un servidor que corta la conexión.
import {once} from 'node:events'
import http from 'node:http'
import {readFileSync} from 'node:fs'
import {test, expect} from './fixtures.js'

let api, base, waiting
test.beforeAll(async () => {
  api = http.createServer((req, res) => {
    res.writeHead(200, {'Content-Type': 'text/event-stream'})
    if (req.url === '/muchos')
      return res.end(Array.from({length: 2500}, (_, i) => `data: {"n": ${i + 1}}\n\n`).join(''))
    res.write('event: token\ndata: {"texto": "Hola"}\n\n')
    waiting = res
  })
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  base = 'http://127.0.0.1:' + api.address().port
})
test.afterAll(() => {
  api.closeAllConnections()
  api.close()
})
test.beforeEach(async ({page}) => {
  await page.goto('/')
  await expect(page.locator('#response .status')).toHaveText('200 OK')
})
const shot = (page, name) =>
  process.env.CUYMAN_SHOTS && page.screenshot({path: `${process.env.CUYMAN_SHOTS}/${name}.png`})
const items = page => page.locator('.liveItem:not(.note)')
const notes = page => page.locator('.liveItem.note')

test('muestra los eventos SSE según llegan', async ({page}) => {
  await page.getByRole('button', {name: /Pruebas HTTP/}).click()
  await page.getByRole('button', {name: /Eventos en vivo/}).click()
  await page.locator('#url').fill('{{baseUrl}}/eventos?cantidad=4&cada=400')
  await page.locator('#send').click()
  await expect(items(page)).toHaveCount(1)
  await expect(page.locator('.status.live')).toHaveText('En vivo')
  await expect(page.locator('#send')).toHaveText('Detener')
  await expect(items(page)).toHaveCount(4)
  await expect(items(page).first()).toContainText('avance')
  await expect(items(page).last()).toContainText('fin')
  await expect(notes(page)).toContainText('El servidor terminó la respuesta')
  await expect(page.locator('.status.live')).toHaveCount(0)
  await expect(page.locator('#send')).toContainText('Enviar')
  await items(page).last().locator('.liveRow').click()
  await expect(page.locator('.liveDetail pre')).toContainText('"mensaje": "Evento 4 de 4"')
  await shot(page, 'sse')
  await page.keyboard.press('ControlOrMeta+f')
  await page.keyboard.type('evento 2')
  await expect(items(page)).toHaveCount(1)
  await expect(page.locator('.liveTools [role=status]')).toHaveText('1 de 4')
  await page.locator('#viewMode').selectOption('Original')
  await expect(page.locator('#result')).toContainText('id: 4')
  const download = page.waitForEvent('download')
  await page.locator('[data-act=download]').click()
  expect(readFileSync(await (await download).path(), 'utf8')).toContain('event: fin')
})

test('detiene los eventos, ejecuta las pruebas y avisa de un corte', async ({page}) => {
  await page.locator('.strip [data-act=new]').click()
  await page.locator('#url').fill(base + '/abierto')
  await page.locator('#fields [data-id=Scripts]').click()
  await page.locator('#phase').selectOption('test')
  await page
    .locator('#script')
    .fill('pm.test("llega un token", () => pm.expect(pm.response.text()).to.include("Hola"))')
  await page.locator('#allow').check()
  await page.locator('#send').click()
  await expect(items(page)).toHaveCount(1)
  await page.locator('#send').click()
  await expect(notes(page)).toContainText('Detenido')
  await page.locator('#resultTabs [data-id=Pruebas]').click()
  await expect(page.locator('#result')).toContainText('llega un token')
  await page.locator('#send').click()
  await expect(items(page)).toHaveCount(1)
  waiting.destroy()
  await expect(page.locator('.liveItem.note.failed')).toContainText(
    'La conexión se cortó. El servidor la cerró a medias.'
  )
})

test('con muchos eventos conserva los últimos', async ({page}) => {
  await page.locator('.strip [data-act=new]').click()
  await page.locator('#url').fill(base + '/muchos')
  await page.locator('#send').click()
  await expect(page.locator('.liveTools [role=status]')).toHaveText('2500 eventos · se conservan los últimos 2000')
  await expect(items(page).last()).toContainText('{"n": 2500}')
  await expect(items(page).last()).toBeInViewport()
  // Al subir a leer aparece el atajo para volver.
  await page.locator('.liveRows').evaluate(el => (el.scrollTop = 0))
  await page.getByRole('button', {name: 'Ir al final'}).click()
  await expect(items(page).last()).toBeInViewport()
})

test('conversa por WebSocket con el eco de prueba', async ({page}) => {
  await page.getByRole('button', {name: /Pruebas HTTP/}).click()
  await page.getByRole('button', {name: /Eco por WebSocket/}).click()
  await expect(page.locator('#crumb [data-act=code]')).toHaveCount(0)
  await expect(page.locator('#fields [data-id=Scripts]')).toHaveCount(0)
  await expect(page.locator('#response')).toContainText('Conecta para enviar y recibir mensajes.')
  await shot(page, 'ws-inicio')
  await page.locator('#send').click()
  await expect(page.locator('#response .status')).toHaveText('Conectado')
  await expect(page.locator('#send')).toHaveText('Desconectar')
  await expect(page.locator('#payload')).toBeVisible()
  await page.locator('#sendMessage').click()
  await expect(items(page)).toHaveCount(2)
  await page.locator('#payload').fill('{"mensaje": "segundo"}')
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(items(page)).toHaveCount(4)
  await expect(page.locator('.liveItem.out')).toHaveCount(2)
  await expect(page.locator('.liveItem.in').last()).toContainText('segundo')
  // Las variables dinámicas se resuelven en cada envío.
  await expect(page.locator('.liveItem.in').first()).not.toContainText('randomFirstName')
  await page.locator('#format').selectOption('binary')
  await page
    .locator('#binary input')
    .setInputFiles({name: 'foto.bin', mimeType: 'image/png', buffer: Buffer.from([0, 255, 65])})
  await page.locator('#sendMessage').click()
  await expect(items(page)).toHaveCount(6)
  await items(page).last().locator('.liveRow').click()
  await expect(page.locator('.liveDetail pre')).toContainText('00 ff 41')
  await shot(page, 'ws')
  await page.locator('.liveItem.out').first().locator('.liveRow').click()
  await page.getByRole('button', {name: 'Editar y reenviar'}).click()
  await expect(page.locator('#payload')).toHaveValue(/Hola/)
  await page.locator('#resultTabs [data-id=Cabeceras]').click()
  await expect(page.locator('#result')).toContainText('Sec-WebSocket-Accept')
  await page.locator('#send').click()
  await expect(page.locator('#response .status')).toHaveText('Desconectado')
  await expect(page.locator('#sendMessage')).toBeDisabled()
  await page.locator('#resultTabs [data-id=Cuerpo]').click()
  await expect(notes(page).last()).toContainText('1000 · cierre normal')
  const download = page.waitForEvent('download')
  await page.locator('[data-act=download]').click()
  const rows = JSON.parse(readFileSync(await (await download).path(), 'utf8'))
  expect(rows.filter(row => row.type === 'sent')).toHaveLength(3)
  // Al volver a conectar se conservan los mensajes anteriores.
  await page.locator('#send').click()
  await expect(page.locator('#response .status')).toHaveText('Conectado')
  await expect(items(page)).toHaveCount(6)
  await page.locator('[data-act=clearMessages]').click()
  await expect(items(page)).toHaveCount(0)
})

test.describe('conexión rechazada', () => {
  test.use({expectedError: /status of 400/})
  test('la dirección y el método cambian entre HTTP y WebSocket', async ({page}) => {
    await page.locator('.strip [data-act=new]').click()
    await page.locator('#url').pressSequentially('ws://127.0.0.1:1/x')
    await expect(page.locator('#url')).toHaveValue('ws://127.0.0.1:1/x')
    await expect(page.locator('#method')).toHaveValue('WS')
    await expect(page.locator('#send')).toContainText('Conectar')
    await page.locator('#send').click()
    await expect(page.locator('#response .error')).toContainText('ECONNREFUSED')
    await page.locator('#method').selectOption('POST')
    await expect(page.locator('#url')).toHaveValue('http://127.0.0.1:1/x')
    await expect(page.locator('#send')).toContainText('Enviar')
    await page.locator('#method').selectOption('WS')
    await expect(page.locator('#url')).toHaveValue('ws://127.0.0.1:1/x')
  })
})
