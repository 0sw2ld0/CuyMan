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
    console.log(typeof module, typeof process, typeof fetch, typeof document)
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
test('muchos scripts a la vez no agotan su tiempo por esperar turno', async () => {
  const code = `cheerio.load('<b>x</b>'); xml2Json('<a>1</a>'); _.last([1]); require('moment')(); new (require('ajv'))()
    pm.test('listo', () => pm.expect(CryptoJS.SHA256('a').toString()).to.have.length(64))`
  const results = await Promise.all(Array.from({length: 12}, () => run(code)))
  assert.deepEqual(
    results.map(r => r.error ?? r.tests[0].ok),
    results.map(() => true)
  )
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
    console.log(names, typeof Event, typeof EventTarget, typeof process, typeof module)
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

test('CryptoJS da los mismos resultados que Postman', async () => {
  const out = await run(`
    console.log(CryptoJS.MD5('cuy').toString())
    console.log(CryptoJS.HmacSHA256('hola', 'clave').toString(CryptoJS.enc.Base64))
    const secret = CryptoJS.AES.encrypt('cuyturo', 'clave').toString()
    console.log(CryptoJS.AES.decrypt(secret, 'clave').toString(CryptoJS.enc.Utf8))
    console.log(CryptoJS.PBKDF2('clave', 'sal').toString())
    console.log(typeof crypto, typeof window, require('crypto-js') === CryptoJS)
  `)
  assert.equal(out.error, undefined)
  assert.deepEqual(out.logs, [
    '64acc363a14ea0104bfa2cefe4d5ffdd',
    createHmac('sha256', 'clave').update('hola').digest('base64'),
    'cuyturo',
    // CryptoJS 3, la versión de Postman, usa SHA-1 y una iteración si no se indica otra cosa.
    pbkdf2Sync('clave', 'sal', 1, 16, 'sha1').toString('hex'),
    'undefined undefined true'
  ])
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

const logs = async (code, response) => {
  const out = await run(code, response)
  assert.equal(out.error, undefined)
  return out.logs
}

test('lodash está en «_» y conserva los nombres de la versión 3', async () => {
  assert.deepEqual(
    await logs(`
      const rows = [{id: 1, a: 'x'}, {id: 2, a: 'y'}]
      console.log(_.pluck(rows, 'a'), _.contains([1, 2], 2), _.where(rows, {id: 2}), _.findWhere(rows, {a: 'x'}).id)
      console.log(_(rows).pluck('id').value(), _.indexBy(rows, 'id')[2].a, _.any(rows, 'id'), _.padLeft('7', 3, '0'))
      console.log(_.chunk([1, 2, 3], 2), require('lodash') === _)
    `),
    ['["x","y"] true [{"id":2,"a":"y"}] 1', '[1,2] y true 007', '[[1,2],[3]] true']
  )
})

test('xml2Json y xml2js leen XML como en Postman', async () => {
  const text = '<cuenta tipo="ahorro"><id> 7 </id><mov>1</mov><mov>2</mov><nota/></cuenta>'
  assert.deepEqual(
    await logs(
      `
      console.log(xml2Json(responseBody))
      require('xml2js').parseString('<q><w>1</w></q>', (error, result) => console.log(error, result))
      console.log(await require('xml2js').parseStringPromise('<q>ñ</q>'), typeof xml2Json('<mal'))
    `,
      {status: 200, text, headers: []}
    ),
    [
      '{"cuenta":{"$":{"tipo":"ahorro"},"id":"7","mov":["1","2"],"nota":""}}',
      'null {"q":{"w":["1"]}}',
      '{"q":"ñ"} undefined'
    ]
  )
})

test('cheerio busca, recorre y cambia HTML', async () => {
  const html = `<!doctype html><html lang="es"><body><form><input name="csrf" value="a&quot;b"><input type="checkbox" name="c" value="1" checked>
    <select name="s"><option value="1">uno<option value="2" selected>dos</select></form>
    <ul data-k='{"z":1}'><li>a</li><li class="on">b</li><li>c</li></ul><p>café <b>ñ</b> &euro;</p></body></html>`
  assert.deepEqual(
    await logs(`
      const $ = cheerio.load(${JSON.stringify(html)})
      console.log($('input[name=csrf]').attr('value'), $('form').serializeArray().length, $('select').val(), $('html').attr('lang'))
      console.log($('li:not(.on)').text(), $('li:nth-child(odd)').length, $('li:contains(b)').index(), $('li.on').next().text(), $('ul').data('k'))
      console.log($('li').map((i, e) => $(e).text()).get(), $('p').text(), $('b').closest('p').length, $('ul').find('> li').length)
      $('ul').append('<li>d</li>'); $('.on').remove()
      console.log($('ul').html(), cheerio.load('<h1>x</h1>').html())
    `),
    ['a"b 3 2 es', 'ac 2 1 c {"z":1}', '["a","b","c"] café ñ € 1 3', '<li>a</li><li>c</li><li>d</li> <h1>x</h1>']
  )
})

test('tv4, ajv y jsonSchema validan la respuesta', async () => {
  const response = {status: 200, text: '{"id":1,"correo":"no"}', headers: []}
  const out = await run(
    `
    const schema = {type: 'object', required: ['id'], properties: {id: {type: 'integer', minimum: 1}}}
    const strict = {properties: {id: {minimum: 5}, correo: {format: 'email'}}}
    console.log(tv4.validate(pm.response.json(), schema), tv4.validate({}, schema), tv4.error.message)
    const Ajv = require('ajv'), check = new Ajv().compile(strict)
    console.log(check(pm.response.json()), check.errors[0].dataPath)
    pm.test('cumple', () => pm.response.to.have.jsonSchema(schema))
    pm.test('no cumple', () => pm.response.to.have.jsonSchema(strict))
  `,
    response
  )
  assert.equal(out.error, undefined)
  assert.deepEqual(out.logs, ['true false Missing required property: id', 'false .id'])
  assert.deepEqual(
    out.tests.map(row => row.ok),
    [true, false]
  )
  assert.match(out.tests[1].error, /no cumple el esquema · data\.id should be >= 5, data\.correo should match format/)
})

test('moment, uuid, csv-parse, Buffer, atob y btoa funcionan', async () => {
  const [date, id, csv, base64] = await logs(`
    const moment = require('moment'), uuid = require('uuid'), parse = require('csv-parse/lib/sync')
    console.log(moment('2026-12-29').add(3, 'days').format('YYYY-MM-DD'), moment.utc(0).toISOString(), moment('2026-12-29').locale('es').format('dddd'))
    console.log(uuid.validate(uuid.v4()), uuid.v4() !== uuid.v4(), uuid.v5('www.example.com', uuid.v5.DNS))
    console.log(parse('a,b\\n1,"ñ, x"\\n', {columns: true}))
    console.log(btoa('ana:clave'), atob('YW5hOmNsYXZl'), Buffer.from('ñandú').toString('base64'))
  `)
  assert.equal(date, '2027-01-01 1970-01-01T00:00:00.000Z martes')
  assert.equal(id, 'true true 2ed6657d-e927-568b-95e1-2665a8aea6a2')
  assert.equal(csv, '[{"a":"1","b":"ñ, x"}]')
  assert.equal(base64, 'YW5hOmNsYXZl ana:clave w7FhbmTDug==')
  assert.match((await run(`btoa('€')`)).error, /Latin1/)
})

test('caben todas las librerías en un script y las asignadas llegan a la otra fase', async () => {
  const names = [
    'ajv',
    'atob',
    'btoa',
    'buffer',
    'chai',
    'cheerio',
    'crypto-js',
    'csv-parse/lib/sync',
    'csv-parse/sync'
  ]
  names.push('events', 'lodash', 'moment', 'tv4', 'uuid', 'xml2js')
  const input = {scopes: {}, request: {headers: [], body: ''}}
  const before = await runScripts({
    ...input,
    phase: 'prerequest',
    scripts: [
      {
        code: `
          for (const name of ${JSON.stringify(names)}) require(name)
          moment = require('moment')
          tools = {uuid: require('uuid'), day: () => moment('2026-12-29').format('DD/MM')}`,
        label: 'Colección'
      }
    ]
  })
  assert.equal(before.error, undefined)
  assert.ok(JSON.stringify(before.shared).length < 300)
  const after = await runScripts({
    ...input,
    phase: 'test',
    shared: before.shared,
    response: {status: 200, text: '', headers: []},
    scripts: [
      {code: `console.log(tools.day(), tools.uuid.validate('x'), moment.isDate(new Date()))`, label: 'Solicitud'}
    ]
  })
  assert.equal(after.error, undefined)
  assert.deepEqual(after.logs, ['29/12 false true'])
  const failed = await run(`require('postman-collection')`)
  assert.match(
    failed.error,
    /require\("postman-collection"\) no está disponible en los scripts\. Puedes usar ajv, atob/
  )
})
