import {test} from 'node:test'
import assert from 'node:assert/strict'
import {shareFlow} from '../flow-share.js'
import {validateFlow} from '../workflows.js'
import {asObject, readableNode, storedNode} from '../public/flow-format.js'
const send = flow => shareFlow({action: 'exportFlow', flow})
const receive = document => shareFlow({action: 'importFlow', document})
function example() {
  const http = {type: 'http', method: 'GET', headers: '{}', body: '', x: -23987, y: 97000, name: 'Usuarios'}
  return {
    name: 'Flujo',
    id: 'privado',
    entry: 'a',
    timeout: 30,
    mac: true,
    events: ['dato-privado'],
    pending: ['dato-privado'],
    nodes: [
      {...http, id: 'a', success: 'b', error: 'c', url: 'https://example.test/list', collectionId: 'privado'},
      {
        ...http,
        id: 'b',
        url: 'https://example.test/{{id}}',
        threshold: 125,
        slowAsError: true,
        recordBody: false,
        bindings: {id: {from: 'a', field: 'json', path: ['users', '0', 'id'], encodeQuery: true}},
        forEach: {from: 'a', path: ['users'], limit: 45, concurrency: 4, retries: 3, retryDelayMs: 1500}
      },
      {name: 'Aviso', id: 'c', type: 'bash', command: 'printf "%s" "$CUYMAN_PREVIOUS_STATUS"', cwd: '', x: 0, y: -50}
    ]
  }
}
test('un flujo manual conserva pasos, posiciones, conexiones y listas, sin historial ni horario', () => {
  const f = example()
  const {document, missing} = send(f)
  assert.deepEqual(missing, [])
  assert.doesNotMatch(JSON.stringify(document), /privado|cron|enabled|schedule/)
  const {draft} = receive(document)
  assert.notEqual(draft.id, f.id)
  assert.notEqual(receive(document).draft.id, draft.id)
  assert.equal(draft.enabled, false)
  assert.equal(draft.mac, false)
  assert.deepEqual(draft.nodes[1], f.nodes[1])
  assert.deepEqual(draft.nodes[2], f.nodes[2])
  assert.equal(draft.nodes[0].error, 'c')
  validateFlow(draft)
})
test('un horario compartido nunca se activa al importar', () => {
  const f = {...example(), enabled: true, cron: '30 7 * * *', zone: 'America/Lima'}
  const {document} = send(f)
  assert.equal(document.schedule.cron, f.cron)
  document.flow.enabled = true
  const {draft} = receive(document)
  assert.equal(draft.cron, f.cron)
  assert.equal(draft.zone, f.zone)
  assert.equal(draft.enabled, false)
  assert.equal(f.enabled, true)
})
test('se eliminan valores privados y se conservan las referencias entre pasos', () => {
  const f = example(),
    node = f.nodes[0]
  Object.assign(node, {
    url: 'https://privado:privado@example.test/list?api_key=privado&limit=5',
    method: 'POST',
    headers: JSON.stringify({Authorization: 'Bearer privado', Cookie: 'privado', 'X-Token': '{{token}}'}),
    body: JSON.stringify({password: 'privado', user: '{{name}}'}),
    bindings: {token: {value: 'privado'}, name: {value: 'privado', label: 'privado'}}
  })
  const {document, missing} = send(f)
  assert.doesNotMatch(JSON.stringify(document), /privado/)
  assert.match(node.headers, /privado/)
  assert.equal(missing.length, 6)
  const {draft} = receive(document)
  assert.deepEqual(draft.nodes[0], storedNode(document.flow.nodes[0]))
  assert.deepEqual(draft.nodes[1].bindings, f.nodes[1].bindings)
})
test('se rechazan formatos, destinos, ciclos y rutas JSON inválidas', () => {
  const {document} = send(example())
  assert.throws(() => receive({...document, version: 2}), /versión/)
  assert.throws(() => receive({flows: [example()]}), /Selecciona/)
  const b = document.flow.nodes[1]
  b.error = 'missing'
  assert.throws(() => receive(document), /destino/)
  b.error = 'a'
  assert.throws(() => receive(document), /ciclo/)
  b.error = ''
  b.bindings.id.path = {invalid: true}
  assert.throws(() => receive(document), /Ruta JSON/)
})
test('el archivo guarda cabeceras y cuerpos JSON como objetos legibles', () => {
  const f = example()
  Object.assign(f.nodes[0], {
    method: 'POST',
    headers: JSON.stringify({'Content-Type': 'application/json', Authorization: 'Bearer privado'}),
    body: '{"items": [2], "nota": "{{nota}}"}'
  })
  const {document} = send(f)
  const node = document.flow.nodes[0]
  assert.deepEqual(node.headers, {'Content-Type': 'application/json', Authorization: 'Bearer {{local_Authorization}}'})
  assert.deepEqual(node.body, {items: [2], nota: '{{nota}}'})
  assert.deepEqual(document.flow.nodes[1].headers, {})
  assert.match(JSON.stringify(document, null, 2), /\n {8}"headers": \{\n {10}"Content-Type": "application\/json",/)
  const {draft} = receive(document)
  assert.equal(typeof draft.nodes[0].headers, 'string')
  assert.deepEqual(JSON.parse(draft.nodes[0].headers), node.headers)
  assert.deepEqual(JSON.parse(draft.nodes[0].body), node.body)
  validateFlow(draft)
})
test('se importan igual los archivos con cabeceras como texto y como objeto', () => {
  const f = example()
  f.nodes[0].headers = JSON.stringify({Accept: 'application/json'})
  const {document} = send(f)
  const old = structuredClone(document)
  for (const n of old.flow.nodes) Object.assign(n, storedNode(n))
  assert.equal(typeof old.flow.nodes[0].headers, 'string')
  const a = receive(document).draft,
    b = receive(old).draft
  assert.deepEqual(a.nodes, b.nodes)
})
test('un cuerpo que JSON.parse alteraría se comparte como texto', () => {
  for (const body of [
    '{"id": 12345678901234567890}',
    '{"a": 1, "a": 2}',
    '{"precio": 1.0}',
    '{"id": {{id}}}',
    'nombre=Ana',
    '"texto"'
  ])
    assert.equal(asObject(body), body)
  assert.deepEqual(asObject('{\n  "a": [1, {"b": "x y"}]\n}'), {a: [1, {b: 'x y'}]})
  assert.deepEqual(readableNode({type: 'bash', command: 'ls'}), {type: 'bash', command: 'ls'})
  assert.equal(storedNode(null), null)
})
