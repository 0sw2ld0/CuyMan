import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runScripts} from '../scripts.js'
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
