import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHmac, pbkdf2Sync} from 'node:crypto'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {runScripts} from '../scripts.js'
import {runCollection, select} from '../client.js'
import {exportCollection, importCollection, scriptGroups} from '../public/model.js'

const run = (code, response) =>
  runScripts({
    scripts: [{code, label: 'Solicitud'}],
    phase: response ? 'test' : 'prerequest',
    scopes: {},
    request: {headers: [], body: ''},
    response
  })

test('pm usa variables, cabeceras, cuerpo, consola y QuickJS aislado', async () => {
  const out = await run(`
    pm.environment.set('id',42)
    pm.collectionVariables.set('c','test')
    pm.request.headers.upsert({key:'X-Id',value:pm.variables.replaceIn('{{id}}')})
    pm.request.body.update(JSON.stringify({id:pm.variables.get('id')}))
    console.log(typeof require, typeof process, typeof fetch, typeof document)
  `)
  assert.equal(out.error, undefined)
  assert.deepEqual(out.headers, [{key: 'X-Id', value: '42'}])
  assert.deepEqual(out.changes, [
    ['environment', 'id', '42'],
    ['collection', 'c', 'test']
  ])
  assert.equal(out.body, '{"id":42}')
  assert.equal(out.logs[0], 'undefined undefined undefined undefined')
})
test('pm.test distingue pruebas correctas, fallidas y omitidas', async () => {
  const result = await run(
    `
    pm.test('estado',()=>pm.response.to.have.status(200))
    pm.test('cabecera',()=>pm.response.to.have.header('content-type','application/json'))
    pm.test('valor',()=>pm.expect(pm.response.json()).to.deep.equal({n:4}))
    pm.test('fallo',()=>pm.expect(pm.response.code).to.equal(404))
    pm.test.skip('pendiente')
  `,
    {status: 200, text: '{"n":4}', headers: [{key: 'Content-Type', value: 'application/json'}]}
  )
  assert.deepEqual(
    result.tests.map(t => t.ok),
    [true, true, true, false, undefined]
  )
  assert.equal(result.tests[4].skipped, true)
})
test('interrumpe bucles sin bloquear el servidor', async () => {
  const out = await run('while(true){}')
  assert.match(out.error, /tiempo|interrupt/i)
})
test('mantiene la jerarquía de scripts de Postman al exportar', () => {
  const event = code => [{listen: 'test', script: {exec: [code]}}]
  const doc = {
    info: {name: 'API'},
    event: event('a()'),
    item: [
      {
        name: 'Grupo',
        event: event('b()'),
        item: [{name: 'GET', request: {method: 'GET', url: 'https://example.com'}, event: event('c()')}]
      }
    ]
  }
  const {collection} = importCollection(exportCollection(importCollection(doc).collection))
  assert.deepEqual(
    scriptGroups(collection.items[0], collection).flatMap(g => g.events.map(e => e.code)),
    ['a()', 'b()', 'c()']
  )
})

test('Chai 6 conserva las aserciones de Postman y los mensajes de error tras una espera', async () => {
  const result = await run(
    `
    pm.test('JSON',async()=>{
      await Promise.resolve()
      pm.response.to.have.jsonBody('data[0].id', 42)
      pm.expect(pm.response.json().data).to.be.an('array').with.lengthOf(1)
      pm.expect(pm.response.json()).to.have.nested.property('data[0].id').that.is.above(40)
      pm.expect('abc').to.match(/^a/)
      pm.expect(()=>JSON.parse('!')).to.throw(SyntaxError)
      chai.assert.deepEqual(pm.response.json().data, [{id:42}])
    })
    pm.test('mensaje',()=>pm.expect(42, 'id inesperado').to.equal(1))
    pm.test('continúa',()=>pm.response.to.have.statusCode(200))
  `,
    {status: 200, text: '{"data":[{"id":42}]}', headers: []}
  )
  assert.equal(result.error, undefined)
  assert.deepEqual(
    result.tests.map(t => t.ok),
    [true, false, true]
  )
  assert.match(result.tests[1].error, /AssertionError: id inesperado/)
})

test('los eventos de extensiones de Chai quedan dentro del módulo de QuickJS y de su fase', async () => {
  const out = await run(`
    const names=[]
    const onMethod=e=>names.push(e.name)
    chai.util.events.addEventListener('addMethod',onMethod)
    chai.Assertion.addMethod('esCuy',function(){pm.expect(this._obj).to.equal('cuy')})
    chai.util.events.removeEventListener('addMethod',onMethod)
    chai.Assertion.addMethod('otro',()=>{})
    pm.expect('cuy').to.esCuy()
    console.log(names, typeof Event, typeof EventTarget, typeof process, typeof require)
  `)
  assert.equal(out.error, undefined)
  assert.deepEqual(out.logs, ['["esCuy"] undefined undefined undefined undefined'])
  const next = await run(`console.log(typeof chai.Assertion.prototype.esCuy)`)
  assert.deepEqual(next.logs, ['undefined'])
})

