import test from 'node:test'
import assert from 'node:assert/strict'
import {html, raw, escapeHtml, isSafe, joinHtml} from '../public/html.js'

test('html escapa los valores interpolados', () => {
  const name = '<img src=x onerror="alert(1)"> & \'co\''
  assert.equal(
    String(html`<b title="${name}">${name}</b>`),
    '<b title="&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;co&#39;">&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;co&#39;</b>'
  )
})

test('las plantillas anidadas, las listas y raw no se vuelven a escapar', () => {
  const items = ['a<b', 'c']
  const list = html`<ul>${items.map(i => html`<li>${i}</li>`)}</ul>`
  assert.equal(String(list), '<ul><li>a&lt;b</li><li>c</li></ul>')
  assert.equal(String(html`<p>${list}</p>`), '<p><ul><li>a&lt;b</li><li>c</li></ul></p>')
  assert.equal(String(html`${raw('<hr>')}`), '<hr>')
  assert.ok(isSafe(list))
  assert.equal(String(joinHtml([html`<i>1</i>`, 'x<y'], ', ')), '<i>1</i>, x&lt;y')
})

test('null, undefined y los booleanos no dejan texto, y los números sí', () => {
  assert.equal(String(html`[${null}${undefined}${false}${true}${0}${''}]`), '[0]')
})

test('escapeHtml conserva el texto normal y convierte los cinco caracteres especiales', () => {
  assert.equal(escapeHtml('Hola, mundo · ñ'), 'Hola, mundo · ñ')
  assert.equal(escapeHtml(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;')
  assert.equal(escapeHtml(null), '')
})

test('el modo de depuración avisa de marcado escapado por error', () => {
  const errors = []
  const original = console.error
  console.error = message => errors.push(message)
  globalThis.cuymanHtmlDebug = true
  try {
    html`${'<b>texto</b>'}${'ya &amp; escapado'}${'a < b'}${'<img src=x onerror=alert(1)>'}`
  } finally {
    delete globalThis.cuymanHtmlDebug
    console.error = original
  }
  assert.equal(errors.length, 2)
})
