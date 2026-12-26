import {test} from 'node:test'
import assert from 'node:assert/strict'
import {newAuth} from '../public/auth.js'
import {exportCollection, importCollection, request, responseExample, scriptGroups} from '../public/model.js'
import {
  addFolder,
  arrange,
  folderList,
  orderedItems,
  outline,
  parentOf,
  place,
  removeFolder,
  renameFolder,
  step
} from '../public/tree.js'

const item = (name, id = name) => ({...request(name, 'GET', 'https://x.pe/' + name), id})
const shape = nodes => nodes.map(n => (n.r ? n.r.name : {[n.name]: shape(n.items)}))
const make = () => {
  const c = {id: 'c', name: 'C', items: ['a', 'b', 'd'].map(name => item(name))}
  const f = addFolder(c, 'F')
  const g = addFolder(c, 'G', f)
  place(c, 'b', {parent: g})
  return {c, f, g}
}

test('una colección anterior, sin árbol guardado, se agrupa como antes', () => {
  const c = {
    items: [
      {...item('a'), folders: ['F']},
      item('b'),
      {...item('d'), folders: ['F', 'G']},
      {...item('e'), folders: ['F'], folderKeys: ['otra']}
    ]
  }
  assert.deepEqual(shape(outline(c)), [{F: ['a', {G: ['d']}]}, 'b', {F: ['e']}])
  arrange(c)
  assert.deepEqual(
    c.items.map(r => r.name),
    ['a', 'd', 'b', 'e']
  )
  assert.deepEqual(shape(outline(c)), [{F: ['a', {G: ['d']}]}, 'b', {F: ['e']}])
})

test('crear, mover, ordenar y renombrar mantiene las carpetas de cada solicitud', () => {
  const {c, f, g} = make()
  assert.deepEqual(shape(outline(c)), ['a', 'd', {F: [{G: ['b']}]}])
  assert.deepEqual(c.items.find(r => r.id === 'b').folders, ['F', 'G'])
  assert.deepEqual(
    folderList(c).map(({path, nested, requests}) => [path, nested.length, requests.length]),
    [
      ['F', 2, 1],
      ['F / G', 1, 1]
    ]
  )
  assert.ok(place(c, f, {before: 'a'}))
  assert.ok(place(c, 'd', {parent: f, before: g}))
  assert.deepEqual(shape(outline(c)), [{F: ['d', {G: ['b']}]}, 'a'])
  assert.deepEqual(
    orderedItems(c).map(r => r.id),
    ['d', 'b', 'a']
  )
  assert.equal(parentOf(c, 'd'), f)
  renameFolder(c, f, 'Final')
  assert.deepEqual(c.items[1].folders, ['Final', 'G'])
  assert.ok(step(c, 'a', -1))
  assert.equal(step(c, 'a', -1), false)
  assert.deepEqual(shape(outline(c))[0], 'a')
  // Una carpeta no cabe dentro de sí misma ni de una subcarpeta.
  assert.equal(place(c, f, {parent: g}), false)
  assert.equal(place(c, f, {parent: f}), false)
  assert.equal(place(c, 'no existe', {}), false)
})

test('eliminar una carpeta quita sus solicitudes, subcarpetas, scripts y autorización', () => {
  const {c, f, g} = make()
  c.folderAuth = {[g]: newAuth('bearer'), otra: newAuth('basic')}
  c.folderEvents = {[f]: [{listen: 'test', code: '1'}]}
  assert.equal(
    scriptGroups(
      c.items.find(r => r.id === 'b'),
      c
    )[1].events.length,
    1
  )
  assert.deepEqual(removeFolder(c, f), ['b'])
  assert.deepEqual(shape(outline(c)), ['a', 'd'])
  assert.deepEqual(Object.keys(c.folderAuth), ['otra'])
  assert.deepEqual(c.folderEvents, {})
})

test('Postman conserva carpetas vacías, el orden mezclado y los ejemplos de respuesta', () => {
  const example = {
    name: 'Con datos',
    originalRequest: {method: 'GET', url: 'https://x.pe'},
    status: 'OK',
    code: 200,
    _postman_previewlanguage: 'json',
    header: [{key: 'X-A', value: '1'}],
    cookie: [],
    body: '{"a":1}'
  }
  const source = {
    info: {name: 'Orden'},
    item: [
      {name: 'uno', request: {method: 'GET', url: 'https://x.pe/1'}, response: [example, {name: 'incompleto'}]},
      {name: 'Vacía', item: []},
      {name: 'F', item: [{name: 'Dentro', item: [{name: 'dos', request: {method: 'GET', url: 'https://x.pe/2'}}]}]},
      {name: 'tres', request: {method: 'GET', url: 'https://x.pe/3'}}
    ]
  }
  const {collection: c} = importCollection(source)
  assert.deepEqual(shape(outline(c)), ['uno', {Vacía: []}, {F: [{Dentro: ['dos']}]}, 'tres'])
  const out = JSON.parse(JSON.stringify(exportCollection(c)))
  assert.deepEqual(
    out.item.map(i => i.name),
    ['uno', 'Vacía', 'F', 'tres']
  )
  assert.deepEqual(out.item[1].item, [])
  assert.deepEqual(out.item[0].response, [example])

  const r = {...item('x'), auth: {...newAuth('bearer'), secret: 'visible'}}
  const headers = [
    ['Content-Type', 'application/json'],
    ['Set-Cookie', 'sesion=1']
  ]
  const saved = responseExample('Bien', r, {status: 200, reason: 'OK', headers, text: '[]', json: true})
  assert.equal(saved.code, 200)
  assert.deepEqual(saved.header, [{key: 'Content-Type', value: 'application/json'}])
  assert.ok(!JSON.stringify(saved).includes('visible'))
})