// Script habitual en colecciones de Postman: utilidades sin declarar en la colección, usadas en las solicitudes.
const utils = `utils = {
  generateCodeVerifier: function(charsNumber) {
    return CryptoJS.lib.WordArray.random(charsNumber/2) + "";
  },
  generateCodeChallenge: function(codeVerifier) {
    var hashed = CryptoJS.SHA256(codeVerifier);
    return this.toBase64UrlEncoded(hashed);
  },
  toBase64UrlEncoded(plainText) {
    return plainText.toString(CryptoJS.enc.Base64).replace(/=/g, '').replace(/\\+/g, '-').replace(/\\//g, '_')
  }
}`
// Ejemplo del apéndice B de RFC 7636.
const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'

test('las variables sin declarar pasan de la colección a la solicitud y a la respuesta', async () => {
  const input = {phase: 'prerequest', scopes: {}, request: {headers: [], body: ''}}
  const before = await runScripts({
    ...input,
    scripts: [
      {code: utils, label: 'Colección'},
      {
        code: `
          const one = utils.generateCodeVerifier(64), two = utils.generateCodeVerifier(64)
          console.log(one.length, one !== two, utils.generateCodeChallenge('${verifier}'))
          var local = 1
          when = new Date(5); list = [1, undefined, {a: /x/gi, '__proto__x': -0}]; count = 0; hash = CryptoJS.SHA1
          loop = {ok: true}; loop.self = loop`,
        label: 'Solicitud'
      }
    ]
  })
  assert.equal(before.error, undefined)
  assert.deepEqual(before.logs, ['64 true ' + challenge])
  const after = await runScripts({
    ...input,
    phase: 'test',
    shared: before.shared,
    response: {status: 200, text: '', headers: []},
    scripts: [
      {
        code: `console.log(utils.generateCodeChallenge('${verifier}'), typeof local, when.getTime(), list, String(list[2].a), count, loop, typeof process)`,
        label: 'Solicitud'
      }
    ]
  })
  assert.equal(after.error, undefined)
  assert.deepEqual(after.logs, [
    challenge + ' undefined 5 [1,null,{"a":{},"__proto__x":0}] /x/gi 0 {"ok":true} undefined'
  ])
})

test('CryptoJS da los mismos resultados que Postman y solo se carga si se usa', async () => {
  const out = await run(`
    console.log(CryptoJS.MD5('cuy').toString())
    console.log(CryptoJS.HmacSHA256('hola', 'clave').toString(CryptoJS.enc.Base64))
    const secret = CryptoJS.AES.encrypt('cuyturo', 'clave').toString()
    console.log(CryptoJS.AES.decrypt(secret, 'clave').toString(CryptoJS.enc.Utf8))
    console.log(CryptoJS.PBKDF2('clave', 'sal').toString())
    console.log(typeof crypto, typeof window, typeof require)
  `)
  assert.equal(out.error, undefined)
  assert.deepEqual(out.logs, [
    '64acc363a14ea0104bfa2cefe4d5ffdd',
    createHmac('sha256', 'clave').update('hola').digest('base64'),
    'cuyturo',
    // CryptoJS 3, la versión de Postman, usa SHA-1 y una iteración si no se indica otra cosa.
    pbkdf2Sync('clave', 'sal', 1, 16, 'sha1').toString('hex'),
    'undefined undefined undefined'
  ])
  assert.deepEqual((await run('console.log(Object.keys(globalThis).length)')).logs, ['1'])
})

test('una colección de Postman reutiliza sus utilidades en cada solicitud', async t => {
  const server = createServer((req, res) => res.end(req.headers['x-reto'])).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const event = (listen, code) => ({listen, script: {exec: code.split('\n')}})
  const item = name => ({
    name,
    request: {method: 'GET', url: `http://127.0.0.1:${server.address().port}/`},
    event: [
      event(
        'prerequest',
        `var reto = utils.generateCodeChallenge('${verifier}')\npm.request.headers.upsert({key: 'X-Reto', value: reto})`
      ),
      event(
        'test',
        `pm.test('reto', () => pm.expect(pm.response.text()).to.equal(utils.generateCodeChallenge('${verifier}')))`
      )
    ]
  })
  const {collection} = select({
    info: {name: 'PKCE'},
    event: [event('prerequest', utils)],
    item: [item('A'), item('B')]
  })
  const reports = []
  await runCollection(collection, {scripts: true}, report => reports.push(report))
  assert.deepEqual(
    reports.map(report => [report.ok, report.error, report.tests.map(row => row.ok)]),
    [
      [true, undefined, [true]],
      [true, undefined, [true]]
    ]
  )
})
