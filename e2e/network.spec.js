import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {gzipSync} from 'node:zlib'
import {test, expect} from './fixtures.js'

const servers = []
let web, secure

function reply(req, res) {
  if (req.url === '/entrar')
    return res.writeHead(302, {'Set-Cookie': 'sesion=abc; Path=/; HttpOnly', Location: '/yo'}).end()
  if (req.url === '/yo') return res.end('cookie: ' + (req.headers.cookie ?? 'ninguna'))
  res.setHeader('Content-Encoding', 'gzip')
  res.end(req.url === '/falso' ? 'sin comprimir' : gzipSync(JSON.stringify({texto: 'alfalfa '.repeat(400)})))
}
async function listen(server) {
  servers.push(server.listen(0, '127.0.0.1'))
  await once(server, 'listening')
  return server.address().port
}
test.beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cuyman-red-'))
  const args = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=localhost']
  execFileSync('openssl', [...args, '-keyout', 'k.pem', '-out', 'c.pem'], {cwd: dir, stdio: 'pipe'})
  const [key, cert] = ['k.pem', 'c.pem'].map(name => readFileSync(join(dir, name)))
  rmSync(dir, {recursive: true, force: true})
  web = 'http://127.0.0.1:' + (await listen(http.createServer(reply)))
  secure = 'localhost:' + (await listen(https.createServer({key, cert}, reply)))
})
test.afterAll(() => {
  for (const server of servers) {
    server.close()
    server.closeAllConnections()
  }
})
test.beforeEach(async ({page}) => {
  await page.goto('/')
  await expect(page.locator('#response .status')).toHaveText('200 OK')
})

async function send(page, url) {
  await page.locator('#url').fill(url)
  await page.locator('#send').click()
}

test('sigue la redirección, guarda la cookie y permite cambiarlo por solicitud', async ({page}) => {
  await send(page, web + '/entrar')
  await expect(page.locator('#result')).toContainText('cookie: sesion=abc')
  await expect(page.locator('.responseTitle')).toContainText('1 redirección')
  await page.locator('#resultTabs [data-id=Cabeceras]').click()
  await expect(page.locator('.hop').first()).toContainText('302 · GET')
  await expect(page.locator('.hop').nth(1)).toContainText(web + '/yo')

  await page.locator('#fields').getByRole('button', {name: 'Ajustes'}).click()
  await page.getByLabel('Redirecciones').selectOption('No seguir')
  await expect(page.locator('#fields [data-id=Ajustes] small')).toHaveText('1')
  await page.locator('#send').click()
  await expect(page.locator('.status')).toHaveText('302 Found')
  await page.getByLabel('Cookies').selectOption('No usar')
  await send(page, web + '/yo')
  await expect(page.locator('#result')).toContainText('cookie: ninguna')

  await page.locator('footer').getByRole('button', {name: 'Cookies'}).click()
  await expect(page.locator('#cookieList')).toContainText('sesion')
  await page.getByRole('button', {name: 'Eliminar sesion'}).click()
  await expect(page.locator('#cookieList')).toContainText('Aún no hay cookies')
})

test('Preferencias desactiva las redirecciones de todas las solicitudes', async ({page}) => {
  await page.getByRole('button', {name: 'Preferencias'}).click()
  await page.getByLabel('Seguir redirecciones').uncheck()
  await page.locator('#modal').getByRole('button', {name: 'Guardar'}).click()
  await send(page, web + '/entrar')
  await expect(page.locator('.status')).toHaveText('302 Found')
})

test('muestra el contenido comprimido y avisa si no se pudo abrir', async ({page}) => {
  await send(page, web + '/gzip')
  await expect(page.locator('#result')).toContainText('alfalfa alfalfa')
  await page.locator('#resultTabs [data-id=Cabeceras]').click()
  await expect(page.locator('.hop')).toContainText('con gzip')
  await send(page, web + '/falso')
  await expect(page.locator('#response')).toContainText('El servidor indicó gzip')
  await expect(page.locator('#result')).toContainText('sin comprimir')
})

test.describe('certificados', () => {
  test.use({expectedError: /status of 400/})
  test('permite un certificado autofirmado y lo retira desde Red', async ({page}) => {
    await send(page, `https://${secure}/yo`)
    await expect(page.locator('.empty.error')).toContainText('es autofirmado')
    await page.getByRole('button', {name: 'Permitir este certificado'}).click()
    await expect(page.locator('#modal')).toContainText(secure)
    await page.locator('#modal').getByRole('button', {name: 'Confirmar'}).click()
    await expect(page.locator('#toast')).toContainText('Certificado permitido')
    await page.locator('#send').click()
    await expect(page.locator('.status')).toHaveText('200 OK')

    const network = page.locator('footer').getByRole('button', {name: 'Red'})
    await network.click()
    await expect(page.getByLabel('Servidores sin verificar')).toHaveValue(secure)
    await page.getByLabel('Servidores sin verificar').fill('')
    await page.locator('#proxyMode').selectOption('Manual')
    await page.locator('#networkSave').click()
    await expect(page.locator('.dialogError')).toContainText('Escribe el proxy como')
    await page.locator('#proxyMode').selectOption('Sin proxy')
    await page.locator('#networkSave').click()
    await expect(page.locator('#modal')).not.toBeVisible()
    await page.locator('#send').click()
    await expect(page.locator('.empty.error')).toContainText('es autofirmado')
  })
})
