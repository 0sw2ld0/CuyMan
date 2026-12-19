import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from '../server.js'
import {runScripts} from '../scripts.js'

const app = createServer()
let baseUrl
before(async () => {
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  baseUrl = 'http://127.0.0.1:' + app.address().port + '/api'
})
after(() => app.close())
function run(codes, options = {}, signal) {
  return runScripts(
    {
      scripts: [codes].flat().map(code => ({code, label: 'Prueba'})),
      request: {method: 'GET', headers: []},
      scopes: {environment: [{key: 'baseUrl', value: baseUrl, enabled: true}]},
      ...options
    },
    signal
  )
}

test('espera callbacks anidados antes del siguiente script', async () => {
  const out = await run([
    `
    pm.sendRequest('{{baseUrl}}/uuid', (error,r) => {
      pm.expect(error).to.equal(null)
      pm.sendRequest({url:'{{baseUrl}}/eco',method:'POST',header:{'X-Id':r.json().uuid},
        body:{mode:'raw',raw:'datos'}}, (e,res) => {
          pm.expect(e).to.equal(null)
          pm.expect(res.json().cabeceras['x-id']).to.equal(r.json().uuid)
          pm.environment.set('dato',res.json().cuerpo)
        })
    })
  `,
    `console.log(pm.variables.get('dato'))`
  ])
  assert.equal(out.error, undefined)
  assert.deepEqual(out.logs, ['datos'])
})
test('ejecuta promesas en paralelo, urlencoded, respuesta HTTP de error y pm.test async', async () => {
  const out = await run(`
    const [a,b] = await Promise.all([
      pm.sendRequest('{{baseUrl}}/usuarios/999'),
      pm.sendRequest({url:'{{baseUrl}}/eco',method:'POST',header:[{key:'X-A',value:'ok'}],
        body:{mode:'urlencoded',urlencoded:[{key:'q',value:'a b'}]}})
    ])
    pm.test('HTTP',()=>a.to.have.status(404))
    pm.test('Eco',async()=>{
      await new Promise(resolve => setTimeout(resolve,10))
      pm.expect(b.json().cuerpo).to.equal('q=a+b')
      pm.expect(b.json().cabeceras['x-a']).to.equal('ok')
      b.to.have.header('content-type')
    })
    pm.test('Fallo previsto',async()=>{await Promise.resolve(); pm.expect(b.code).to.equal(404)})
  `)
  assert.equal(out.error, undefined)
  assert.deepEqual(
    out.tests.map(t => t.ok),
    [true, true, false]
  )
})
test('acepta done, notifica errores en callbacks y permite limpiar temporizadores', async () => {
  const out = await run(`
    clearTimeout(setTimeout(()=>console.log('descartado'),30000))
    pm.test('espera',done=>pm.sendRequest('{{baseUrl}}/uuid',(err,r)=>{
      pm.expect(r.json().uuid).to.be.a('string'); done(err)
    }))
    pm.test('fallo',done=>pm.sendRequest('{{baseUrl}}/uuid',()=>{throw Error('aserción')}))
    pm.test('timer',done=>setTimeout(()=>done(new Error('inválido')),15))
  `)
  assert.equal(out.error, undefined)
  assert.deepEqual(
    out.tests.map(t => t.ok),
    [true, false, false]
  )
  assert.match(out.tests[1].error, /aserción/)
  assert.deepEqual(out.logs, [])
})
test('rechaza protocolos no HTTP, limita cabeceras internas y captura errores', async () => {
  const out = await run(`
    try { await pm.sendRequest('file:///tmp/archivo') } catch(e) { console.log(e.message) }
    pm.sendRequest({url:'{{baseUrl}}/eco', header:{'X-CuyMan':'a'}}, (error,r)=>console.log(error.message))
  `)
  assert.equal(out.error, undefined)
  assert.match(out.logs[0], /HTTP/)
  assert.match(out.logs[1], /X-CuyMan/)
  assert.match((await run('await pm.sendRequest("file:///tmp/a")')).error, /HTTP/)
})
test('aborta por cancelación, tiempo, cuota o promesa pendiente', async () => {
  const controller = new AbortController()
  const pending = run('await new Promise(r=>setTimeout(r,5000))', {}, controller.signal)
  setTimeout(() => controller.abort(), 100)
  await assert.rejects(pending, /cancelado/)
  await assert.rejects(run('setTimeout(()=>{},5000)', {timeout: 1}), /tiempo/)
  assert.match((await run('pm.test("pendiente",done=>{})')).error, /done/)
  assert.match((await run('for(let i=0;i<65;i++) setTimeout(()=>{},0)')).error, /64/)
})
