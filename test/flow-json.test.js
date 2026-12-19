import test from 'node:test'
import assert from 'node:assert/strict'
import {bindFields, previewRequest} from '../public/flow-json.js'
import {dependencies, resolveInputs} from '../public/flow-vars.js'

const source = {
  type: 'http',
  method: 'GET',
  url: 'https://example.org/usuarios',
  id: 'a',
  headers: '{}',
  body: '',
  success: 'b'
}
const target = {...source, id: 'b', url: 'https://example.org/usuarios/{{id}}', success: ''}
const flow = next => ({nodes: [source, next], entry: 'a', timeout: 20})
const item = (key, keys, mode = 'existing') => ({key, keys, mode})
const samples = data => new Map([['a', {jsonText: JSON.stringify(data), status: 200}]])

test('prueba el origen aunque el siguiente paso esté incompleto', () => {
  assert.equal(previewRequest(flow(target), source, new Map()).url, source.url)
  assert.throws(() => previewRequest(flow(target), target, new Map()), /Completa primero id/)
})
test('la selección múltiple usa nuevas respuestas, listas, claves con puntos y valores falsos', () => {
  const next = bindFields(source, target, [
    item('id', ['usuarios', '0', 'id']),
    item('ciudad', ['usuarios', '0', 'ciudad'], 'query'),
    item('X-Activo', ['meta.datos', 'activo'], 'header')
  ])
  assert.equal(next.bindings.id.path, 'usuarios.0.id')
  assert.deepEqual(next.bindings['X-Activo'].path, ['meta.datos', 'activo'])
  assert.equal(target.bindings, undefined)
  assert.throws(() => previewRequest(flow(next), next, new Map()), /Prueba antes/)
  for (const id of [0, 73]) {
    const data = {usuarios: [{id, ciudad: 'A&B + Lima'}], 'meta.datos': {activo: false}}
    const payload = previewRequest(flow(next), next, samples(data))
    assert.equal(payload.url, 'https://example.org/usuarios/' + id + '?ciudad=A%26B%20%2B%20Lima')
    assert.deepEqual(payload.headers, [['X-Activo', 'false']])
    assert.equal(JSON.stringify(next).includes('Lima'), false)
  }
  assert.throws(() => previewRequest(flow(next), next, samples({usuarios: []})), /usuarios.0.id/)
})
test('mantiene cabeceras y parámetros existentes y rechaza asignaciones ambiguas', () => {
  const n = {...target, url: 'https://example.org/?pagina=1#datos', headers: '{"X-Id":"7"}'}
  assert.throws(() => bindFields(source, n, [item('x-id', ['id'], 'header')]), /cabecera/)
  assert.throws(() => bindFields(source, n, [item('pagina', ['id'], 'query')]), /parámetro/)
  assert.throws(() => bindFields(source, target, [item('id', ['a']), item('id', ['b'])]), /distinta/)
  const next = bindFields(source, n, [item('cliente', ['id'], 'query')])
  assert.equal(next.url, 'https://example.org/?pagina=1&cliente={{cliente}}#datos')
})
test('vincula una propiedad JSON a la variable de un paso Bash sin insertar código', () => {
  const n = bindFields(source, {id: 'b', type: 'bash', command: 'printf "%s" "$CUYMAN_VAR_usuario"'}, [
    item('usuario', ['nombre'])
  ])
  const {needs, missing} = dependencies(flow(n)).get('b')
  assert.deepEqual(missing, [])
  assert.equal(resolveInputs(needs, samples({nombre: '$(printf texto)'})).usuario, '$(printf texto)')
  assert.equal(n.command, 'printf "%s" "$CUYMAN_VAR_usuario"')
})
