import {once} from 'node:events'
import http from 'node:http'
import {readFile} from 'node:fs/promises'
import {test, expect} from './fixtures.js'

const event = (listen, code) => ({listen, script: {exec: [code]}})
const field = (type, rows) => ({type, [type]: Object.entries(rows).map(([key, value]) => ({key, value}))})
let provider, base
// Un proveedor de OAuth 2.0 que da permiso sin preguntar y una API que repite lo que recibe.
test.beforeAll(async () => {
  provider = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    if (url.pathname === '/entrar') {
      const back = new URL(url.searchParams.get('redirect_uri'))
      if (url.searchParams.get('scope') === 'nada') back.searchParams.set('error', 'access_denied')
      else back.searchParams.set('code', 'abc')
      back.searchParams.set('state', url.searchParams.get('state'))
      return res.writeHead(302, {location: back.href}).end()
    }
    res.setHeader('content-type', 'application/json')
    if (url.pathname === '/token') return res.end('{"access_token":"del-proveedor","expires_in":3600}')
    if (url.pathname === '/mal') res.statusCode = 500
    res.end(JSON.stringify({ruta: req.url, auth: req.headers.authorization, clave: req.headers['x-clave']}))
  })
  provider.listen(0, '127.0.0.1')
  await once(provider, 'listening')
  base = 'http://127.0.0.1:' + provider.address().port
})
test.afterAll(() => provider.close())

async function load(page) {
  const doc = {
    info: {name: 'Tienda'},
    variable: [
      {key: 'api', value: base},
      {key: 'token', value: 'general'}
    ],
    auth: field('bearer', {token: '{{token}}'}),
    item: [
      {name: 'Inicio', request: {method: 'GET', url: '{{api}}/inicio'}},
      {
        name: 'Pedidos',
        auth: field('apikey', {key: 'X-Clave', value: '{{token}}'}),
        item: [
          {
            name: 'Ver pedido',
            event: [
              event('test', `pm.test('Es el A1', () => pm.expect(pm.iterationData.get('pedido')).to.equal('A1'))`)
            ],
            request: {method: 'GET', url: '{{api}}/pedido/{{pedido}}'},
            response: [{name: 'Guardado', code: 201, status: 'Created', header: [], body: '{"ejemplo":true}'}]
          }
        ]
      },
      {name: 'Vacía', item: []}
    ]
  }
  await page.locator('#file').setInputFiles({
    name: 'tienda.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc))
  })
  await page.locator('#modal').getByRole('button', {name: 'Importar'}).click()
  await expect(page.locator('#toast')).toHaveText('Colección importada')
}
const group = page => page.locator('.group').filter({has: page.getByText('Tienda', {exact: true})})
const names = page => group(page).locator('.items [data-act=open], .items [data-act=fold]').allInnerTexts()
const list = async page => (await names(page)).map(text => text.replace(/^\s*(GET|POST)\s*/, '').trim())
const openItem = (page, name) => page.locator('#tree').getByTitle(name, {exact: true}).click()

test.beforeEach(async ({page}) => {
  await page.goto('/')
  await expect(page.locator('#response .status')).toHaveText('200 OK')
  await load(page)
})

test('hereda la autorización de la carpeta o la colección y la aplica a las que no tenían', async ({page}) => {
  await page.locator('#fields [data-id=Autorización]').click()
  await expect(page.locator('#inputs')).toContainText('Usa la de «Tienda» · Bearer Token')
  await page.locator('#send').click()
  await expect(page.locator('#result')).toContainText('"auth": "Bearer general"')
  await openItem(page, 'Ver pedido')
  await page.locator('#fields [data-id=Autorización]').click()
  await expect(page.locator('#inputs')).toContainText('Usa la de «Pedidos» · API Key')

  // Una solicitud marcada «Sin autorización» pasa a heredar si se pide al guardar la colección.
  await openItem(page, 'Inicio')
  await page.locator('#auth').selectOption('none')
  await page.locator('[data-act=save]').click()
  await page.locator('#modal').getByRole('button', {name: 'Guardar'}).click()
  await page.locator('#send').click()
  await expect(page.locator('#result')).toContainText('/inicio')
  await expect(page.locator('#result')).not.toContainText('Bearer')
  await group(page).getByRole('button', {name: 'Opciones de colección'}).click()
  await page.getByLabel('Usarla también en 1 solicitud').check()
  await page.locator('#modal').getByRole('button', {name: 'Guardar'}).click()
  await page.locator('#send').click()
  await expect(page.locator('#result')).toContainText('Bearer general')
})

