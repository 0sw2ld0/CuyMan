import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {executeFlow,validateFlow} from '../workflows.js'
import {shareFlow} from '../flow-share.js'
import {describeFlow,runFlow} from '../flow-client.js'
import {routes,downstream,nextBranch,dependencies} from '../public/flow-vars.js'
import {parallelBlock,addBranch,nestBranch,branchSteps} from '../public/flow-guides.js'
import {arrangeFlow,createsCycle,nodeHeight,fitView,connectionPath} from '../public/flow-view.js'

async function server(t,handler) {
  const http=createServer(async(req,res)=>{
    const status=await handler(req.url)
    res.writeHead(status)
    res.end(JSON.stringify({id:req.url.slice(1)}))
  })
  http.listen(0,'127.0.0.1')
  await once(http,'listening')
  t.after(()=>http.close())
  return 'http://127.0.0.1:'+http.address().port
}
function build(url='http://localhost') {
  let seq=0
  function make(type,x=0,y=0) {
    const id='n'+(++seq)
    return {type,id,x,y,name:id,success:'',error:'',...type==='http'?{method:'GET',url:url+'/'+id,headers:'{}',body:''}:{}}
  }
  const [fork,a,b,join]=parallelBlock(make,0,0)
  const end=make('http')
  join.success=end.id
  const flow={id:'demo',entry:fork.id,nodes:[fork,a,b,join,end],name:'Demo',zone:'UTC',enabled:false,timeout:3}
  const c=addBranch(flow,fork,make)
  const inner=nestBranch(flow,fork,'C',make)
  const child=flow.nodes.find(n=>n.id===inner.join)
  const d=addBranch(flow,inner,make)
  return {flow,fork,a,b,c,d,join,inner,child,end,make}
}
test('cinco servicios se solapan, cada unión sucede una vez y sus resultados quedan disponibles',async t=>{
  let release
  const gate=new Promise(r=>{release=r})
  const log=[]
  const url=await server(t,async path=>{
    log.push(path)
    if (log.length===5) release()
    await gate
    return 200
  })
  const {flow,fork,c,d,join,inner,child,end}=build(url)
  end.url+='?c={{c}}&d={{d}}&interna={{inner}}&externa={{outer}}'
  end.bindings=Object.fromEntries([['c',c,'id'],['d',d,'id'],['inner',child,'C.ok'],['outer',join,'C.ok']]
    .map(([k,n,path])=>[k,{from:n.id,field:'json',path}]))
  const doc=shareFlow({action:'exportFlow',flow}).document
  const {draft,missing}=shareFlow({action:'importFlow',document:doc})
  assert.deepEqual(missing,[])
  assert.deepEqual(describeFlow(draft).steps[0].branches,{A:fork.branches.A,B:fork.branches.B,C:inner.id})
  draft.nodes.reverse()
  const report=await runFlow(draft,{includeOutput:true})
  assert.equal(report.ok,true)
  assert.equal(log.length,6)
  assert.equal(log.at(-1),'/'+end.id+'?c='+c.id+'&d='+d.id+'&interna=true&externa=true')
  const joins=report.results.filter(r=>r.type==='join')
  assert.deepEqual(joins.map(r=>r.id),[child.id,join.id])
  assert(joins.every(j=>j.output.C.ok))
})
test('cada nivel decide entre todas o al menos una y espera incluso las ramas fallidas',async t=>{
  const url=await server(t,async path=>path==='/falla'?503:200)
  const {flow,d,child,join,end}=build(url)
  d.url=url+'/falla'
  for (const [inside,outside,success] of [['all','all',false],['any','all',true],['all','any',true]]) {
    child.policy=inside
    join.policy=outside
    const report=await runFlow(flow,{includeOutput:true})
    const joins=report.results.filter(r=>r.type==='join')
    assert.equal(report.ok,success)
    assert.equal(joins[0].output.C.status,503)
    assert.equal(joins[1].output.C.ok,inside==='any')
    assert.equal(report.results.filter(r=>r.id===end.id).length,Number(success))
  }
})
test('varios paralelos anidados por rama y ordenación sin superposiciones',()=>{
  const {flow,fork,inner,make,join}=build()
  const first=nestBranch(flow,fork,'A',make)
  nestBranch(flow,fork,'B',make)
  nestBranch(flow,inner,'C',make)
  nestBranch(flow,first,'B',make)
  assert.equal(branchSteps(flow,fork,'B').size,4)
  for (let i=0;i<25;i++) addBranch(flow,fork,make)
  validateFlow(flow)
  assert.equal(nextBranch(fork),'AC')
  assert.equal(downstream(flow,fork.id).size,flow.nodes.length)
  assert(createsCycle(flow.nodes,join.id,fork.id))
  arrangeFlow(flow)
  const view=fitView(flow.nodes,900,650)
  for (const n of flow.nodes) {
    assert((n.y+nodeHeight(n))*view.z+view.y<630)
    for (const other of flow.nodes) if (other!==n && other.x===n.x) {
      assert(n.y+nodeHeight(n)<=other.y || other.y+nodeHeight(other)<=n.y)
    }
  }
  assert(connectionPath(fork,'C',join).startsWith('M'+(fork.x+226)+' '+(fork.y+167)+' '))
})
test('se rechazan cruces, ciclos en la tercera rama, entradas externas y uniones reutilizadas',()=>{
  for (const mutate of [
    ({c,join})=>{c.success=join.id},
    ({inner,join})=>{inner.join=join.id},
    ({d,fork})=>{d.success=fork.id},
    ({a,c})=>{a.error=c.id},
    ({fork,inner})=>{fork.branches.B=inner.id},
    ({fork})=>{fork.branches={A:fork.branches.A}},
    ({fork})=>{fork.branches.invalid='n2'}
  ]) {
    const state=build()
    mutate(state)
    assert.throws(()=>validateFlow(state.flow))
  }
  const {flow,fork,a,c,d}=build()
  assert(!dependencies(flow).get(a.id).sources.includes(c))
  assert(!dependencies(flow).get(c.id).sources.includes(d))
  assert.equal(routes(fork).A,a.id)
})
test('cancelar durante el paralelo detiene ambos niveles antes de sus uniones',async t=>{
  const controller=new AbortController()
  let count=0
  const url=await server(t,async()=>{if (++count===5) controller.abort();return 200})
  const {flow,end}=build(url)
  const events=[]
  const result=await executeFlow(flow,controller.signal,(state,n)=>events.push(n))
  assert.equal(result,'cancelled')
  assert(!events.some(n=>n.type==='join' || n===end))
})
