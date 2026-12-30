import http from 'node:http'
import {test, expect} from './fixtures.js'

const shot = (page, name) =>
  process.env.CUYMAN_SHOTS && page.screenshot({path: `${process.env.CUYMAN_SHOTS}/${name}.png`})
const modal = page => page.locator('#modal')
const nodes = page => page.locator('#wfCanvas .wfNode')
const step = (page, name) => page.locator('#wfEvents button').filter({hasText: name})

let app, base, seen
test.beforeAll(async () => {
  app = http.createServer((req, res) => {
    const path = req.url.split('?')[0]
    let body = ''
    req.on('data', data => (body += data))
    req.on('end', () => {
      seen.push({path, body, headers: req.headers})
      res.setHeader('Content-Type', 'application/json')
      if (path === '/token') return res.end('{"access_token":"t-1","cliente":{"id":"C-7"}}')
      if (req.headers.authorization !== 'Bearer t-1') res.statusCode = 401
      res.end(JSON.stringify({ok: res.statusCode === 200}))
    })
  })
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve))
  base = 'http://127.0.0.1:' + app.address().port
})
test.afterAll(() => app.close())
test.beforeEach(() => (seen = []))
// El servidor es común a todos los archivos: sin esto, las demás pruebas abrirían estos flujos.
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

