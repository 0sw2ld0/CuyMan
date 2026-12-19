import test from 'node:test'
import assert from 'node:assert/strict'
import {journal, draftStore} from '../public/flow-edit.js'
import {importCurl} from '../public/curl-import.js'
import {releaseInfo} from '../updates.js'

test('deshacer agrupa edición de texto, recupera la selección y descarta ramas de rehacer', () => {
  const h = journal({name: 'original'}, 'a')
  h.record({name: 'n'}, 'a', 'field')
  h.record({name: 'nuevo'}, 'a', 'field')
  h.record({name: 'nuevo', nodes: [1]}, 'b')
  assert.equal(h.move(-1).flow.name, 'nuevo')
  assert.equal(h.move(-1).flow.name, 'original')
  assert.equal(h.undo, false)
  assert.equal(h.move(1).selection, 'a')
  assert.equal(h.move(1).selection, 'b')
  h.move(-1)
  h.record({name: 'otro'}, 'c')
  assert.equal(h.redo, false)
  for (let i = 0; i < 100; i++) h.record({i}, 'd')
  let count = 0
  while (h.move(-1)) count++
  assert.equal(count, 59)
})

test('los borradores permanecen separados, se descartan individualmente y avisan ante falta de espacio', t => {
  const store = {
    setItem(k, v) {
      this[k] = v
    },
    getItem(k) {
      return this[k]
    },
    removeItem(k) {
      delete this[k]
    }
  }
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: store})
  t.after(() =>
    descriptor ? Object.defineProperty(globalThis, 'localStorage', descriptor) : delete globalThis.localStorage
  )
  const warnings = []
  const drafts = prefix => draftStore(prefix, msg => warnings.push(msg))
  drafts('http').put('1', {name: 'HTTP'})
  drafts('flow').put('1', {name: 'Flujo'})
  drafts('flow').remove('1')
  assert.equal(drafts('http').list()[0].name, 'HTTP')
  assert.deepEqual(drafts('flow').list(), [])
  store.setItem = () => {
    throw Error()
  }
  assert.equal(drafts('flow').put('1', {}), false)
  assert.equal(warnings.length, 1)
})

test('cURL multilínea con variables, método, JSON, autorización y parámetros', () => {
  const {r} = importCurl(
    "curl 'https://example.test/a?b=c&d=e' \\\n -XPUT -H 'Authorization: Bearer {{token}}' --json '{\"x\":\"a b\"}'"
  )
  assert.equal(r.method, 'PUT')
  assert.equal(r.url, 'https://example.test/a?b=c&d=e')
  assert.equal(r.format, 'JSON')
  assert.equal(r.auth.secret, '{{token}}')
  assert.equal(JSON.parse(r.body).x, 'a b')
  assert.equal(
    importCurl("curl -G --data-urlencode 'q=dos palabras' https://example.test").r.url,
    'https://example.test?q=dos%20palabras'
  )
})
test('cURL no ejecuta órdenes ni carga archivos locales', () => {
  const {r, notes} = importCurl("curl -Ffile=@demo.txt -F 'name=Ana' https://example.test")
  assert.equal(r.format, 'form-data')
  assert.equal(r.parts[0].type, 'file')
  assert.equal(notes.length, 1)
  for (const option of [
    '-d @demo',
    '-H "$(example)"',
    '; ls',
    '-K archivo',
    '--unsupported val',
    'https://other.test'
  ]) {
    assert.throws(() => importCurl('curl https://example.test ' + option))
  }
})
test('actualizaciones estables, comparación numérica y descarga limitada al DMG del proyecto', () => {
  const release = {
    tag_name: 'v0.13.0',
    assets: [{name: 'CuyMan.dmg', state: 'uploaded', browser_download_url: 'https://example.test'}]
  }
  assert.equal(releaseInfo(release, '0.9.0').available, true)
  assert.equal(releaseInfo(release, '0.13.0').available, false)
  assert.equal(releaseInfo(release, '0.14.0').available, false)
  assert.equal(releaseInfo(release).download, 'https://github.com/0sw2ld0/CuyMan/releases/download/v0.13.0/CuyMan.dmg')
  assert.equal(releaseInfo({...release, assets: []}).download, null)
  assert.throws(() => releaseInfo({...release, prerelease: true}))
  assert.throws(() => releaseInfo({tag_name: 'v1.0.0/../evil'}))
})
