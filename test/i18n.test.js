import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, readdirSync} from 'node:fs'
import {t, setLanguage, translateMessage, resolveLanguage} from '../public/i18n.js'
import {en as app} from '../public/en-app.js'
import {en as flows} from '../public/en-flows.js'
import {en as tools} from '../public/en-tools.js'
import {en as server} from '../public/en-server.js'

const english = {...app, ...flows, ...tools, ...server}
const root = new URL('..', import.meta.url)
const sources = [
  ...readdirSync(new URL('public/', root))
    .filter(f => f.endsWith('.js') && !/^en-|^i18n/.test(f))
    .map(f => 'public/' + f),
  ...readdirSync(root).filter(f => f.endsWith('.js') && !f.endsWith('.config.js'))
]
// Claves escritas como literal en t('…'), t("…") o t(`…`) sin ${…} dentro.
const KEY = /\bt\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\$]|\\.)*)`)/g
const unescape = text => text.replace(/\\(.)/g, (m, c) => ({n: '\n', t: '\t'})[c] ?? c)
// Plurales: t(n === 1 ? '…' : '…', …). Comprueba las dos ramas.
const TERNARY = /\bt\(\s*[^'"`()?]+\?\s*'((?:[^'\\\n]|\\.)*)'\s*:\s*'((?:[^'\\\n]|\\.)*)'/g

test('cada texto que pasa por t() tiene traducción al inglés', () => {
  const missing = []
  for (const file of sources) {
    const code = readFileSync(new URL(file, root), 'utf8')
    for (const match of code.matchAll(KEY)) {
      const key = unescape(match[1] ?? match[2] ?? match[3])
      if (!(key in english)) missing.push(`${file}: ${key}`)
    }
    for (const match of code.matchAll(TERNARY)) {
      for (const key of [match[1], match[2]].map(unescape)) if (!(key in english)) missing.push(`${file}: ${key}`)
    }
  }
  assert.deepEqual(missing, [])
})

test('una misma clave tiene la misma traducción en todos los diccionarios', () => {
  const seen = new Map()
  const clashes = []
  for (const dictionary of [app, flows, tools, server])
    for (const [key, value] of Object.entries(dictionary)) {
      if (seen.has(key) && seen.get(key) !== value) clashes.push(`${key}: ${seen.get(key)} / ${value}`)
      seen.set(key, value)
    }
  assert.deepEqual(clashes, [])
})

test('las traducciones conservan las mismas variables que el texto en español', () => {
  const vars = text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
  const wrong = Object.entries(english).filter(([es, target]) => vars(es).join() !== vars(target).join())
  assert.deepEqual(wrong, [])
})

test('t() traduce, rellena variables y vuelve al español sin traducción', () => {
  setLanguage('en')
  try {
    const [es, target] = Object.entries(english).find(([key]) => !/\{/.test(key)) ?? ['Guardar', 'Guardar']
    assert.equal(t(es), target)
    assert.equal(t('Texto que no existe {x}', {x: 1}), 'Texto que no existe 1')
    const templated = Object.entries(english).find(([key]) => /\{\w+\}/.test(key))
    if (templated) {
      const filled = templated[0].replace(/\{(\w+)\}/g, '42')
      assert.equal(translateMessage(filled), templated[1].replace(/\{(\w+)\}/g, '42'))
    }
  } finally {
    setLanguage('es')
  }
  assert.equal(t('Guardar'), 'Guardar')
})

test('el idioma automático sigue al sistema', () => {
  assert.equal(resolveLanguage('auto', ['es-PE', 'en']), 'es')
  assert.equal(resolveLanguage('auto', ['en-US']), 'en')
  assert.equal(resolveLanguage('auto', ['fr-FR']), 'en')
  assert.equal(resolveLanguage('es', ['en-US']), 'es')
  assert.equal(resolveLanguage(undefined, []), 'es')
})
