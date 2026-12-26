import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {
  curl,
  exportCollection,
  exportEnv,
  importCollection,
  importEnv,
  initial,
  pair,
  params,
  prepare,
  request,
  storable,
  updateQuery
} from '../public/model.js'
import {withAuth} from '../public/auth.js'

const roundTrip = obj => JSON.parse(JSON.stringify(obj))
const example = async name => JSON.parse(await readFile(new URL('../ejemplos/' + name, import.meta.url)))

test('colección y entorno de ejemplo de Postman se pueden importar y exportar', async () => {
  const doc = await example('Usuarios.postman_collection.json')
  const env = importEnv(await example('Local.postman_environment.json'))
  const {collection, warnings} = importCollection(doc)
  assert.deepEqual(warnings, [])
  assert.equal(collection.items.length, 5)
  assert.deepEqual(roundTrip(exportCollection(collection)).item, doc.item)
  assert.equal(prepare(collection.items[0], env).url, 'http://127.0.0.1:4177/api/usuarios?pagina=1&limite=3')
})

test('mantiene las carpetas anidadas, Basic, variables e indicadores de activación', () => {
  const c = initial('http://localhost').collections[0]
  c.vars = [pair('baseUrl', 'http://localhost')]
  c.items[0].folders = ['Equipo', 'Clientes']
  c.items[0].auth = {type: 'basic', user: 'Ana', secret: '{{password}}'}
  c.items[0].headers.push(pair('X-Demo', 'No', false))
  updateQuery(c.items[0], [pair('a', '1'), pair('b', '2', false), pair('a', '3')])
  const json = roundTrip(exportCollection(c))
  assert.match(json.info.schema, /v2\.1\.0/)
  const {collection} = importCollection(json)
  assert.deepEqual(collection.items[0].folders, ['Equipo', 'Clientes'])
  assert.deepEqual(roundTrip(exportCollection(collection)).item, json.item)
  const r = prepare(collection.items[0], {vars: [...collection.vars, pair('password', 'Hola')]})
  assert.equal(r.url, 'http://localhost/usuarios?a=1&a=3')
  assert.deepEqual(r.headers, [
    ['Accept', 'application/json'],
    ['Authorization', 'Basic ' + btoa('Ana:Hola')]
  ])
})

test('las claves directas de autorización no se guardan ni se exportan', () => {
  const c = initial('http://localhost').collections[0]
  const r = c.items[0]
  r.auth = {type: 'bearer', user: '', secret: 'clave-privada'}
  assert.equal(storable(r).auth.secret, '')
  assert.ok(!JSON.stringify(exportCollection(c)).includes('clave-privada'))
  assert.equal(r.auth.secret, 'clave-privada')
  r.auth.secret = '{{token}}'
  assert.equal(storable(r).auth.secret, '{{token}}')
})

test('conserva los parámetros sin editar, repetidos, codificados y el fragmento', () => {
  const r = request('Prueba', 'GET', 'https://example.org/?x=1+2&x=%2B&flag#abc')
  const rows = params(r)
  rows.push(pair('q', 'a ñ&?'))
  updateQuery(r, rows)
  assert.equal(r.url, 'https://example.org/?x=1+2&x=%2B&flag&q=a%20%C3%B1%26%3F#abc')
  assert.equal(params(r)[1].value, '+')
})

test('entorno Postman conserva tipo y variables inactivas', () => {
  const doc = {name: 'QA', values: [{key: 't', value: 'secret', type: 'secret', enabled: false}]}
  const env = importEnv(doc)
  assert.deepEqual(exportEnv(env).values, doc.values)
  assert.throws(() => prepare(request('x', 'GET', 'http://test/{{t}}'), env), /Falta la variable/)
})

test('valida JSON y resuelve las variables antes del envío', () => {
  const r = request('Prueba', 'POST', 'https://example.org', {nombre: '{{name}}'})
  const payload = prepare(r, {vars: [pair('name', "O'Connor")]})
  assert.equal(JSON.parse(payload.body).nombre, "O'Connor")
  assert.deepEqual(payload.headers, [['Content-Type', 'application/json']])
  assert.ok(curl(payload).includes("O'\\''Connor"))
  r.body = '{'
  assert.throws(() => prepare(r), /JSON inválido/)
  assert.throws(() => importCollection({}), /Postman/)
})

test('importa scripts y form-data sin ejecutar ni acceder a rutas locales', () => {
  const doc = {
    info: {name: 'API'},
    item: [
      {
        name: 'Archivo',
        event: [{listen: 'test', script: {exec: ['throw 1']}}],
        request: {
          method: 'POST',
          url: 'http://localhost',
          body: {
            mode: 'formdata',
            formdata: [
              {key: 'foto', type: 'file', src: '/home/persona/datos.png'},
              {key: 'id', type: 'text', value: '123', disabled: true}
            ]
          }
        }
      }
    ]
  }
  const {collection, warnings} = importCollection(doc)
  assert.equal(warnings.length, 0)
  assert.equal(collection.items[0].events[0].code, 'throw 1')
  assert.equal(collection.items[0].imported, true)
  assert.throws(() => prepare(withAuth(collection.items[0], collection)), /Selecciona un archivo/)
  const item = exportCollection(collection).item[0]
  assert.deepEqual(item.event[0].script.exec, ['throw 1'])
  assert.equal(item.request.body.formdata[0].src, 'datos.png')
  assert.equal(item.request.body.formdata[1].disabled, true)
})
