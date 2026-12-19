import test from 'node:test'
import assert from 'node:assert/strict'
import {bulkFields, bulkPreview, bulkValue} from '../public/retry-bulk.js'

test('las rutas literales, los objetos y los índices de un array se distinguen', () => {
  const rows = [
    {position: 4, item: {'a.b': 5, a: {b: 1}, contactos: [{ciudad: 'Lima'}]}},
    {position: 9, item: {'a.b': 6, a: {b: 2}, contactos: [{ciudad: 'Cusco'}]}}
  ]
  const snapshot = structuredClone(rows)
  const paths = bulkFields(rows)
  assert.deepEqual(paths.find(f => f.label === '["a.b"]').path, ['a.b'])
  assert.deepEqual(paths.find(f => f.label === 'a.b').path, ['a', 'b'])
  const field = paths.find(f => f.label === 'contactos[0].ciudad')
  assert.deepEqual(field.path, ['contactos', 0, 'ciudad'])
  const result = bulkPreview(rows, field.path, 'Lima')
  assert.deepEqual(
    result.map(r => [r.position, r.before, r.changed]),
    [
      [4, 'Lima', false],
      [9, 'Cusco', true]
    ]
  )
  assert.deepEqual(result[1].after, {'a.b': 6, a: {b: 2}, contactos: [{ciudad: 'Lima'}]})
  assert.deepEqual(rows, snapshot)
})

test('crear un campo ausente requiere elección explícita y nunca fabrica objetos o índices', () => {
  const rows = [
    {position: 2, item: {p: {x: 0}}},
    {position: 3, item: {p: {}}},
    {position: 4, item: {p: null}},
    {position: 5, item: {}}
  ]
  const original = bulkPreview(rows, ['p', 'x'], false)
  assert.equal(original[1].problem, 'Falta el campo')
  const result = bulkPreview(rows, ['p', 'x'], false, true)
  assert.equal(result[0].before, 0)
  assert.deepEqual(result[1].after, {p: {x: false}})
  assert.match(result[2].problem, /incompatible/)
  assert.match(result[3].problem, /superior/)
  assert.match(bulkPreview([{position: 6, item: []}], [0], 1, true)[0].problem, /Índice/)
})

test('los valores conservan el tipo y rechazan entradas inválidas', () => {
  assert.equal(bulkValue('string', '003'), '003')
  assert.equal(bulkValue('number', '0'), 0)
  assert.equal(bulkValue('boolean', 'false'), false)
  assert.equal(bulkValue('null', ''), null)
  assert.deepEqual(bulkValue('json', '[{"x":1}]'), [{x: 1}])
  for (const [type, text] of [
    ['number', '"4"'],
    ['number', '1e999'],
    ['json', '{'],
    ['boolean', '0'],
    ['string', '']
  ]) {
    assert.throws(() => bulkValue(type, text))
  }
  assert.equal(bulkPreview([{position: 1, item: 4}], [], null)[0].after, null)
})

test('excluye campos sensibles y los contenedores que los reemplazarían en cualquier fila', () => {
  const rows = [{item: {p: {id: 2, token: '***'}}}, {item: {p: {id: 1}, password: '***'}}]
  assert.deepEqual(
    bulkFields(rows).map(f => f.label),
    ['p.id']
  )
  assert.throws(() => bulkValue('json', '{"p":{"apiKey":1}}'), /protegidos/)
  assert.throws(() => bulkPreview(rows, ['p', 'token'], 42), /protegido/)
  const result = bulkPreview(rows, ['p', 'id'], 12)
  assert.equal(result[0].after.p.token, '***')
  assert.equal(result[1].after.password, '***')
})