test('firma con OAuth 1.0, Hawk y NTLM y muestra solo los campos que hacen falta', async ({page}) => {
  await page.locator('#fields [data-id=Autorización]').click()
  const type = page.locator('#auth')
  const result = page.locator('#result')
  await type.selectOption('OAuth 1.0')
  await page.getByLabel('Consumer key').fill('cuy')
  await page.getByLabel('Consumer secret o clave PEM').fill('secreto-escrito')
  await expect(page.getByLabel('Token secret, opcional')).toBeVisible()
  await page.locator('#send').click()
  await expect(result).toContainText('oauth_signature_method=')
  await expect(result).toContainText('HMAC-SHA1')
  await page.getByLabel('Método de firma').selectOption('RSA-SHA256')
  await expect(page.getByLabel('Token secret, opcional')).toHaveCount(0)

  await type.selectOption('Hawk')
  await page.getByLabel('Identificador').fill('cuy')
  await page.getByLabel('Clave', {exact: true}).fill('secreto-escrito')
  await page.getByText('Más opciones').click()
  await page.getByLabel('Firmar el cuerpo').selectOption('Sí')
  await page.locator('#send').click()
  await expect(result).toContainText('Hawk id=')
  await expect(result).toContainText('hash=')

  // Este servidor no pide NTLM, así que la solicitud llega sin credenciales.
  await type.selectOption('NTLM')
  await page.getByLabel('Usuario').fill('ana')
  await page.getByLabel('Contraseña').fill('secreto-escrito')
  await page.getByLabel('Dominio, opcional').fill('EMPRESA')
  await page.locator('#send').click()
  await expect(result).not.toContainText('Hawk')
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('secreto-escrito')
})

test.describe('OAuth 2.0', () => {
  // El envío sin sesión y el permiso denegado responden 400 a propósito.
  test.use({expectedError: /status of 400/})
  test('inicia sesión con OAuth 2.0, envía el token y explica un rechazo', async ({page}) => {
    await page.locator('#fields [data-id=Autorización]').click()
    await page.locator('#auth').selectOption('OAuth 2.0')
    await page.getByLabel('Cómo se obtiene').selectOption('authorization_code')
    await page.getByLabel('URL de autorización').fill(base + '/entrar')
    await page.getByLabel('URL del token').fill(base + '/token')
    await page.getByLabel('Client ID', {exact: true}).fill('cuyman')
    await expect(page.locator('.oauthState')).toContainText('/oauth/callback')
    await page.locator('#send').click()
    await expect(page.locator('.empty.error')).toContainText('pulsa «Obtener token»')
    await page.getByRole('button', {name: 'Obtener token'}).click()
    await expect(page.locator('.oauthState')).toContainText('Token válido hasta las')
    await page.locator('#send').click()
    await expect(page.locator('#result')).toContainText('Bearer del-proveedor')
    await page.getByRole('button', {name: 'Olvidar token'}).click()
    await expect(page.locator('.oauthState')).toContainText('Aún no has iniciado sesión')
    await page.getByLabel('Permisos (scope)').fill('nada')
    await page.getByRole('button', {name: 'Obtener token'}).click()
    await expect(page.locator('.oauthState .danger')).toContainText('access_denied')
    // El secreto escrito a mano no se guarda en el navegador.
    await page.getByLabel('Client secret').fill('literal-privado')
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('literal-privado')
  })
})

test('crea carpetas, arrastra solicitudes y conserva el orden al recargar', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 1100}) // Sin desplazar la lista durante el arrastre.
  expect(await list(page)).toEqual(['Inicio', 'Pedidos', 'Ver pedido', 'Vacía'])
  await group(page).getByRole('button', {name: 'Opciones de colección'}).click()
  await page.getByRole('button', {name: 'Nueva carpeta'}).click()
  await page.getByLabel('Nombre').fill('Nueva')
  await page.getByRole('button', {name: 'Crear', exact: true}).click()
  expect(await list(page)).toEqual(['Inicio', 'Pedidos', 'Ver pedido', 'Vacía', 'Nueva'])
  const node = name =>
    group(page)
      .locator('[data-node]')
      .filter({has: page.getByTitle(name, {exact: true})})
  await node('Inicio').dragTo(node('Nueva'))
  expect(await list(page)).toEqual(['Pedidos', 'Ver pedido', 'Vacía', 'Nueva', 'Inicio'])
  await node('Nueva').dragTo(node('Pedidos'), {targetPosition: {x: 60, y: 3}})
  expect(await list(page)).toEqual(['Nueva', 'Inicio', 'Pedidos', 'Ver pedido', 'Vacía'])

  await node('Ver pedido').hover()
  await node('Ver pedido').getByRole('button', {name: 'Opciones de solicitud'}).click()
  await page.getByLabel('Mover a').selectOption('Nueva')
  await expect(page.locator('#modal')).not.toBeVisible()
  await node('Ver pedido').hover()
  await node('Ver pedido').getByRole('button', {name: 'Opciones de solicitud'}).click()
  await page.getByRole('button', {name: 'Subir'}).click()
  await page.getByRole('button', {name: 'Cerrar', exact: true}).click()
  expect(await list(page)).toEqual(['Nueva', 'Ver pedido', 'Inicio', 'Pedidos', 'Vacía'])
  await page.reload()
  await group(page).locator('[data-act=fold]').first().click()
  expect(await list(page)).toEqual(['Nueva', 'Ver pedido', 'Inicio', 'Pedidos', 'Vacía'])

  await node('Nueva').hover()
  await node('Nueva').getByRole('button', {name: 'Opciones de carpeta'}).click()
  await page.locator('#modal').getByRole('button', {name: 'Eliminar'}).click()
  await expect(page.locator('#modal')).toContainText('sus 2 solicitudes guardadas')
  await page.getByRole('button', {name: 'Confirmar'}).click()
  expect(await list(page)).toEqual(['Pedidos', 'Vacía'])
})

