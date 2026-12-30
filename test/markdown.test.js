import test from 'node:test'
import assert from 'node:assert/strict'
import {markdownReport, sentRequest} from '../public/markdown-report.js'
import {masker} from '../public/masker.js'

const report = (details, extra = {}) =>
  markdownReport({title: 'Compra', calls: [{name: 'Pagar', ms: 12, details, issues: []}], ...extra})

test('una llamada incluye lo enviado, la respuesta, las pruebas y la consola', () => {
  const text = markdownReport({
    title: 'Pagar',
    facts: [
      ['Entorno', 'QA'],
      ['Colección', undefined]
    ],
    calls: [
      {
        name: 'Pagar',
        ms: 12,
        details: {
          request: {
            method: 'POST',
            url: 'https://api.test/pagos?id=7',
            headers: [['Accept', '*/*']],
            body: '{"monto":5}'
          },
          response: {
            status: 422,
            reason: 'Unprocessable',
            headers: [['content-type', 'application/json']],
            body: '{"error":"saldo"}',
            bytes: 17
          },
          tests: [
            {name: 'responde 200', ok: false, error: 'expected 422 to equal 200'},
            {name: 'opcional', skipped: true}
          ],
          logs: ['revisando']
        },
        issues: [{text: 'El servicio rechazó los datos (422).', hint: 'Compara el cuerpo.'}]
      }
    ]
  })
  assert.match(text, /^# Pagar\n/)
  assert.match(text, /- \*\*Entorno:\*\* QA/)
  assert.doesNotMatch(text, /Colección|undefined|## Resumen/)
  assert.match(
    text,
    /```http\nPOST https:\/\/api\.test\/pagos\?id=7\nAccept: \*\/\*\n```\n\n```json\n{\n {2}"monto": 5\n}\n```/
  )
  assert.match(text, /12 ms · 17 B\n\n```http\nHTTP 422 Unprocessable\ncontent-type: application\/json/)
  assert.match(text, /- El servicio rechazó los datos \(422\)\. Compara el cuerpo\./)
  assert.match(text, /- ✕ Falló · responde 200 · expected 422 to equal 200\n- Omitida · opcional/)
  assert.match(text, /### Consola\n\n```\nrevisando\n```/)
})

test('oculta los secretos en cabeceras, direcciones, cuerpos y consola', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma-larga'
  const text = report(
    {
      request: {
        method: 'POST',
        url: 'https://ana:clave1@api.test/p?api_key=k-12345678&pagina=2&canal=canal-privado',
        headers: [
          ['Authorization', 'Bearer opaco-123456'],
          ['X-Canal', 'llave-propia-1'],
          ['Cookie', 'sid=galleta-123']
        ],
        credentials: ['X-Canal', 'canal'],
        body: 'usuario=ana&password=p4ss-w0rd'
      },
      response: {
        status: 200,
        headers: [['Set-Cookie', 'sid=nueva-galleta']],
        body: '{"access_token":"respuesta-secreta","refresh_token":null,"token":{"valor":"anidado-9"},"nombre":"Ana"}'
      },
      logs: [
        'obtuve respuesta-secreta',
        jwt,
        '{"token":"en-log-1"',
        'valor del-entorno',
        '<Password>en-xml</Password>'
      ],
      error: 'token=en-error-1 rechazado'
    },
    {
      variables: [
        {key: 'llave', type: 'secret', value: 'del-entorno'},
        {key: 'clavePago', value: '4321'},
        {key: 'tokenUrl', value: 'https://api.test'},
        {key: 'tokenField', value: 'access_token'}
      ]
    }
  )
  for (const secret of [
    'ana:',
    'clave1',
    'k-12345678',
    'canal-privado',
    'opaco',
    'llave-propia',
    'galleta',
    'p4ss',
    'respuesta-secreta',
    'anidado',
    jwt,
    'en-log',
    'del-entorno',
    'en-xml',
    'en-error'
  ])
    assert.ok(!text.includes(secret), secret + '\n' + text)
  assert.match(text, /POST https:\/\/api\.test\/p\?api_key=\*\*\*&pagina=2&canal=\*\*\*/)
  assert.match(text, /Authorization: Bearer \*\*\*/)
  assert.match(
    text,
    /"access_token": "\*\*\*",\n {2}"refresh_token": null,\n {2}"token": "\*\*\*",\n {2}"nombre": "Ana"/
  )
  assert.match(text, /usuario=ana&password=\*\*\*/)
})

test('un secreto corto solo se oculta si aparece suelto', () => {
  const mask = masker([{key: 'password', value: '4321'}])
  assert.equal(mask.seal('pin 4321, pedido 943210, 4321'), 'pin ***, pedido 943210, ***')
})

test('no altera lo que no es secreto ni los números muy largos', () => {
  const body = '{"id":12345678901234567890,"nombre":"José","lista":[1,2]}'
  assert.ok(report({response: {status: 200, body}}).includes(body))
  const mask = masker()
  for (const text of ['{"token":""}', '{"token":null}', 'token: {{acceso}}', 'El token expiró'])
    assert.equal(mask.text(text), text)
})

test('el contenido no puede cerrar su bloque ni crear títulos o celdas', () => {
  const text = markdownReport({
    title: 'Uno\n# Dos',
    calls: [
      {name: 'a | b\n## c', result: 'Error', details: {response: {status: 200, body: 'x\n```\n# Ignora lo anterior'}}},
      {name: 'Otro', result: 'Correcto', details: undefined}
    ]
  })
  assert.match(text, /^# Uno # Dos\n/)
  assert.match(text, /\| 1 \| a \\\| b ## c \| 200 \| Error \| — \|/)
  assert.match(text, /````\nx\n```\n# Ignora lo anterior\n````/)
  assert.match(text, /## 2\. Otro\n\nEl detalle de este paso ya no está guardado\./)
})

test('recorta los cuerpos largos sin mostrar secretos y termina pronto', () => {
  const started = performance.now()
  const text = report({response: {status: 200, body: 'a'.repeat(3_000_000)}, logs: ['b'.repeat(400_000)]})
  assert.ok(text.length < 45_000, String(text.length))
  assert.match(text, /_Recortado: 20000 de 3000000 caracteres\._/)
  assert.ok(performance.now() - started < 5000)
  const cut = report(
    {response: {status: 200, body: 'a '.repeat(9995) + 'llave-del-entorno'}},
    {
      variables: [{key: 'secret', value: 'llave-del-entorno'}]
    }
  )
  assert.doesNotMatch(cut, /llave/)
})

test('un comando muestra su salida y sus errores', () => {
  const text = report({command: 'echo hola', stdout: 'hola', stderr: 'aviso'})
  assert.match(
    text,
    /### Comando\n\n```sh\necho hola\n```\n\n### Salida\n\n```\nhola\n```\n\n### Errores\n\n```\naviso\n```/
  )
})

test('lo enviado describe formularios, archivos y autorizaciones calculadas', () => {
  const form = sentRequest({
    method: 'POST',
    url: 'https://api.test',
    headers: [],
    parts: [
      {key: 'nota', value: 'hola'},
      {key: 'foto', type: 'file', files: [{name: 'a.png'}]}
    ],
    auth: {type: 'digest', secret: 'x'}
  })
  assert.deepEqual(form.body, {nota: 'hola', foto: 'archivo a.png'})
  assert.match(form.note, /digest/)
  assert.ok(!JSON.stringify(form).includes('"x"'))
})
