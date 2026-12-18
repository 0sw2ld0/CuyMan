import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {once} from 'node:events'
import {executeFlow,validateFlow} from '../workflows.js'
import {previewRequest} from '../public/flow-json.js'
import {loopField} from '../public/flow-vars.js'

async function fixture(t,data,path=['usuarios'],handle) {
  const calls=[]
  const app=http.createServer((req,res)=>{
    res.setHeader('Content-Type','application/json')
    if (req.url==='/list') return res.end(JSON.stringify(data))
    calls.push(req.url)
    if (handle && req.url.startsWith('/item/')) return handle(req.url,res)
    if (req.url==='/item/2') res.statusCode=422
    res.end(JSON.stringify({url:req.url}))
  })
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  t.after(()=>{app.close();app.closeAllConnections()})
  const url='http://127.0.0.1:'+app.address().port
  const node=(id,route)=>({id,name:id,type:'http',url:url+route,method:'GET',x:0,y:0,headers:'{}',body:''})
  const source={...node('a','/list'),success:'b',recordBody:false}
  const target={...node('b','/item/{{id}}'),forEach:{from:'a',path},success:'ok',error:'bad',
    bindings:{id:{from:'a',field:'json',path:path.length?'usuarios.0.id':'0'}}}
  const flow={id:'test',name:'Lista',nodes:[source,target,node('ok','/ok/{{previousStatus}}'),node('bad','/bad/{{previousStatus}}')],
    entry:'a',zone:'America/Lima',timeout:3,enabled:false}
  const events=[]
  const controller=new AbortController()
  const run=()=>executeFlow(flow,controller.signal,(state,n,info)=>{
    if (state!=='start') events.push({state,id:n.id,...info})
  })
  return {run,events,calls,flow,target,controller}
}

test('itera en orden, comparte el mismo elemento entre campos y solo ejecuta una vez el paso posterior',async t=>{
  const data={relleno:'a'.repeat(9000),usuarios:[{id:1,tag:'a'},{id:3,tag:'b'}],pagina:7}
  const {run,events,calls,target,flow}=await fixture(t,data)
  target.url+='?tag={{tag}}&p={{pagina}}'
  target.bindings.tag={from:'a',field:'json',path:'usuarios.1.tag'}
  target.bindings.pagina={from:'a',field:'json',path:'pagina'}
  assert.equal(loopField(target.bindings.tag,target.forEach),'usuarios[*].tag')
  assert.equal(loopField(target.bindings.pagina,target.forEach),undefined)
  const preview=previewRequest(flow,target,new Map([['a',{jsonText:JSON.stringify(data)}]]))
  assert.match(preview.url,/\/item\/1\?tag=a&p=7$/)
  assert.equal(await run(),'success')
  assert.deepEqual(calls,['/item/1?tag=a&p=7','/item/3?tag=b&p=7','/ok/200'])
  assert.deepEqual(events.filter(e=>e.id==='b').map(e=>[e.iteration,e.total]),[[1,2],[2,2]])
  assert.equal(events[0].details.response.body,undefined)
})

test('recorre una lista raíz y continúa tras un error HTTP sin perder la ruta de error',async t=>{
  const {run,calls,events}=await fixture(t,[1,2,3],[])
  assert.equal(await run(),'error')
  assert.deepEqual(calls,['/item/1','/item/2','/item/3','/bad/422'])
  assert.equal(events.find(e=>e.state==='error').iteration,2)
})

test('si falta un campo, omite solo esa solicitud y registra el error',async t=>{
  const {run,calls,events}=await fixture(t,{usuarios:[{id:1},{},{id:3}]})
  assert.equal(await run(),'error')
  assert.deepEqual(calls,['/item/1','/item/3','/bad/-1'])
  assert.match(events[2].details.error,/usuarios\[\*\]\.id/)
})

test('lista vacía termina sin solicitudes ni ejecución del resto de la rama',async t=>{
  const {run,calls,events}=await fixture(t,{usuarios:[]})
  assert.equal(await run(),'success')
  assert.deepEqual(calls,[])
  assert.equal(events.at(-1).state,'skipped')
  assert.equal(events.at(-1).total,0)
})