test('ejecuta la colección con un CSV, muestra los fallos y descarga JUnit', async ({page}) => {
  await group(page).getByRole('button', {name: 'Opciones de colección'}).click()
  await page.getByRole('button', {name: 'Ejecutar', exact: true}).click()
  await expect(page.locator('#runScripts')).not.toBeChecked()
  await page.locator('#runData').setInputFiles({
    name: 'pedidos.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('pedido,nota\nA1,x\nB2,y\n')
  })
  await expect(page.locator('#runDataInfo')).toHaveText('pedidos.csv · 2 filas · pedido, nota')
  await page.locator('#runScripts').check()
  await page.getByRole('button', {name: 'Ejecutar 4 solicitudes'}).click()
  await expect(page.locator('#runState')).toHaveText('Terminó con fallos')
  await expect(page.locator('.runRow')).toHaveCount(4)
  await expect(page.locator('.runRow[data-ok=false]')).toHaveCount(1)
  await expect(page.locator('.runRow[data-ok=false] .runDetail')).toContainText('Es el A1')
  await expect(page.locator('.runRow[data-ok=false] .runDetail')).toContainText('/pedido/B2')
  await page.getByLabel('Solo fallos').check()
  await expect(page.locator('.runRow:visible')).toHaveCount(1)
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', {name: 'Descargar JUnit'}).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('Tienda.junit.xml')
  expect(await readFile(await download.path(), 'utf8')).toContain('tests="6" failures="1"')

  await page.getByRole('button', {name: 'Cambiar opciones'}).click()
  await page.getByRole('button', {name: 'Quitar datos'}).click()
  await page.getByLabel('Qué ejecutar').selectOption('Pedidos')
  await page.getByRole('button', {name: 'Ejecutar 1 solicitud'}).click()
  // Sin el CSV falta la variable: el error se muestra en su fila.
  await expect(page.locator('.runDetail')).toContainText('Falta la variable «pedido»')
})

test('detiene una ejecución y sigue usable', async ({page}) => {
  await group(page).getByRole('button', {name: 'Opciones de colección'}).click()
  await page.getByRole('button', {name: 'Ejecutar', exact: true}).click()
  await page.getByRole('button', {name: 'Desmarcar todas'}).click()
  await expect(page.locator('#runStart')).toBeDisabled()
  await page.locator('#runItems').getByLabel('Inicio').check()
  await page.getByLabel('Iteraciones').fill('50')
  await page.getByLabel('Pausa entre solicitudes').fill('300')
  await page.getByRole('button', {name: 'Ejecutar 50 solicitudes'}).click()
  await expect(page.locator('.runRow').first()).toBeVisible()
  await page.getByRole('button', {name: 'Detener'}).click()
  await expect(page.locator('#runState')).toHaveText('Detenida')
  expect(await page.locator('.runRow').count()).toBeLessThan(10)
})

test('muestra los ejemplos importados y guarda una respuesta como ejemplo', async ({page}) => {
  await openItem(page, 'Ver pedido')
  await page.locator('#response').getByRole('button', {name: 'Ejemplos'}).click()
  await page.getByRole('button', {name: 'Ver', exact: true}).click()
  await expect(page.locator('.responseTitle')).toContainText('Ejemplo · Guardado')
  await expect(page.locator('.status')).toHaveText('201 Created')
  await expect(page.locator('#result')).toContainText('"ejemplo": true')
  await openItem(page, 'Inicio')
  await page.locator('#send').click()
  await page.getByRole('button', {name: 'Guardar como ejemplo'}).click()
  await page.getByLabel('Nombre').fill('Portada')
  await page.locator('#modal').getByRole('button', {name: 'Guardar'}).click()
  await expect(page.locator('#response').getByRole('button', {name: 'Ejemplos'})).toContainText('1')
  // Guardar la solicitud no pierde sus ejemplos.
  await page.locator('[data-act=save]').click()
  await page.locator('#modal').getByRole('button', {name: 'Guardar'}).click()
  await page.locator('#response').getByRole('button', {name: 'Ejemplos'}).click()
  await expect(page.locator('#modal')).toContainText('Portada')
  await page.getByRole('button', {name: 'Eliminar Portada'}).click()
  await expect(page.locator('#modal')).not.toBeVisible()
  await expect(page.locator('#response').getByRole('button', {name: 'Ejemplos'})).toHaveCount(0)
})
