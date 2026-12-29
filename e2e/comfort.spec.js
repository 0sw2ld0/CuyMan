// Código por lenguaje, vista previa y búsqueda en la respuesta, variables sugeridas, archivo binario y GraphQL.
import {once} from 'node:events'
import http from 'node:http'
import {readFileSync} from 'node:fs'
import {test, expect} from './fixtures.js'

const icon = readFileSync(new URL('../public/icon.png', import.meta.url))
const pdf = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 160]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>endobj
4 0 obj<</Length 46>>stream
BT /F1 24 Tf 40 80 Td (Factura de prueba) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>`
const page = `<!doctype html><html><head><title>x</title><link rel="stylesheet" href="/estilo.css"></head>
<body style="font-family: sans-serif"><h1>Hola</h1><script>document.body.innerHTML = 'script'</script>
<img src="/icono.png" width="60" alt="logo"><p><a href="/otra">Enlace</a></p></body></html>`

const named = name => ({kind: name === 'Rol' ? 'ENUM' : 'SCALAR', name, ofType: null})
const object = name => ({kind: 'OBJECT', name, ofType: null})
const required = ofType => ({kind: 'NON_NULL', name: null, ofType})
const listOf = ofType => ({kind: 'LIST', name: null, ofType})
const field = (name, type, args = [], extra = {}) => ({
  name,
  type,
  args,
  isDeprecated: false,
  description: null,
  ...extra
})
const arg = (name, type) => ({name, type, description: null, defaultValue: null})
const type = (kind, name, fields) => ({kind, name, fields, inputFields: null, enumValues: null, possibleTypes: null})
const schema = {
  queryType: {name: 'Query'},
  mutationType: {name: 'Mutation'},
  subscriptionType: null,
  types: [
    type('OBJECT', 'Query', [
      field('usuario', object('Usuario'), [arg('id', required(named('ID'))), arg('idioma', named('String'))], {
        description: 'Busca una persona por su identificador.'
      }),
      field('pedidos', listOf(object('Pedido')))
    ]),
    type('OBJECT', 'Mutation', [
      field('crearUsuario', object('Usuario'), [
        arg('datos', required({kind: 'INPUT_OBJECT', name: 'Datos', ofType: null}))
      ])
    ]),
    type('OBJECT', 'Usuario', [
      field('id', required(named('ID'))),
      field('nombre', named('String')),
      field('apodo', named('String'), [], {isDeprecated: true}),
      field('pedidos', listOf(object('Pedido')), [arg('limite', required(named('Int')))])
    ]),
    type('OBJECT', 'Pedido', [field('total', named('Float')), field('cliente', object('Usuario'))]),
    {
      ...type('INPUT_OBJECT', 'Datos'),
      inputFields: [arg('nombre', required(named('String'))), arg('rol', named('Rol'))]
    },
    ...['ID', 'String', 'Int', 'Float'].map(name => type('SCALAR', name)),
    {...type('ENUM', 'Rol'), enumValues: [{name: 'ADMIN'}]}
  ]
}

let api, base, seen
test.beforeAll(async () => {
  api = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    seen.push({method: req.method, url: req.url, headers: req.headers, body})
    const answers = {
      '/pagina': ['text/html; charset=utf-8', page],
      '/icono.png': ['image/png', icon],
      '/factura': ['application/octet-stream', pdf],
      '/estilo.css': ['text/css', 'h1 { color: rgb(200, 0, 0) }'],
      '/lista': [
        'application/json',
        JSON.stringify({
          personas: Array.from({length: 60}, (_, i) => ({id: i, nombre: i % 20 ? 'Ana' : 'Beatriz "Bea"'}))
        })
      ]
    }
    let [mime, content] = answers[req.url] ?? ['application/json', JSON.stringify({bytes: body.length})]
    if (req.url === '/graphql')
      content = JSON.stringify(
        req.headers.authorization === 'Bearer abc'
          ? {data: body.includes('__schema') ? {__schema: schema} : {usuario: {nombre: 'Ana'}}}
          : {errors: [{message: 'Falta el token'}]}
      )
    res.writeHead(200, {'Content-Type': mime}).end(content)
  })
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  base = 'http://127.0.0.1:' + api.address().port
})
test.afterAll(() => api.close())
test.beforeEach(async ({page}) => {
  seen = []
  await page.goto('/')
  await expect(page.locator('#response .status')).toHaveText('200 OK')
})
// Con CUYMAN_SHOTS=carpeta guarda capturas para revisar el aspecto.
const shot = (page, name) =>
  process.env.CUYMAN_SHOTS && page.screenshot({path: `${process.env.CUYMAN_SHOTS}/${name}.png`})
async function send(page, url, method = 'GET') {
  await page.locator('.strip [data-act=new]').click()
  await page.locator('#url').fill(base + url)
  await page.locator('#method').selectOption(method)
  if (method === 'GET') await page.locator('#send').click()
}

test('genera el código en varios lenguajes y recuerda el elegido', async ({page}) => {
  await page.locator('#crumb [data-act=code]').click()
  await expect(page.locator('#preview')).toHaveValue(/^curl /)
  await page.getByLabel('Lenguaje').selectOption('python')
  await expect(page.locator('#preview')).toHaveValue(/^import requests\n[\s\S]*requests\.get\(/)
  await shot(page, 'codigo')
  await page.keyboard.press('Escape')
  await page.reload()
  await page.locator('#crumb [data-act=code]').click()
  await expect(page.locator('#preview')).toHaveValue(/import requests/)
  await page.getByLabel('Lenguaje').selectOption('java')
  await expect(page.locator('#preview')).toHaveValue(/HttpClient\.newBuilder\(\)/)
})

test.describe('vista previa', () => {
  test.use({expectedError: /Content Security Policy|Blocked script execution|sandbox|se escapó un texto con marcado/})
  test('muestra HTML sin scripts y carga lo externo solo si se pide', async ({page}) => {
    await send(page, '/pagina')
    await expect(page.locator('#result')).toContainText('<h1>Hola</h1>')
    await page.locator('#viewMode').selectOption('Vista')
    const frame = page.frameLocator('#result iframe')
    await expect(frame.locator('h1')).toHaveText('Hola')
    await expect(frame.locator('h1')).toHaveCSS('color', 'rgb(0, 0, 0)')
    expect(seen.map(r => r.url)).toEqual(['/pagina'])
    await shot(page, 'html')
    await page.getByRole('button', {name: 'Cargar imágenes y estilos externos'}).click()
    await expect(frame.locator('h1')).toHaveCSS('color', 'rgb(200, 0, 0)')
    expect(seen.map(r => r.url).sort()).toEqual(['/estilo.css', '/icono.png', '/pagina'])
    // Los enlaces no llevan a ninguna parte.
    await frame.getByText('Enlace').click()
    await expect(frame.locator('h1')).toHaveText('Hola')
    expect(seen).toHaveLength(3)
    await shot(page, 'html-externo')
  })
})

test('muestra imágenes y PDF aunque el servidor no diga su tipo', async ({page}) => {
  await send(page, '/icono.png')
  await expect(page.locator('#result figcaption')).toHaveText(/^\d+ × \d+ px$/)
  await shot(page, 'imagen')
  const download = page.waitForEvent('download')
  await page.locator('[data-act=download]').click()
  expect((await download).suggestedFilename()).toBe('respuesta.png')
  await send(page, '/factura')
  await expect(page.locator('#result iframe')).toHaveAttribute('src', /^\/preview\//)
  await page.waitForTimeout(process.env.CUYMAN_SHOTS ? 1500 : 0)
  await shot(page, 'pdf')
})

test('busca dentro de la respuesta', async ({page}) => {
  await send(page, '/lista')
  await expect(page.locator('#result')).toContainText('Beatriz')
  await page.keyboard.press('ControlOrMeta+f')
  const search = page.locator('#responseSearch')
  await search.locator('input').fill('"nombre": "beatriz')
  await expect(search.getByRole('status')).toHaveText('1 de 3')
  await expect(page.locator('#result mark.current').first()).toBeInViewport()
  await page.keyboard.press('Enter')
  await expect(search.getByRole('status')).toHaveText('2 de 3')
  await expect(page.locator('#result mark.current').first()).toBeInViewport()
  await shot(page, 'busqueda')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.press('Shift+Enter')
  await expect(search.getByRole('status')).toHaveText('3 de 3')
  await search.locator('input').fill('nada de esto')
  await expect(search.getByRole('status')).toHaveText('Sin resultados')
  await page.keyboard.press('Escape')
  await expect(search).toHaveCount(0)
  await expect(page.locator('#result mark')).toHaveCount(0)
})

test('sugiere variables al escribir y las inserta con el teclado o el ratón', async ({page}) => {
  const list = page.locator('#variableList')
  await page.locator('.strip [data-act=new]').click()
  await page.locator('#url').pressSequentially('{{ba')
  await expect(list.getByRole('option').first()).toContainText('baseUrl')
  await expect(list.getByRole('option').first()).toContainText('Local')
  await shot(page, 'variables')
  await page.keyboard.press('Enter')
  await expect(page.locator('#url')).toHaveValue('{{baseUrl}}')
  await expect(list).toBeHidden()
  await expect(page.locator('#response')).toContainText('Envía una solicitud')
  await page.locator('#url').pressSequentially('/eco')
  await page.locator('#method').selectOption('POST')
  await page.locator('#fields [data-id=Cuerpo]').click()
  await page.locator('#format').selectOption('JSON')
  await page.locator('#payload').pressSequentially('{"correo": "{{email')
  await list.getByText('$randomEmail', {exact: true}).click()
  await page.locator('#payload').pressSequentially('", "x": "{{')
  await expect(list).toBeVisible()
  await shot(page, 'variables-cuerpo')
  await page.keyboard.press('Escape')
  await expect(list).toBeHidden()
  await page.locator('#payload').fill('{"correo": "{{$randomEmail}}"}')
  await page.locator('#send').click()
  await expect(page.locator('#result')).toContainText(/@example\.(com|net|org)/)
})

test('muestra el valor y el origen de una variable al pasar el ratón', async ({page}) => {
  // Cambiar el tema guarda los datos iniciales.
  await page.locator('[data-act=theme]').dblclick()
  await page.evaluate(() => {
    const db = JSON.parse(localStorage.getItem('cuyman.v1'))
    const variable = (key, value) => ({key, value, enabled: true})
    const env = db.envs.find(e => e.id === db.envId)
    env.vars.push(variable('cliente', 'A-1001'), variable('apiToken', 'abc-123'), variable('nota', ''))
    db.globals = [variable('cliente', 'tapada'), variable('canal', 'web')]
    localStorage.setItem('cuyman.v1', JSON.stringify(db))
  })
  await page.reload()
  await page.locator('.strip [data-act=new]').click()
  const card = page.locator('#variableValue')
  const row = page.locator('#inputs .gridRow:not(.gridHead)').first()
  const cell = row.locator('.varField').last()
  const value = cell.locator('input')
  await page.locator('#fields [data-id=Cabeceras]').click()
  await row.getByLabel('Clave').fill('X-Cliente')
  await value.fill('{{cliente}} {{apiToken}} {{sucursal}} {{nota}} {{$guid}}')
  await page.locator('#url').fill('{{baseUrl}}/eco')
  await expect(cell.locator('mark')).toHaveCount(5)
  await expect(cell.locator('mark.missing')).toHaveText(['{{sucursal}}'])
  await expect(value).toHaveCSS('-webkit-text-fill-color', 'rgba(0, 0, 0, 0)')
  const hover = async (field, name) => {
    const box = await field.getByText(`{{${name}}}`, {exact: true}).boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  }
  await hover(cell, 'cliente')
  await expect(card).toContainText('A-1001')
  await expect(card).toContainText('Entorno · Local')
  await shot(page, 'valor-variable')
  // Se puede llevar el ratón hasta la tarjeta para mostrar una secreta.
  await hover(cell, 'apiToken')
  await expect(card).toContainText('••••••')
  await expect(card).not.toContainText('abc-123')
  await card.getByRole('button', {name: 'Mostrar'}).click()
  await expect(card).toContainText('abc-123')
  await hover(cell, 'sucursal')
  await expect(card).toContainText('No está en el entorno activo')
  await shot(page, 'valor-variable-falta')
  await hover(cell, 'nota')
  await expect(card).toContainText('Vacío')
  await hover(cell, '$guid')
  await expect(card).toContainText('Cambia en cada envío.')
  await page.keyboard.press('Escape')
  await expect(card).toBeHidden()
  await hover(page.locator('#target'), 'baseUrl')
  await expect(card).toContainText('http://127.0.0.1')
  await page.mouse.move(2, 2)
  await expect(card).toBeHidden()

  // Al editar se ve el texto normal, y las flechas también muestran el valor.
  await value.focus()
  await expect(cell.locator('.varPaint')).toBeHidden()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await expect(card).toContainText('A-1001')
  await page.keyboard.press('Escape')

  // Con un texto largo, el color sigue al campo al editar y al salir.
  const aligned = () =>
    cell.evaluate(el => {
      const [paint, input] = el.children
      return paint.scrollLeft === input.scrollLeft && paint.clientWidth === input.offsetWidth - 26
    })
  await value.fill('x '.repeat(200) + '{{cliente}}')
  await expect.poll(aligned).toBe(true)
  await page.locator('#url').focus()
  await expect.poll(aligned).toBe(true)

  // En el cuerpo se mide el texto aunque haya varias líneas y desplazamiento.
  await page.locator('#method').selectOption('POST')
  await page.locator('#fields [data-id=Cuerpo]').click()
  await page.locator('#format').selectOption('JSON')
  const body = page.locator('#payload')
  await body.fill('\n'.repeat(60) + '{{canal}}')
  const box = await body.evaluate(el => {
    el.scrollTop = el.scrollHeight
    const {x, bottom} = el.getBoundingClientRect()
    return {x, bottom}
  })
  // El desplazamiento cierra la tarjeta, así que se espera a que termine moviendo de nuevo el ratón.
  await expect(async () => {
    await page.mouse.move(box.x + 28, box.bottom - 20)
    await page.mouse.move(box.x + 30, box.bottom - 20)
    await expect(card).toContainText('web', {timeout: 500})
  }).toPass({timeout: 5000})
  await expect(card).toContainText('Globales')
  await shot(page, 'valor-variable-cuerpo')
  await page.locator('#format').selectOption('form-data')
  await expect(card).toBeHidden()
  await page.locator('#addText').click()
  const part = page.locator('#parts .varField').last()
  await part.locator('input').fill('{{cliente}}')
  await page.locator('#url').focus()
  await hover(part, 'cliente')
  await expect(card).toContainText('A-1001')
  await shot(page, 'valor-variable-formulario')

  await page.locator('#fields [data-id=Autorización]').click()
  await page.locator('#auth').selectOption('basic')
  await page.locator('#user').fill('{{cliente}}')
  await page.locator('#url').focus()
  await hover(page.locator('.authFields'), 'cliente')
  await expect(card).toContainText('A-1001')
  await shot(page, 'valor-variable-autorizacion')
})

test('envía un archivo como cuerpo sin cambiarlo', async ({page}) => {
  await send(page, '/subir', 'PUT')
  await page.locator('#fields [data-id=Cuerpo]').click()
  await page.locator('#format').selectOption('binary')
  await page.locator('#send').click()
  await expect(page.locator('#response')).toContainText('Selecciona el archivo')
  const buffer = Buffer.from([0, 255, 13, 10, 128])
  await page.locator('#binary input').setInputFiles({name: 'datos.bin', mimeType: 'application/x-datos', buffer})
  await expect(page.locator('#binary')).toContainText('datos.bin')
  await shot(page, 'binario')
  await page.locator('#send').click()
  await expect(page.locator('#result')).toContainText('"bytes": 5')
  expect(seen.at(-1).body).toEqual(buffer)
  expect(seen.at(-1).headers['content-type']).toBe('application/x-datos')
  // Al recargar queda el nombre, no el contenido.
  await page.reload()
  await page.locator('#fields [data-id=Cuerpo]').click()
  await expect(page.locator('#binary')).toContainText('Elegir · datos.bin')
})

test('explora el esquema de GraphQL y arma la consulta', async ({page}) => {
  await send(page, '/graphql', 'POST')
  await page.locator('#fields [data-id=Cuerpo]').click()
  await page.locator('#format').selectOption('graphql')
  await page.locator('[data-act=graphSchema]').click()
  await expect(page.locator('#graphExplorer')).toContainText('introspección desactivada. Falta el token')
  await page.keyboard.press('Escape')
  await page.locator('#fields [data-id=Autorización]').click()
  await page.locator('#auth').selectOption('bearer')
  await page.locator('#secret').fill('abc')
  await page.locator('#fields [data-id=Cuerpo]').click()
  await page.locator('[data-act=graphSchema]').click()
  await expect(page.locator('#graphList button')).toHaveCount(3)
  await page.getByLabel('Buscar operación').fill('persona')
  await expect(page.locator('#graphList button')).toHaveCount(1)
  await page.keyboard.press('Enter')
  await page.locator('#graphDetail').getByRole('checkbox', {name: 'idioma'}).check()
  await page.locator('.graphTree summary', {hasText: 'pedidos'}).click()
  await page.locator('.graphTree').getByRole('checkbox', {name: 'total'}).check()
  await shot(page, 'graphql')
  await page.getByRole('button', {name: 'Usar en la solicitud'}).click()
  await expect(page.locator('#payload')).toHaveValue(
    `query Usuario($id: ID!, $idioma: String, $limite: Int!) {
  usuario(id: $id, idioma: $idioma) {
    id
    nombre
    pedidos(limite: $limite) {
      total
    }
  }
}`
  )
  await expect(page.locator('#operationName')).toHaveValue('Usuario')
  expect(JSON.parse(await page.locator('#graphVars').inputValue())).toEqual({id: '', idioma: '', limite: 0})
  await page.locator('#send').click()
  await expect(page.locator('#result')).toContainText('"nombre": "Ana"')
})
