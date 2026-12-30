import http from 'node:http'
import {readFile} from 'node:fs/promises'
import {test, expect} from './fixtures.js'

const shot = (page, name) =>
  process.env.CUYMAN_SHOTS && page.screenshot({path: `${process.env.CUYMAN_SHOTS}/${name}.png`})
const modal = page => page.locator('#modal')
const preview = page => modal(page).locator('#preview')

let app, base
test.beforeAll(async () => {
  app = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/token') return res.end('{"access_token":"opaco-987654"}')
    res.statusCode = 422
    res.end('{"error":"Falta el campo monto"}')
  })
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve))
  base = 'http://127.0.0.1:' + app.address().port
})
test.afterAll(() => app.close())
test.afterEach(({page}) =>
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
)

test.beforeEach(async ({page}) => {
  await page.goto('/')
  await expect(page.locator('#send')).toBeEnabled()
  const script = lines => [{listen: 'test', script: {exec: lines}}]
  const doc = {
    info: {name: 'Pagos', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'},
    variable: [{key: 'api', value: base}],
    auth: {type: 'bearer', bearer: [{key: 'token', value: '{{acceso}}'}]},
    item: [
      {
        name: 'Token',
        event: script([
          "pm.environment.set('acceso', pm.response.json().access_token)",
          "console.log('recibido', pm.response.json().access_token)"
        ]),
        request: {method: 'POST', auth: {type: 'noauth'}, url: '{{api}}/token'}
      },
      {
        name: 'Pagar',
        event: script(["pm.test('acepta el pago', () => pm.response.to.have.status(200))"]),
        request: {
          method: 'POST',
          url: '{{api}}/pagos',
          body: {mode: 'raw', raw: '{"cuenta":"A1"}', options: {raw: {language: 'json'}}}
        }
      }
    ]
  }
  const buffer = Buffer.from(JSON.stringify(doc))
  await page.locator('#file').setInputFiles({name: 'c.json', mimeType: 'application/json', buffer})
  await modal(page)
    .getByRole('button', {name: /^Importar/})
    .click()
  await expect(modal(page)).toBeHidden()
})

async function download(page, button) {
  const waiting = page.waitForEvent('download')
  await button.click()
  const file = await waiting
  return [file.suggestedFilename(), await readFile(await file.path(), 'utf8')]
}

test('una respuesta se exporta con lo enviado, las pruebas y sin el token', async ({page}) => {
  for (const name of ['Token', 'Pagar']) {
    await page.locator('#filter').fill(name)
    await page.locator('#tree').getByText(name, {exact: true}).click()
    await page.getByRole('button', {name: 'Scripts', exact: false}).first().click()
    const allow = page.getByRole('button', {name: 'Activar en toda la colección'})
    if (await allow.isVisible()) await allow.click()
    await page.locator('#send').click()
    await expect(page.locator('#response .status')).toContainText(name === 'Token' ? '200' : '422')
  }
  await page.getByRole('button', {name: 'Exportar a Markdown para un agente'}).click()
  await expect(preview(page)).toHaveValue(/POST http.*\/pagos\n[^]*Authorization: Bearer \*\*\*[^]*"cuenta": "A1"/)
  await expect(preview(page)).toHaveValue(/HTTP 422[^]*Falta el campo monto[^]*✕ Falló · acepta el pago/)
  await expect(preview(page)).not.toHaveValue(/opaco/)
  await shot(page, 'md-respuesta')
  const [name, text] = await download(page, modal(page).getByRole('button', {name: 'Descargar .md'}))
  expect(name).toBe('Pagar.md')
  expect(text).toContain('- **Resultado:** Error')
})

test.describe('sin respuesta', () => {
  test.use({expectedError: /status of 400/})
  test('una solicitud sin respuesta o que no llegó a enviarse también se exporta', async ({page}) => {
    await page.getByRole('button', {name: 'Nueva solicitud', exact: true}).first().click()
    await page.locator('#url').fill('http://127.0.0.1:1/nada')
    await page.locator('#send').click()
    const button = page.getByRole('button', {name: 'Exportar a Markdown para un agente'})
    await button.click()
    await expect(preview(page)).toHaveValue(/## Problemas detectados\n\n- \S[^]*- Error: \S[^]*127\.0\.0\.1:1\/nada/)
    await modal(page).getByRole('button', {name: 'Cancelar'}).click()

    await page.locator('#url').fill('{{sinValor}}/nada')
    await page.locator('#send').click()
    await expect(page.locator('#response .empty.error')).toContainText('sinValor')
    await button.click()
    await expect(preview(page)).toHaveValue(/GET {{sinValor}}\/nada[^]*No se llegó a enviar/)
  })
})

test('la última ejecución de un flujo y un paso suelto se exportan', async ({page}) => {
  await page.locator('#showFlows').click()
  await page.locator('#wfRequests').click()
  await modal(page).getByRole('checkbox', {name: 'Pagos', exact: true}).check()
  await modal(page).getByLabel('Dónde').selectOption('new')
  await modal(page).getByRole('button', {name: 'Añadir 2 solicitudes'}).click()
  await expect(page.locator('#wfName')).toHaveValue('Pagos')
  await expect(page.locator('#wfReport')).toBeDisabled()
  await page.locator('#wfScripts').check()
  const all = page.getByRole('button', {name: 'Activar en todos los pasos'})
  if (await all.isVisible()) await all.click()
  await page.locator('#wfRun').click()
  const events = page.locator('#wfEvents button')
  await expect(events.filter({hasText: 'Pagos'}).filter({hasText: 'Error'})).toHaveCount(1)
  await shot(page, 'md-historial')
  await page.locator('#wfReport').click()
  await expect(preview(page)).toHaveValue(
    /# Pagos\n[^]*\| 1 \| Token \| 200 \| Correcto \|[^]*\| 2 \| Pagar \| 422 \| Error \|/
  )
  await expect(preview(page)).toHaveValue(/\*\*2\. Pagar\*\* · [^]*"cuenta": "A1"[^]*Falta el campo monto/)
  // Un script escribió el token en la consola.
  await expect(preview(page)).toHaveValue(/recibido \*\*\*/)
  await expect(preview(page)).not.toHaveValue(/opaco/)
  await shot(page, 'md-flujo')
  const [name, text] = await download(page, modal(page).getByRole('button', {name: 'Descargar .md'}))
  expect(name).toBe('Pagos.md')
  if (process.env.CUYMAN_SHOTS)
    await (await import('node:fs/promises')).writeFile(process.env.CUYMAN_SHOTS + '/Pagos.md', text)

  await events.filter({hasText: 'Pagar'}).filter({hasText: '422'}).first().click()
  await modal(page).getByRole('button', {name: 'Exportar este paso a Markdown'}).click()
  await expect(preview(page)).toHaveValue(/# Pagos · Pagar\n/)
  await expect(preview(page)).not.toHaveValue(/## Resumen/)
})

test('la ejecución de una colección se descarga en Markdown', async ({page}) => {
  await page.locator('.group').filter({hasText: 'Pagos'}).getByRole('button', {name: 'Opciones de colección'}).click()
  await modal(page).getByRole('button', {name: 'Ejecutar', exact: true}).click()
  await modal(page).getByLabel('Ejecutar scripts y pruebas').check()
  await modal(page).locator('#runStart').click()
  await expect(modal(page).locator('#runState')).toHaveText('Terminó con fallos')
  const [name, text] = await download(page, modal(page).getByRole('button', {name: 'Descargar Markdown'}))
  expect(name).toBe('Pagos.run.md')
  expect(text).toMatch(/\| 1 \| Token \| 200 \| Correcto \|/)
  expect(text).toMatch(/Authorization: Bearer \*\*\*[^]*"cuenta": "A1"[^]*Falta el campo monto/)
  expect(text).not.toContain('opaco')
})
