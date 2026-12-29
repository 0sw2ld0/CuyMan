// Un espacio de trabajo viaja en un archivo y se reconstruye en otra copia de CuyMan.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {shareFlow} from '../flow-share.js'
import {linkStep, outdated, sourceOf, syncRequests} from '../public/flow-requests.js'
import {pair, request, responseExample} from '../public/model.js'
import {exportWorkspace, freeName, mergeWorkspace, readWorkspace, relinkFlow} from '../public/workspace.js'
import {validateFlow} from '../workflows.js'

function source() {
  const token = request('Token', 'POST', '{{baseUrl}}/token?api_key=clave-url&lang=es')
  Object.assign(token, {
    format: 'JSON',
    body: '{"user":"ana","password":"clave-cuerpo"}',
    headers: [pair('X-Api-Key', 'clave-cabecera'), pair('Accept', 'application/json'), pair('X-Token', '{{token}}')],
    events: [{listen: 'test', code: "pm.environment.set('token', pm.response.json().access_token)"}]
  })
  token.examples = [
    responseExample('200 OK', token, {
      ...{status: 200, reason: 'OK', headers: [['Content-Type', 'application/json']], json: true},
      text: '{"access_token":"clave-ejemplo","id":7}'
    })
  ]
  const orders = request('Pedidos', 'GET', '{{baseUrl}}/pedidos')
  Object.assign(orders, {auth: {type: 'inherit'}, folders: ['Ventas'], folderKeys: ['ventas']})
  const c = {
    id: 'c1',
    name: 'Tienda',
    vars: [pair('canal', 'web'), pair('clientSecret', 'clave-coleccion')],
    auth: {type: 'bearer', secret: '{{token}}'},
    // El árbol muestra la carpeta primero, aunque la lista interna tenga otro orden.
    layout: [{key: 'ventas', name: 'Ventas', items: [orders.id]}, token.id],
    items: [token, orders],
    trusted: true
  }
  const env = {id: 'e1', name: 'QA', vars: [pair('baseUrl', 'https://qa.ejemplo.com'), pair('token', 'clave-entorno')]}
  Object.assign(env.vars[0], {type: 'default'})
  env.vars.push({...pair('pin', 'clave-secreta'), type: 'secret'})
  const db = {
    collections: [c],
    envs: [env],
    envId: 'e1',
    globals: [pair('region', 'pe'), pair('apiKey', 'clave-global')]
  }
  const nodes = [token, orders].map((r, i) => {
    const n = {id: 'n' + i, type: 'http', x: 300 * i, y: 0, success: '', error: ''}
    linkStep(n, r, c, db, true)
    return n
  })
  nodes[0].success = 'n1'
  const flow = {
    id: 'f1',
    name: 'Compra',
    entry: 'n0',
    nodes,
    timeout: 20,
    enabled: true,
    cron: '0 9 * * *',
    zone: 'UTC'
  }
  syncRequests(flow, db)
  return {db, flow, document: shareFlow({action: 'exportFlow', flow}).document}
}
const pack = ({db, flow, document}, options) =>
  exportWorkspace({
    ...{name: 'Equipo', collections: db.collections, envs: db.envs, globals: db.globals},
    ...{flows: [{flow, document}], secrets: false, ...options}
  })
const mine = () => ({
  collections: [{id: 'x', name: 'Tienda', items: [], vars: []}],
  envs: [{id: 'y', name: 'QA', vars: [pair('baseUrl', 'http://mio')]}],
  envId: 'y',
  globals: [pair('region', 'mia')]
})

test('sin credenciales por defecto, y sin cambiar los datos de quien comparte', () => {
  const data = source()
  const copy = structuredClone(data.db)
  const {document, hidden} = pack(data)
  const text = JSON.stringify(document)
  assert.doesNotMatch(text, /clave-/)
  assert.deepEqual(data.db, copy)
  // Dice dónde había un valor, nunca cuál.
  for (const place of [
    'QA · token',
    'QA · pin',
    'Globales · apiKey',
    'Tienda · clientSecret',
    'Tienda / Token · password'
  ])
    assert.ok(hidden.includes(place), place + ' en ' + hidden)
  assert.doesNotMatch(hidden.join(), /clave-/)
  assert.match(text, /qa\.ejemplo\.com/)
  assert.match(text, /\{\{token\}\}/)
  assert.doesNotMatch(text, /"schedule"|"trusted"/)

  const all = JSON.stringify(pack(data, {secrets: true}).document)
  for (const value of ['clave-url', 'clave-cuerpo', 'clave-cabecera', 'clave-entorno', 'clave-global'])
    assert.ok(all.includes(value), value)
})

test('al importar se añade todo, con los flujos unidos a sus solicitudes y los scripts desactivados', () => {
  const data = source()
  const file = JSON.parse(JSON.stringify(pack(data).document))
  const received = readWorkspace(file)
  const db = mine()
  assert.deepEqual(mergeWorkspace(db, received), {globals: 1, kept: 1})
  assert.deepEqual(
    db.collections.map(c => c.name),
    ['Tienda', 'Tienda (2)']
  )
  assert.deepEqual(
    db.envs.map(e => e.name),
    ['QA', 'QA (2)']
  )
  assert.equal(db.envs[0].vars[0].value, 'http://mio')
  assert.equal(db.globals.find(v => v.key === 'region').value, 'mia')
  const c = db.collections[1]
  assert.ok(c.imported && !c.trusted)

  const [step] = received.flows
  const {draft} = shareFlow({action: 'importFlow', document: step.document})
  relinkFlow(draft, step, received, db)
  assert.deepEqual(
    draft.nodes.map(n => [n.name, sourceOf(n, db)?.r.name, n.request.scripts, outdated(n, db)]),
    [
      ['Token', 'Token', false, false],
      ['Pedidos', 'Pedidos', false, false]
    ]
  )
  assert.equal(draft.scope.environment.name, 'QA (2)')
  assert.equal(draft.scope.environment.id, db.envs[1].id)
  assert.equal(draft.enabled, false)
  validateFlow(draft)
})

test('un flujo importado sin su colección conserva su copia, y los archivos inválidos se rechazan', () => {
  const file = pack(source()).document
  const received = readWorkspace(file)
  const db = mine()
  const [step] = received.flows
  const {draft} = shareFlow({action: 'importFlow', document: step.document})
  relinkFlow(draft, step, {collections: [undefined], envs: [undefined]}, db)
  assert.equal(sourceOf(draft.nodes[0], db), undefined)
  assert.match(draft.nodes[0].url, /baseUrl/)
  validateFlow(draft)

  assert.throws(() => readWorkspace({...file, version: 2}), /más nueva/)
  assert.throws(() => readWorkspace({...file, collections: {}}), /no válido/)
  assert.throws(() => readWorkspace({...file, flows: [{}]}), /no válido/)
  assert.throws(() => readWorkspace({...file, environments: Array(51).fill({name: 'x', values: []})}), /no válido/)
  assert.equal(freeName('A', ['A', 'A (2)']), 'A (3)')
})
