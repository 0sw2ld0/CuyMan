import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {createServer} from '../server.js'

const app = createServer()
const cli = fileURLToPath(new URL('../cli.js',import.meta.url))
const collection = 'Pruebas.postman_collection.json'
const environment = 'Local.postman_environment.json'
const request = 'Peticiones asíncronas'
const run = (...args) => promisify(execFile)(process.execPath,[cli,...args])
let baseUrl
before(async()=>{
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  baseUrl = 'http://127.0.0.1:' + app.address().port + '/api'
})
after(()=>app.close())

test('CLI admite cuerpo, cabeceras, multipart y exportación Postman',async()=>{
  const raw = await run(baseUrl+'/eco','-H','X-Test: ok','-d','{"id":1}')
  const echo = JSON.parse(raw.stdout)
  assert.equal(echo.cabeceras['x-test'],'ok')
  assert.equal(echo.metodo,'POST')
  const form = await run('POST',baseUrl+'/eco','-F','titulo=prueba','-F','adjunto=@package.json')
  assert.equal(JSON.parse(form.stdout).archivos[0].nombre,'package.json')
  const output = await run('export','POST',baseUrl+'/eco','-F','adjunto=@/privado/ejemplo.png')
  assert.equal(JSON.parse(output.stdout).item[0].request.body.formdata[0].src,'ejemplo.png')
})
test('CLI selecciona una solicitud, distingue errores y respeta activación de scripts',async()=>{
  const args=['run','ejemplos/'+collection,'-r',request,'-e','ejemplos/'+environment,'--var','baseUrl='+baseUrl,'--json']
  await assert.rejects(run(...args),err=>err.code===2 && err.stdout.includes('--scripts'))
  const {stdout} = await run(...args,'--scripts')
  const result = JSON.parse(stdout).results[0]
  assert.equal(result.status,200)
  assert.deepEqual(result.tests.map(t=>t.ok),[true,true])
  await assert.rejects(run(baseUrl+'/usuarios/999','--json'),err=>err.code===1 && JSON.parse(err.stdout).status===404)
})
async function connect(t, ...args) {
  const client = new Client({name:'cuyman-test',version:'1.0.0'})
  const transport = new StdioClientTransport({command:process.execPath,args:[cli,'mcp',...args]})
  await client.connect(transport)
  t.after(()=>client.close())
  return (name,params={})=>client.callTool({name:'cuyman_'+name,arguments:params})
}
const value = reply => {
  assert.ok(!reply.isError,reply.content[0].text)
  return JSON.parse(reply.content[0].text)
}
test('MCP con SDK real lista, describe, ejecuta scripts y exporta sin enviar',async t=>{
  const call = await connect(t,'--allow-scripts')
  const catalog = value(await call('list'))
  assert.ok(catalog.collections.includes(collection))
  assert.ok(catalog.environments.includes(environment))
  const info = value(await call('describe',{collection}))
  assert.ok(info.items.some(i=>i.name===request && i.scripts===2))
  const result = value(await call('run',{collection,environment,request,variables:{baseUrl},scripts:true}))
  assert.deepEqual(result.results[0].tests.map(t=>t.ok),[true,true])
  const url = baseUrl+'/uuid'
  assert.equal(value(await call('request',{url})).results[0].status,200)
  const upload = value(await call('run',{collection,environment,request:'Subir archivos',variables:{baseUrl},
    scripts:true,form:[{key:'archivo',filename:'ejemplo.txt',base64:'aG9sYQ=='}]}))
  assert.equal(JSON.parse(upload.results[0].body).archivos[0].bytes,4)
  assert.equal(value(await call('export_postman',{url})).item[0].request.url.raw,url)
})
test('MCP deniega rutas externas y scripts sin habilitación',async t=>{
  const call = await connect(t)
  assert.ok((await call('describe',{collection:'../'+collection})).isError)
  assert.ok((await call('run',{collection,request,scripts:true})).isError)
  assert.ok((await call('run',{collection,request})).isError)
})
