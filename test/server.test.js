import {test, before, after} from 'node:test'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {createServer, send} from '../server.js'

const app = createServer()
let origin, token
before(async () => {
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  origin = 'http://127.0.0.1:' + app.address().port
  const html = await (await fetch(origin)).text()
  token = html.match(/name="cuyman" content="([a-f0-9]+)"/)[1]
})
after(() => app.close())
function call(input, headers = {}) {
  return fetch(origin + '/send', {
    method: 'POST',
    body: JSON.stringify(input),
    headers: {'Content-Type': 'application/json', Origin: origin, 'X-CuyMan': token, ...headers}
  })
}
async function api(method, path, value, headers = []) {
  const res = await call({url: origin + '/api/' + path, method, headers, body: value ? JSON.stringify(value) : ''})
  const info = await res.json()
  assert.equal(res.status, 200, info.error)
  const bytes = Buffer.from(info.data, 'base64')
  assert.equal(bytes.length, info.size)
  return {...info, body: info.size ? JSON.parse(bytes) : null}
}
test('la pasarela exige origen local y token de sesión', async () => {
  assert.equal((await call({}, {Origin: 'https://example.org'})).status, 403)
  assert.equal((await call({}, {'X-CuyMan': 'invalid'})).status, 403)
  assert.equal((await fetch(origin + '/server.js')).status, 404)
})
test('peticiones reales al servicio de ejemplo y estados HTTP', async () => {
  const created = await api('POST', 'usuarios', {nombre: 'Ñusta'})
  assert.equal(created.status, 201)
  const path = 'usuarios/' + created.body.id
  assert.equal((await api('GET', path)).body.nombre, 'Ñusta')
  assert.equal((await api('HEAD', path)).size, 0)
  assert.equal((await api('PATCH', path, {ciudad: 'Cusco'})).body.nombre, 'Ñusta')
  assert.equal((await api('PUT', path, {nombre: 'Luz'})).body.ciudad, undefined)
  assert.equal((await api('DELETE', path)).status, 200)
  assert.equal((await api('GET', path)).status, 404)
})
test('las cabeceras, el cuerpo UTF-8 y los parámetros llegan al destino', async () => {
  const r = await api('POST', 'eco?a=1&a=2', {mensaje: '¡Buen día!'}, [['Authorization', 'Bearer prueba']])
  assert.equal(r.body.cabeceras.authorization, 'Bearer prueba')
  assert.equal(r.body.cabeceras['x-cuyman'], undefined)
  assert.equal(JSON.parse(r.body.cuerpo).mensaje, '¡Buen día!')
  assert.deepEqual(r.body.parametros, [
    ['a', '1'],
    ['a', '2']
  ])
})
test('rechaza otros protocolos y cabeceras de transporte manuales', async () => {
  const input = {method: 'GET', url: 'file:///etc/hosts', headers: [], body: ''}
  assert.equal((await call(input)).status, 400)
  input.url = origin
  input.headers = [['Content-Length', '4']]
  assert.equal((await call(input)).status, 400)
})
test('permite cancelar una solicitud pendiente', async () => {
  const input = {url: origin, method: 'GET', headers: [], body: ''}
  await assert.rejects(send(input, AbortSignal.abort()), {name: 'AbortError'})
})

test('envía multipart con texto y dos archivos sin persistir su contenido', async () => {
  const {initial, prepare, storable} = await import('../public/model.js')
  const {encodeRequest} = await import('../public/transport.js')
  const data = initial(origin)
  const r = data.collections[1].items[0]
  r.parts[0].value = '¡Hola!'
  r.parts[1].files = [
    new File([new Uint8Array([0, 255, 1])], 'test.bin'),
    new File(['Hola'], 'nota.txt', {type: 'text/plain'})
  ]
  assert.deepEqual(storable(r).parts[1].files, [])
  r.headers.push({key: 'Content-Type', value: 'incorrecto', enabled: true})
  const wire = await encodeRequest(prepare(r, data.envs[0]))
  const res = await fetch(origin + '/send', {
    method: 'POST',
    body: wire.body,
    headers: {Origin: origin, 'X-CuyMan': token, ...wire.headers}
  })
  const info = await res.json()
  assert.equal(info.status, 200, info.error)
  const echo = JSON.parse(Buffer.from(info.data, 'base64'))
  assert.equal(echo.campos[0].valor, '¡Hola!')
  assert.deepEqual(
    echo.archivos.map(f => [f.nombre, f.bytes]),
    [
      ['test.bin', 3],
      ['nota.txt', 4]
    ]
  )
  assert.match(echo.cabeceras['content-type'], /multipart\/form-data; boundary=/)
})
test('protege ejecución, instalación y actualizaciones con la misma sesión local', async () => {
  for (const path of ['/load', '/agents', '/scripts', '/install-vscode', '/vscode-status', '/updates']) {
    const res = await fetch(origin + path, {
      method: 'POST',
      headers: {Origin: origin, 'Content-Type': 'application/json'},
      body: '{}'
    })
    assert.equal(res.status, 403)
  }
})