test('lista ausente o excesiva falla antes de ejecutar el primer elemento',async t=>{
  for (const data of [{},{usuarios:[{id:1},{id:2}]}]) {
    const {run,calls,target,events}=await fixture(t,data)
    target.forEach.limit=1
    assert.equal(await run(),'error')
    assert.deepEqual(calls,['/bad/-1'])
    assert.match(events[1].details.error,/lista/)
  }
})

test('valida el origen, el límite, las claves con puntos y la cancelación entre elementos',async t=>{
  const {flow,target,controller,calls}=await fixture(t,{'mi.lista':[1,3]},['mi.lista'])
  target.bindings.id.path=['mi.lista','0']
  target.forEach.limit=0
  assert.throws(()=>validateFlow(flow),/máximo/)
  target.forEach.limit=2
  target.forEach.from='bad'
  assert.throws(()=>validateFlow(flow),/origen/)
  target.forEach.from='a'
  const result=await executeFlow(flow,controller.signal,(state,n)=>{
    if (n.id==='b' && state==='success') controller.abort()
  })
  assert.equal(result,'cancelled')
  assert.deepEqual(calls,['/item/1'])
})

test('mantiene dos peticiones en curso, repone cada hueco y espera al último resultado pendiente',{timeout:6000},async t=>{
  const gates=Array.from({length:4},()=>Promise.withResolvers())
  let active=0,peak=0
  const {flow,target,calls,events,run}=await fixture(t,[1,2,3,4],[],(url,res)=>{
    active++
    peak=Math.max(active,peak)
    res.on('finish',()=>active--)
    const id=Number(url.split('/').at(-1))
    gates[id-1].resolve(()=>{
      res.statusCode=200+id
      res.end(JSON.stringify({id}))
    })
  })
  target.forEach.concurrency=2
  flow.timeout=5
  const pending=run()
  const [one,two,three,four]=gates.map(g=>g.promise)
  const releaseOne=await one
  for (const pendingResponse of [two,three,four]) {
    const release=await pendingResponse
    release()
  }
  assert.deepEqual([...calls].sort(),['/item/1','/item/2','/item/3','/item/4'])
  assert.equal(peak,2)
  releaseOne()
  assert.equal(await pending,'success')
  assert.equal(calls.at(-1),'/ok/204')
  const done=events.filter(e=>e.id==='b')
  assert.deepEqual(done.map(e=>e.completed),[1,2,3,4])
  assert.deepEqual(done.map(e=>e.iteration),[2,3,4,1])
  assert.equal(done.at(-1).active,0)
})

test('los errores paralelos siguen el orden original del array y producen una sola salida',async t=>{
  const responses=new Map()
  const {target,calls,events,run}=await fixture(t,[1,2,3],[],(url,res)=>{
    responses.set(Number(url.split('/').at(-1)),res)
    if (responses.size===3) {
      for (const i of [2,1,0]) {
        const response=responses.get(i+1)
        response.statusCode=410+i
        response.end('{}')
      }
    }
  })
  target.forEach.concurrency=8
  assert.equal(await run(),'error')
  assert.equal(calls.length,4)
  assert.equal(calls.at(-1),'/bad/410')
  assert.equal(events.filter(e=>e.id==='b').at(-1).errors,3)
})

test('cancelar en paralelo interrumpe las solicitudes activas y deja la cola sin iniciar',async t=>{
  const {target,controller,calls,run,events}=await fixture(t,[1,2,3,4],[],()=>{
    if (calls.length===2) controller.abort()
  })
  target.forEach.concurrency=2
  assert.equal(await run(),'cancelled')
  assert.equal(calls.length,2)
  assert.equal(events.filter(e=>e.state==='cancelled').length,2)
  assert.equal(events.at(-1).active,0)
})

test('el modo predeterminado conserva la ejecución secuencial y valida la concurrencia',async t=>{
  const {flow,target,events,run}=await fixture(t,[1,3],[])
  await run()
  assert.ok(events.filter(e=>e.iteration).every(e=>e.concurrency===1 && e.active===0))
  for (const invalid of [null,'2',0,-1,1.5,65]) {
    target.forEach.concurrency=invalid
    assert.throws(()=>validateFlow(flow),/simultáneas/)
  }
  target.forEach.concurrency=64
  validateFlow(flow)
})