const events = (pre, after) => [
  ...(pre ? [{listen: 'prerequest', script: {exec: [pre]}}] : []),
  ...(after ? [{listen: 'test', script: {exec: [after]}}] : [])
]
const collection = name => ({
  info: {name, schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'},
  variable: [{key: 'servicio', value: base}],
  auth: {type: 'bearer', bearer: [{key: 'token', value: '{{acceso}}'}]},
  event: events('utils = {reto: v => CryptoJS.SHA256(v).toString()}'),
  item: [
    {
      name: 'Pedir token',
      event: events(
        "pm.environment.set('reto', utils.reto('hola'))",
        "pm.test('hay token', () => pm.response.to.have.status(200))\npm.environment.set('acceso', pm.response.json().access_token)"
      ),
      request: {
        method: 'POST',
        auth: {type: 'noauth'},
        url: '{{servicio}}/token',
        body: {mode: 'urlencoded', urlencoded: [{key: 'reto', value: '{{reto}}'}]}
      }
    },
    {
      name: 'Ventas',
      item: [
        {
          name: 'Crear pedido',
          request: {
            method: 'POST',
            url: '{{servicio}}/pedidos',
            header: [{key: 'Content-Type', value: 'application/json'}],
            body: {mode: 'raw', raw: '{"cliente": "{{id}}"}', options: {raw: {language: 'json'}}}
          }
        }
      ]
    }
  ]
})
async function importCollection(page, name) {
  await page.goto('/')
  await expect(page.locator('#send')).toBeEnabled()
  const buffer = Buffer.from(JSON.stringify(collection(name)))
  await page.locator('#file').setInputFiles({name: 'c.json', mimeType: 'application/json', buffer})
  await modal(page)
    .getByRole('button', {name: /^Importar/})
    .click()
  await expect(modal(page)).toBeHidden()
}
const group = (page, name) => page.locator('#tree').getByText(name, {exact: true})

test('una colección de Postman se convierte en un flujo que ejecuta sus scripts', async ({page}) => {
  await importCollection(page, 'Tienda')
  await expect(group(page, 'Tienda')).toBeVisible()
  await page
    .locator('#tree .folder')
    .filter({hasText: 'Tienda'})
    .getByRole('button', {name: /Opciones/})
    .click()
  await modal(page).getByRole('button', {name: 'Crear flujo'}).click()
  await expect(modal(page).locator('[data-req]:checked')).toHaveCount(2)
  await expect(modal(page).getByLabel('Dónde')).toHaveValue('new')
  // Es importada: sus scripts empiezan apagados y se avisa.
  await expect(modal(page).locator('#reqWarning')).toBeVisible()
  await expect(modal(page).getByLabel('Ejecutar sus scripts y pruebas')).not.toBeChecked()
  await modal(page).getByLabel('Ejecutar sus scripts y pruebas').check()
  await shot(page, 'flujo-elegir')
  await modal(page).getByRole('button', {name: 'Añadir 2 solicitudes'}).click()

  await expect(page.locator('#wfName')).toHaveValue('Tienda')
  await expect(nodes(page)).toHaveCount(2)
  await expect(nodes(page).first()).toContainText('Tienda · urlencoded · 3 scripts')
  await expect(page.locator('.wfLinked')).toContainText('{{servicio}}/token')
  await shot(page, 'flujo-solicitudes')

  // Probar un paso ejecuta sus scripts, y los siguientes ven lo que guardaron.
  await page.locator('#wfTest').click()
  await expect(modal(page).locator('#jsonPicker')).toBeVisible()
  await modal(page).getByRole('checkbox', {name: 'cliente.id'}).check()
  await expect(modal(page).getByLabel('Asignar cliente.id')).toHaveValue(/v\d/)
  await modal(page).getByRole('button', {name: 'Vincular campo'}).click()
  await expect(page.locator('.wfEditTitle')).toContainText('Solicitud de colección')
  await expect(page.locator('#wfVars')).toContainText('Vinculada')
  await expect(page.locator('#wfVars')).toContainText('Script de Pedir token')
  await shot(page, 'flujo-variables')

  await page.locator('#wfRun').click()
  await expect(step(page, 'Crear pedido').filter({hasText: 'Correcto'})).toHaveCount(1)
  expect(seen.at(-1)).toMatchObject({path: '/pedidos', body: '{"cliente": "C-7"}'})
  expect(seen.at(-1).headers.authorization).toBe('Bearer t-1')
  expect(seen.at(-2).body).toMatch(/^reto=[0-9a-f]{64}$/)

  await step(page, 'Pedir token').filter({hasText: 'Correcto'}).click()
  await expect(modal(page).locator('#preview')).not.toHaveValue(/t-1/)
  // La respuesta se ve sin abrir el registro, con el token oculto.
  const answer = modal(page).locator('.wfExchange').first().locator('.wfBody').first()
  await expect(answer).toBeVisible()
  await expect(answer).toContainText('"id": "C-7"')
  await expect(answer).not.toContainText('t-1')
  await expect(modal(page).locator('.wfCall')).toContainText('/token')
  await expect(modal(page).locator('.wfDoctor')).toContainText('No se detectó ningún problema')
  const reply = modal(page).locator('.wfExchange').first()
  await reply.getByRole('tab', {name: /Pruebas/}).click()
  await expect(answer).toBeHidden()
  await expect(reply.getByRole('tabpanel')).toContainText('hay token')
  await expect(reply.getByRole('tab', {name: /Pruebas/})).toContainText('1/1')
  await reply.getByRole('tab', {name: 'Cuerpo'}).click()
  await shot(page, 'flujo-respuesta')
  await modal(page).getByRole('button', {name: 'Cerrar', exact: true}).click()

  // La fila del flujo reúne las respuestas de todos los pasos.
  await step(page, 'Tienda').first().click()
  await expect(modal(page).locator('.wfStepAnswer')).toHaveCount(2)
  await modal(page).locator('.wfStepAnswer').filter({hasText: 'Crear pedido'}).locator('summary').first().click()
  await expect(modal(page).locator('.wfStepAnswer[open] .wfBody').first()).toContainText('"ok": true')
  await shot(page, 'flujo-respuestas')
  await modal(page).getByRole('button', {name: 'Cerrar', exact: true}).click()

  // Cambiar la solicitud en la colección cambia el flujo al volver a ejecutarlo.
  await nodes(page).last().locator('.wfHandle').click()
  await page.locator('#wfOpenRequest').click()
  await page.locator('#url').fill('{{servicio}}/pedidos/v2')
  await page.locator('#editor [data-act=save]').click()
  if (await modal(page).isVisible()) await modal(page).getByRole('button', {name: 'Guardar', exact: true}).click()
  await page.locator('#showFlows').click()
  await page.locator('#wfRun').click()
  await expect.poll(() => seen.at(-1).path).toBe('/pedidos/v2')
  await expect(page.locator('#wfCount')).toHaveText('2 ejecuciones')
})

test('al cambiar el script de una solicitud el flujo avisa y trae los cambios con un botón', async ({page}) => {
  await importCollection(page, 'Tienda')
  await page
    .locator('#tree .folder')
    .filter({hasText: 'Tienda'})
    .getByRole('button', {name: /Opciones/})
    .click()
  await modal(page).getByRole('button', {name: 'Crear flujo'}).click()
  await modal(page).getByLabel('Ejecutar sus scripts y pruebas').check()
  await modal(page).getByRole('button', {name: 'Añadir 2 solicitudes'}).click()
  await expect(nodes(page)).toHaveCount(2)
  const sync = page.locator('#wfSync')
  await expect(sync).toBeHidden()
  await page.locator('#wfSave').click()
  await expect(page.locator('#wfDirty')).toBeHidden()

  await nodes(page).last().locator('.wfHandle').click()
  await page.locator('#wfOpenRequest').click()
  await page
    .locator('#fields')
    .getByRole('button', {name: /Scripts/})
    .click()
  await page.locator('#phase').selectOption('test')
  await page.locator('#script').fill("pm.test('script nuevo', () => pm.response.to.have.status(200))")
  // Sin guardar, el flujo lo dice pero no hay nada que traer.
  await page.locator('#showFlows').click()
  await expect(nodes(page).last()).toContainText('Con cambios sin guardar en Solicitudes')
  await expect(page.locator('.wfLinked')).toContainText('Guárdala allí')
  await expect(sync).toBeHidden()

  await page.locator('#showHttp').click()
  await page.locator('#editor [data-act=save]').click()
  await modal(page).getByRole('button', {name: 'Guardar', exact: true}).click()
  await page.locator('#showFlows').click()
  await expect(nodes(page).last()).toContainText('Cambió en la colección')
  await expect(nodes(page).first()).not.toContainText('Cambió')
  await expect(sync).toHaveText('Traer cambios (1)')
  await expect(page.locator('#wfSyncStep')).toBeVisible()
  await shot(page, 'flujo-cambios')
  await sync.click()
  await expect(page.locator('#toast')).toContainText('Actualizado: Crear pedido.')
  await expect(sync).toBeHidden()
  await expect(nodes(page).last()).not.toContainText('Cambió')
  await expect(page.locator('.wfLinked + label + details, #wfEdit details').first()).toContainText('script nuevo')
  await expect(page.locator('#wfDirty')).toBeVisible()
})

test('confiar en una colección activa sus scripts en las solicitudes y en los flujos nuevos', async ({page}) => {
  await importCollection(page, 'Confianza')
  const openStep = async name => {
    await page.locator('#filter').fill(name)
    await group(page, name).last().click()
    await page.locator('#fields [data-id=Scripts]').click()
  }
  await openStep('Pedir token')
  await expect(page.locator('#allow')).not.toBeChecked()
  await page.getByRole('button', {name: 'Activar en toda la colección'}).click()
  await expect(page.locator('#allow')).toBeChecked()
  await shot(page, 'scripts-coleccion')
  // Se recuerda al recargar y vale para las demás solicitudes de la colección.
  await page.reload()
  await expect(page.locator('#send')).toBeEnabled()
  await openStep('Pedir token')
  await expect(page.locator('#allow')).toBeChecked()

  const addSteps = async () => {
    await page.locator('#showFlows').click()
    await page.locator('#wfRequests').click()
    await modal(page).getByRole('checkbox', {name: 'Confianza', exact: true}).check()
    await modal(page).getByLabel('Dónde').selectOption('new')
  }
  await addSteps()
  await expect(modal(page).locator('#reqWarning')).toBeHidden()
  await expect(modal(page).getByLabel('Ejecutar sus scripts y pruebas')).toBeChecked()
  await modal(page).getByLabel('Ejecutar sus scripts y pruebas').uncheck()
  await modal(page).getByRole('button', {name: 'Añadir 2 solicitudes'}).click()

  // En un flujo que ya existe se activan todos desde un solo paso.
  await page.locator('#wfScripts').check()
  await expect(page.locator('#wfEdit')).toContainText('1 paso más tiene sus scripts desactivados')
  await page.getByRole('button', {name: 'Activar en todos los pasos'}).click()
  await expect(page.locator('#wfScriptsAll')).toHaveCount(0)
  await nodes(page).last().locator('.wfHandle').click()
  await expect(page.locator('#wfScripts')).toBeChecked()

  await page.locator('#showHttp').click()
  await page.getByRole('button', {name: 'Volver a pedir revisión'}).click()
  await expect(page.locator('#allow')).not.toBeChecked()
})

test('el doctor avisa antes de ejecutar y explica la llamada que falló', async ({page}) => {
  await importCollection(page, 'Clínica')
  await page.locator('#showFlows').click()
  await page.locator('#wfRequests').click()
  await modal(page).getByLabel('Buscar solicitudes').fill('Crear pedido')
  await modal(page).getByText('Crear pedido').click()
  await modal(page).getByLabel('Dónde').selectOption('new')
  await modal(page).getByRole('button', {name: 'Añadir 1 solicitud'}).click()
  await expect(nodes(page)).toHaveCount(1)

  await page.locator('#wfDoctor').click()
  const doctor = modal(page).locator('.wfDoctor')
  await expect(doctor).toContainText('Falta la variable «acceso» en el entorno «Local»')
  await expect(doctor).toContainText('La guarda el script de «Pedir token» (Clínica)')
  await expect(doctor).toContainText('Falta la variable «id»')
  await shot(page, 'doctor-antes')
  await modal(page).getByRole('button', {name: 'Cerrar', exact: true}).first().click()

  await page.locator('#wfRun').click()
  await step(page, 'Crear pedido').filter({hasText: 'Error'}).click()
  await expect(modal(page).locator('.wfCallState')).toContainText('No se llegó a enviar')
  await expect(doctor).toContainText('Falta la variable «acceso»')
  await shot(page, 'doctor-despues')
  // Lleva a la solicitud para corregirla.
  await modal(page).getByRole('button', {name: 'Abrir solicitud'}).click()
  await expect(modal(page)).toBeHidden()
  await expect(page.locator('#url')).toHaveValue('{{servicio}}/pedidos')
})

test('borra una ejecución o todo el historial del flujo', async ({page}) => {
  await page.goto('/')
  await page.locator('#showFlows').click()
  await page.getByRole('button', {name: 'Nuevo', exact: true}).click()
  await page.locator('#wfName').fill('Para borrar')
  await page.locator('#wfRequests').click()
  await modal(page).getByLabel('Buscar solicitudes').fill('listar')
  await modal(page).getByText('Listar usuarios').click()
  await modal(page).getByRole('button', {name: 'Añadir 1 solicitud'}).click()
  await expect(nodes(page)).toHaveCount(2)
  await nodes(page).first().locator('.wfHandle').click()
  await page.locator('#wfRemove').click()
  await expect(nodes(page)).toHaveCount(1)
  for (const n of ['1 ejecución', '2 ejecuciones']) {
    await page.locator('#wfRun').click()
    await expect(page.locator('#wfCount')).toHaveText(n)
    await expect(page.locator('#wfRun')).toHaveText('Ejecutar')
  }
  await step(page, 'Listar usuarios').first().click()
  await modal(page).getByRole('button', {name: 'Borrar esta ejecución'}).click()
  await expect(page.locator('#wfCount')).toHaveText('1 ejecución')
  await expect(page.locator('#toast')).not.toContainText('Tienda')
  await page.locator('#wfClear').click()
  await expect(modal(page)).toContainText('No se puede deshacer')
  await shot(page, 'flujo-borrar')
  await modal(page).getByRole('button', {name: 'Borrar', exact: true}).click()
  await expect(page.locator('#wfCount')).toHaveText('0 ejecuciones')
  await page.reload()
  await page.locator('#showFlows').click()
  await page.locator('#wfPick').selectOption({label: 'Para borrar'})
  await expect(page.locator('#wfCount')).toHaveText('0 ejecuciones')
})

test('el selector de un paso trae la solicitud completa y explica cuándo no puede', async ({page}) => {
  await importCollection(page, 'Selector')
  await page.locator('#showFlows').click()
  await page.getByRole('button', {name: 'Nuevo', exact: true}).click()
  await page.locator('#wfHttp').click()
  const picker = page.getByLabel('Usar una solicitud de')
  await picker.selectOption({label: 'Selector / Pedir token'})
  const linked = page.locator('.wfLinked')
  await expect(linked).toContainText('{{servicio}}/token')
  await expect(nodes(page).last()).toContainText('Pedir token')
  // Llega con sus scripts apagados porque la colección es importada, y lo dice el propio panel.
  await expect(page.getByLabel('Ejecutar sus scripts y pruebas')).not.toBeChecked()
  await expect(page.locator('#wfEdit')).toContainText('Revisa los scripts antes de activarlos')
  await page.getByLabel('Ejecutar sus scripts y pruebas').check()
  await page.locator('#wfTest').click()
  await expect(modal(page).locator('#jsonPicker')).toBeVisible()
  await modal(page).getByRole('button', {name: 'Cerrar'}).first().click()

  // Una solicitud con scripts no se puede separar para editarla en el flujo.
  await page.locator('#wfUnlink').click()
  await expect(page.locator('#toast')).toContainText('Para copiar al canvas')
  await page.locator('#wfHttp').click()
  const picked = page.getByLabel('Usar una solicitud de')
  await picked.selectOption(await picked.locator('option', {hasText: 'Eco por WebSocket'}).getAttribute('value'))
  await expect(page.locator('#wfCopyError')).toContainText('solo solicitudes HTTP')
  await page.waitForTimeout(4200)
  await expect(page.locator('#wfCopyError')).toBeVisible()
})
