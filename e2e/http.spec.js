import {test, expect} from './fixtures.js'

const response = page => page.locator('#response')
const body = page => page.locator('#result')
const open = (page, name) => page.locator('#tree').getByTitle(name, {exact: true}).click()

test.beforeEach(async ({page}) => {
  await page.goto('/')
  await expect(page.locator('#send')).toBeEnabled()
})

test('envía la solicitud de demostración y muestra la respuesta JSON', async ({page}) => {
  await open(page, 'Listar usuarios')
  await page.locator('#send').click()
  await expect(response(page).locator('.status')).toHaveText('200 OK')
  await expect(body(page)).toContainText('"usuarios"')
  await expect(body(page)).toContainText('Valentina Torres')
  await page
    .locator('#resultTabs')
    .getByRole('button', {name: /Cabeceras/})
    .click()
  await expect(page.locator('#result')).toContainText(/content-type/i)
})

test('los parámetros editados cambian la URL y el resultado', async ({page}) => {
  await open(page, 'Listar usuarios')
  const limit = page.locator('#inputs .gridRow').filter({has: page.locator('input[value="limite"]')})
  await limit.getByLabel('Valor').fill('1')
  await expect(page.locator('#url')).toHaveValue('{{baseUrl}}/usuarios?pagina=1&limite=1')
  await page.locator('#send').click()
  await expect(response(page).locator('.status')).toHaveText('200 OK')
  await expect(body(page)).toContainText('Valentina Torres')
  await expect(body(page)).not.toContainText('Mateo Flores')
})

test('guarda una solicitud nueva y la conserva al recargar', async ({page}) => {
  await page.locator('aside').getByRole('button', {name: 'Nueva solicitud'}).click()
  await page.locator('#url').fill('{{baseUrl}}/usuarios/2')
  await page.locator('#editor [data-act=save]').click()
  const dialog = page.locator('#modal')
  await dialog.getByLabel('Nombre').fill('Consultar a Mateo')
  await dialog.getByRole('button', {name: 'Guardar', exact: true}).click()
  await expect(dialog).not.toBeVisible()

  await page.reload()
  await open(page, 'Consultar a Mateo')
  await expect(page.locator('#url')).toHaveValue('{{baseUrl}}/usuarios/2')
  await page.locator('#send').click()
  await expect(body(page)).toContainText('Mateo Flores')
})

test('ejecuta el script posterior en el intérprete aislado y muestra las pruebas', async ({page}) => {
  await open(page, 'Listar usuarios')
  await page.locator('#fields').getByRole('button', {name: 'Scripts'}).click()
  await page.getByLabel('Fase del script').selectOption('test')
  await page.getByLabel('Ejecutar scripts').check()
  await page
    .getByLabel('JavaScript')
    .fill(
      [
        "pm.test('Responde 200', () => pm.response.to.have.status(200))",
        "pm.test('Trae usuarios', () => pm.expect(pm.response.json().usuarios.length).to.be.above(0))",
        "pm.test('Falla a propósito', () => pm.expect(pm.response.code).to.equal(500))"
      ].join('\n')
    )
  await page.locator('#send').click()
  // Con una prueba fallida, CuyMan abre la pestaña Pruebas por sí mismo.
  const tab = page.locator('#resultTabs').getByRole('button', {name: /Pruebas/})
  await expect(tab).toContainText('2/3')
  await expect(tab).toHaveClass(/selected/)
  await expect(response(page)).toContainText('Responde 200')
  await expect(response(page)).toContainText('Falla a propósito')
})

test('el diálogo Importar ofrece cada origen con su descripción', async ({page}) => {
  await page.getByRole('button', {name: 'Importar', exact: true}).click()
  const dialog = page.locator('#modal')
  for (const [name, detail] of [
    ['Postman', 'Una colección o un entorno en JSON.'],
    ['OpenAPI / Swagger', 'Desde una especificación JSON o YAML.'],
    ['Pegar cURL', 'Convierte un comando cURL en una solicitud.'],
    ['Flujo de CuyMan', 'Abre como borrador un flujo compartido.']
  ])
    await expect(dialog.getByRole('button', {name, exact: true})).toHaveAccessibleDescription(detail)
  await dialog.getByRole('button', {name: 'Pegar cURL', exact: true}).click()
  await expect(dialog.getByRole('heading')).toContainText('cURL')
})

test('Preferencias cambia la interfaz al inglés', async ({page}) => {
  await page.getByRole('button', {name: 'Preferencias'}).click()
  await page.locator('#modal').getByLabel('Idioma').selectOption('en')
  await page.locator('#modal').getByRole('button', {name: 'Guardar', exact: true}).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('button', {name: 'Send', exact: true})).toBeVisible()
  await expect(page.locator('#showFlows')).toHaveText('Flows')
  await page.getByRole('button', {name: 'Settings'}).click()
  await expect(page.locator('#modal').getByLabel('Language')).toHaveValue('en')
})

test('una colección de Postman usa CryptoJS y utilidades sin declarar en las dos fases', async ({page}) => {
  const event = (listen, code) => ({listen, script: {exec: code.split('\n')}})
  const doc = {
    info: {name: 'Accesos'},
    event: [
      event(
        'prerequest',
        `utils = {
  generateCodeChallenge: function(codeVerifier) {
    var hashed = CryptoJS.SHA256(codeVerifier);
    return this.toBase64UrlEncoded(hashed);
  },
  toBase64UrlEncoded: function(plainText) {
    return plainText.toString(CryptoJS.enc.Base64).replace(/=/g, '').replace(/\\+/g, '-').replace(/\\//g, '_');
  }
}`
      )
    ],
    item: [
      {
        name: 'Generar token',
        event: [
          event('prerequest', `postman.setEnvironmentVariable('reto', utils.generateCodeChallenge('cuyturo'))`),
          event(
            'test',
            `pm.test('mismo reto', () => pm.expect(pm.environment.get('reto')).to.equal(utils.generateCodeChallenge('cuyturo')))`
          )
        ],
        request: {method: 'GET', url: '{{baseUrl}}/uuid?reto={{reto}}'}
      }
    ]
  }
  await page.goto('/')
  await expect(page.locator('#response .status')).toHaveText('200 OK')
  await page.locator('#file').setInputFiles({
    name: 'accesos.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc))
  })
  await page.locator('#modal').getByRole('button', {name: 'Importar'}).click()
  await page.locator('#fields [data-id=Scripts]').click()
  await page.locator('#allow').check()
  await page.locator('#send').click()
  await expect(page.locator('#response .status')).toHaveText('200 OK')
  await page.locator('#response').getByText('Pruebas').click()
  await expect(page.locator('#response')).toContainText('✓ Pasó')
  await expect(page.locator('#response')).toContainText('mismo reto')
})
