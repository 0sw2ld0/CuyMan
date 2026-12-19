import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {promisify} from 'node:util'
import {execFile} from 'node:child_process'
import {openApi} from '../openapi.js'
import {generateTests, appendTests, inferShape} from '../public/generate-tests.js'
import {importCollection, exportCollection} from '../public/model.js'
import {runScripts} from '../scripts.js'

const example = 'ejemplos/Usuarios.openapi.json'
const spec = await readFile(example, 'utf8')
async function check(code, body, {status = 200, ms = 21, mime = 'application/json'} = {}) {
  const result = await runScripts({
    scripts: [{code, label: 'Prueba'}],
    phase: 'test',
    scopes: {},
    request: {headers: [], body: ''},
    response: {status, text: JSON.stringify(body), ms, headers: [{key: 'Content-Type', value: mime}]}
  })
  assert.equal(result.error, undefined)
  return result.tests
}

test('genera código ejecutable, valida toda la lista y no incorpora valores ni interpreta nombres de campos', async () => {
  const hostile = 'x"];throw Error("malicioso"); //'
  const original = [
    {id: 1, token: 'NO_COPIAR', [hostile]: false},
    {id: 2, token: 'OTRO', [hostile]: null, extra: 'opcional'}
  ]
  const code = generateTests({status: 200, json: true, contentType: true, thresholdMs: 100, rule: inferShape(original)})
  assert.ok(!code.includes('NO_COPIAR'))
  const ok = await check(code, original, {mime: 'application/problem+json; charset=utf-8'})
  assert.deepEqual(
    ok.map(t => t.ok),
    [true, true, true, true]
  )
  const broken = await check(code, [original[0], {id: '2', token: 'otro', [hostile]: true}], {
    status: 500,
    ms: 101,
    mime: 'text/html'
  })
  assert.deepEqual(
    broken.map(t => t.ok),
    [false, false, false, false]
  )
  assert.match(broken[3].error, /\[1\].*id/)
})

test('proyecta referencias locales de éxito y error e identifica campos ausentes y rangos', async () => {
  const [success, missing] = openApi(spec).collection.items[0].responseCases
  const code = generateTests(success)
  const data = {id: 1, nombre: 'Cuyturo', activo: true}
  assert.ok((await check(code, data)).every(t => t.ok))
  for (const bad of [
    {...data, id: 1.5},
    {...data, id: 0},
    {...data, nombre: ''},
    {...data, activo: undefined}
  ]) {
    assert.equal((await check(code, bad)).at(-1).ok, false)
  }
  const err = generateTests(missing)
  assert.ok((await check(err, {error: 'Ejemplo'}, {status: 404})).every(t => t.ok))
  assert.equal((await check(err, {error: 1}, {status: 404})).at(-1).ok, false)
})

test('Swagger 2 distingue opcionales, campos de escritura, nullable y respuestas sin cuerpo', async () => {
  const schema = {
    type: 'object',
    required: ['items', 'password'],
    properties: {
      items: {type: 'array', minItems: 1, items: {type: 'integer', 'x-nullable': true}},
      name: {type: 'string'},
      password: {writeOnly: true, type: 'string'}
    }
  }
  const doc = {swagger: '2.0', host: 'example.invalid', paths: {'/list': {get: {responses: {200: {schema}, 204: {}}}}}}
  const [ok, empty] = openApi(JSON.stringify(doc)).collection.items[0].responseCases
  const code = generateTests(ok)
  assert.ok((await check(code, {items: [1, null]})).every(t => t.ok))
  assert.ok(!(await check(code, {items: []})).at(-1).ok)
  assert.ok(!(await check(code, {items: [1], name: 42})).at(-1).ok)
  assert.ok(!generateTests(empty).includes('json()'))
})

test('limita muestras y referencias recursivas y rechaza parámetros de prueba inválidos', () => {
  const doc = JSON.parse(spec)
  doc.components.schemas.Usuario.properties.parent = {$ref: '#/components/schemas/Usuario'}
  const result = openApi(JSON.stringify(doc))
  assert.ok(result.warnings.some(w => w.includes('recursivas')))
  assert.throws(() => inferShape(Object.fromEntries(Array.from({length: 400}, (_, i) => [i, 'x']))))
  assert.throws(() => generateTests({status: 204, json: true}))
  assert.throws(() => generateTests({status: '200);injected()'}))
  assert.throws(() => generateTests({status: 200, thresholdMs: -1}))
})

test('conserva scripts manuales y deshabilitados, evita duplicados y permite exportar e importar', () => {
  const c = openApi(spec).collection
  const events = c.items[0].events
  events.push(
    {listen: 'test', code: 'pm.test("Propia",()=>{})'},
    {listen: 'prerequest', disabled: true, code: 'throw Error()'}
  )
  const code = generateTests(c.items[0].responseCases[0])
  assert.equal(appendTests(events, code), true)
  assert.equal(appendTests(events, code), false)
  const saved = importCollection(exportCollection(c)).collection.items[0]
  assert.equal(saved.events.length, 3)
  assert.equal(saved.events[0].code, events[0].code)
  assert.equal(saved.events[1].disabled, true)
  assert.equal(saved.events[2].code, code)
})

test('CLI generate-tests selecciona el estado y exporta pruebas portables sin ejecutar la API', async () => {
  const run = (...args) => promisify(execFile)(process.execPath, ['cli.js', 'generate-tests', example, ...args])
  const {stdout} = await run('--status', '404')
  const r = importCollection(JSON.parse(stdout)).collection.items[0]
  assert.match(r.events[0].code, /HTTP 404/)
  assert.ok((await check(r.events[0].code, {error: 'Falta'}, {status: 404})).every(t => t.ok))
  await assert.rejects(run('--status', '401'), err => err.code === 2)
})
