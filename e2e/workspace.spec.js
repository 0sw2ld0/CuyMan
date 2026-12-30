import http from 'node:http'
import {readFile} from 'node:fs/promises'
import {test, expect} from './fixtures.js'

const shot = (page, name) =>
  process.env.CUYMAN_SHOTS && page.screenshot({path: `${process.env.CUYMAN_SHOTS}/${name}.png`})
const modal = page => page.locator('#modal')

let app, base
test.beforeAll(async () => {
  app = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/token') return res.end('{"access_token":"t-1"}')
    if (req.headers.authorization !== 'Bearer t-1') res.statusCode = 401
    res.end(JSON.stringify({ok: res.statusCode === 200}))
  })
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve))
  base = 'http://127.0.0.1:' + app.address().port
})
test.afterAll(() => app.close())
const deleteFlows = page =>
  page.evaluate(async () => {
    const call = async command => {
      const headers = {
        'Content-Type': 'application/json',
        'X-CuyMan': globalThis.document.querySelector('meta[name=cuyman]').content
      }
      return (await fetch('/flows', {method: 'POST', headers, body: JSON.stringify(command)})).json()
    }
    for (const {id} of (await call({action: 'list'})).flows) await call({action: 'delete', id})
  })
test.afterEach(({page}) => deleteFlows(page))

test('una persona comparte su espacio de trabajo y otra lo importa y ejecuta el flujo', async ({page}) => {
  await page.goto('/')
  await expect(page.locator('#send')).toBeEnabled()
  const doc = {
    info: {name: 'Tienda', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'},
    variable: [
      {key: 'api', value: base},
      {key: 'clientSecret', value: 'privado-1'}
    ],
    auth: {type: 'bearer', bearer: [{key: 'token', value: '{{acceso}}'}]},
    item: [
      {
        name: 'Token',
        event: [{listen: 'test', script: {exec: ["pm.environment.set('acceso', pm.response.json().access_token)"]}}],
        request: {method: 'POST', auth: {type: 'noauth'}, url: '{{api}}/token'}
      },
      {name: 'Pedidos', request: {method: 'GET', url: '{{api}}/pedidos'}}
    ]
  }
  const load = data => ({name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(data)})
  await page.locator('#file').setInputFiles(load(JSON.stringify(doc)))
  await modal(page).getByRole('button', {name: 'Importar', exact: true}).click()
  await page.locator('#showFlows').click()
  await page.locator('#wfRequests').click()
  await modal(page).getByRole('checkbox', {name: 'Tienda', exact: true}).check()
  await modal(page).getByLabel('Dónde').selectOption('new')
  await modal(page).getByRole('button', {name: 'Añadir 2 solicitudes'}).click()
  // El diálogo se cierra antes de abrir el flujo nuevo.
  await expect(page.locator('#wfName')).toHaveValue('Tienda')
  await page.locator('#wfName').fill('Compra')
  await page.locator('#wfSave').click()
  await expect(page.locator('#wfDirty')).toBeHidden()

  await page.locator('#showHttp').click()
  await page.getByRole('button', {name: 'Exportar', exact: true}).click()
  await modal(page).getByRole('button', {name: 'Compartir todo el espacio de trabajo'}).click()
  await expect(modal(page).locator('#wsHidden')).toContainText('Tienda · clientSecret')
  for (const name of ['Tienda', 'Local', 'Compra'])
    await expect(modal(page).locator('#wsList label').filter({hasText: name})).toHaveCount(1)
  await modal(page).getByLabel('Nombre').fill('Equipo web')
  await shot(page, 'espacio-compartir')
  const downloading = page.waitForEvent('download')
  await modal(page).getByRole('button', {name: 'Descargar archivo'}).click()
  const file = await downloading
  expect(file.suggestedFilename()).toBe('Equipo web.cuyman.json')
  const text = await readFile(await file.path(), 'utf8')
  expect(text).not.toContain('privado-1')

  // La otra persona empieza de cero: sin colecciones, entornos ni flujos.
  await deleteFlows(page)
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(page.locator('#send')).toBeEnabled()
  await expect(page.locator('#tree').getByText('Tienda', {exact: true})).toHaveCount(0)
  await page.locator('#file').setInputFiles(load(text))
  await expect(modal(page)).toContainText(/\d solicitudes tienen scripts\. Llegan desactivados/)
  await shot(page, 'espacio-importar')
  await modal(page).getByRole('button', {name: 'Importar', exact: true}).click()
  await expect(page.locator('#toast')).toContainText('Espacio de trabajo importado')
  await expect(page.locator('#tree').getByText('Tienda', {exact: true})).toBeVisible()

  await page.locator('#showFlows').click()
  await page.locator('#wfPick').selectOption({label: 'Compra'})
  await expect(page.locator('#wfEnv option:checked')).toHaveText('Local (2)')
  await page.locator('#wfScripts').check()
  await page.locator('#wfRun').click()
  const done = page.locator('#wfEvents button').filter({hasText: 'Compra'}).filter({hasText: 'Correcto'})
  await expect(done).toHaveCount(1)
})
