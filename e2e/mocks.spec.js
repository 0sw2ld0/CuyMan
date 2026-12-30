import http from 'node:http'
import {test, expect} from './fixtures.js'

const shot = (page, name) =>
  process.env.CUYMAN_SHOTS && page.screenshot({path: `${process.env.CUYMAN_SHOTS}/${name}.png`})
const modal = page => page.locator('#modal')

let app, base, calls
test.beforeAll(async () => {
  app = http.createServer((req, res) => {
    calls++
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/token') return res.end('{"access_token":"t-1"}')
    res.end(JSON.stringify({ok: true, ruta: req.url}))
  })
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve))
  base = 'http://127.0.0.1:' + app.address().port
})
test.afterAll(() => app.close())
test.beforeEach(() => (calls = 0))
// El mock y los flujos viven en el servidor, que comparten todos los archivos.
test.afterEach(({page}) =>
  page.evaluate(async () => {
    const post = async (path, command) => {
      const headers = {
        'Content-Type': 'application/json',
        'X-CuyMan': globalThis.document.querySelector('meta[name=cuyman]').content
      }
      return (await fetch(path, {method: 'POST', headers, body: JSON.stringify(command)})).json()
    }
    await post('/mock', {action: 'stop'})
    for (const {id} of (await post('/flows', {action: 'list'})).flows) await post('/flows', {action: 'delete', id})
  })
)

async function importApi(page) {
  await page.goto('/')
  await expect(page.locator('#send')).toBeEnabled()
  const get = (name, url, method = 'GET') => ({name, request: {method, url}})
  const doc = {
    info: {name: 'Banco', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'},
    variable: [{key: 'api', value: base}],
    item: [get('Token', '{{api}}/token', 'POST'), get('Cuentas', '{{api}}/cuentas?pagina=1')]
  }
  const buffer = Buffer.from(JSON.stringify(doc))
  await page.locator('#file').setInputFiles({name: 'c.json', mimeType: 'application/json', buffer})
  await modal(page)
    .getByRole('button', {name: /^Importar/})
    .click()
  await expect(modal(page)).toBeHidden()
}

test('una respuesta normal se convierte en mock y la misma solicitud funciona sin el servicio', async ({page}) => {
  await importApi(page)
  for (const name of ['Token', 'Cuentas']) {
    await page.locator('#filter').fill(name)
    await page.locator('#tree').getByText(name, {exact: true}).click()
    await page.locator('#send').click()
    await expect(page.locator('#response .status')).toHaveText('200 OK')
  }
  await page.getByRole('button', {name: 'Crear mock de esta respuesta'}).click()
  await expect(modal(page).locator('#mockCaptured')).toContainText('Se añadió 1 ruta')
  await expect(modal(page).locator('#mockPath')).toHaveValue('/cuentas')
  // El resto de lo enviado en la sesión se añade de una vez.
  await modal(page).getByRole('button', {name: 'De lo ejecutado'}).click()
  await expect(modal(page).locator('#mockRoutes button').filter({hasText: '/token'})).toHaveCount(1)
  await modal(page).locator('#mockStart').click()
  await expect(modal(page).locator('#mockCaptured')).toContainText('Usar en un entorno')
  await shot(page, 'mock-respuesta')
  await modal(page).getByRole('button', {name: 'Usar en un entorno'}).click()
  await expect(page.locator('#toast')).toContainText('Entorno «Mock · Local» elegido')

  calls = 0
  await page.locator('#send').click()
  await expect(page.locator('#response')).toContainText('/cuentas?pagina=1')
  await expect(page.locator('#response .status')).toHaveText('200 OK')
  expect(calls).toBe(0)
})

test('una ejecución del canvas crea los mocks de todos sus servicios', async ({page}) => {
  await importApi(page)
  await page.locator('#showFlows').click()
  await page.locator('#wfRequests').click()
  await modal(page).getByRole('checkbox', {name: 'Banco', exact: true}).check()
  await modal(page).getByLabel('Dónde').selectOption('new')
  await modal(page).getByRole('button', {name: 'Añadir 2 solicitudes'}).click()
  await page.locator('#wfRun').click()
  const row = page.locator('#wfEvents button').filter({hasText: 'Banco'}).filter({hasText: 'Correcto'})
  await row.first().click()
  await modal(page).getByRole('button', {name: 'Crear mocks de esta ejecución'}).click()
  await expect(modal(page).locator('#mockCaptured')).toContainText('Se añadieron 2 rutas')
  // El token del historial está oculto, y así queda en el mock.
  await expect(modal(page).locator('#mockBody')).toHaveValue(/"access_token": "\*\*\*"/)
  await shot(page, 'mock-flujo')
  await modal(page).locator('#mockStart').click()
  await modal(page).getByRole('button', {name: 'Usar en un entorno'}).click()
  await expect(modal(page)).toBeHidden()
  await expect(page.locator('#toast')).toContainText('también en este flujo')
  await expect(page.locator('#wfEnv option:checked')).toHaveText('Mock · Local')

  calls = 0
  await page.locator('#wfRun').click()
  await expect(page.locator('#wfCount')).toHaveText('2 ejecuciones')
  await expect(page.locator('#wfRun')).toHaveText('Ejecutar')
  await expect(row).toHaveCount(2)
  expect(calls).toBe(0)
})
