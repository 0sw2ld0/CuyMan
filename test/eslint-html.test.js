import test from 'node:test'
import {RuleTester} from 'eslint'
import htmlRules from '../tools/eslint-html.js'

RuleTester.describe = (name, fn) => fn()
RuleTester.it = (name, fn) => fn()
RuleTester.itOnly = RuleTester.it

test('la regla exige html`…` para el marcado de la interfaz', () => {
  new RuleTester({languageOptions: {ecmaVersion: 'latest', sourceType: 'module'}}).run(
    'html-template',
    htmlRules.rules['html-template'],
    {
      valid: [
        'el.innerHTML = html`<b>${name}</b>`',
        'el.innerHTML = joinHtml(items)',
        "el.innerHTML = ''",
        'el.innerHTML = cond ? html`<i></i>` : icon("x")',
        'el.textContent = `${a} · ${b}`',
        "const selector = '#wfCanvas .wfNode'",
        "box.insertAdjacentHTML('beforeend', html`<p>${text}</p>`)"
      ],
      invalid: [
        {code: 'el.innerHTML = `<b>${name}</b>`', errors: 2},
        {code: "el.innerHTML = '<b>' + name + '</b>'", errors: 3},
        {code: 'const row = `<tr><td>${value}</td></tr>`', errors: 1},
        {code: "dialog('Título', '<p>Hola</p>')", errors: 1},
        {code: 'el.innerHTML = icon("x") + name', errors: 1},
        {code: "box.insertAdjacentHTML('beforeend', '<p>' + text)", errors: 2}
      ]
    }
  )
})
