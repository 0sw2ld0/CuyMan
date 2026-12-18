import {parseArgs} from 'node:util'
import {readFile,stat} from 'node:fs/promises'
import {openApi} from './openapi.js'
import {select} from './client.js'
import {exportCollection,importEnv,prepare,pair} from './public/model.js'
import {runLoad,validateLoad} from './load-runner.js'
import {generateTests,appendTests} from './public/generate-tests.js'

const str={type:'string'}
async function document(path) {
  if ((await stat(path)).size>5*1024*1024) throw Error('El archivo supera 5 MiB.')
  return (await readFile(path,'utf8')).replace(/^\uFEFF/,'')
}
function parse(args,options) {
  const {values,positionals}=parseArgs({args,options,allowPositionals:true})
  if (positionals.length!==1) throw Error('Indica un archivo. Consulta cuyman --help.')
  return {file:positionals[0],values}
}

export async function generateCommand(args) {
  const {file,values}=parse(args,{status:str})
  const {collection,warnings}=openApi(await document(file))
  for (const warning of warnings) console.error(warning)
  collection.items=collection.items.filter(r=>{
    const found=r.responseCases?.find(c=>values.status===undefined ? c.status>=200 && c.status<300 : c.status===Number(values.status))
    if (!found) return false
    appendTests(r.events,generateTests({...found,contentType:found.json}))
    return true
  })
  if (!collection.items.length) throw Error('No hay respuestas para el estado elegido en el contrato.')
  console.log(JSON.stringify(exportCollection(collection),null,2))
}

export async function loadCommand(args) {
  const {file,values:v}=parse(args,{
    request:{...str,short:'r'},env:{...str,short:'e'},var:{...str,multiple:true,default:[]},
    confirm:{type:'boolean'},users:str,iterations:str,'pause-ms':str,'p95-ms':str,timeout:str
  })
  if (!v.request) throw Error('Selecciona una solicitud con -r.')
  const {collection,warnings}=select(JSON.parse(await document(file)),v.request)
  if (warnings.length) throw Error('Revisa la colección antes de medirla.')
  const vars=[...collection.vars]
  if (v.env) vars.push(...importEnv(JSON.parse(await document(v.env))).vars)
  for (const entry of v.var) {
    const i=entry.indexOf('=')
    if (i<1) throw Error('Usa --var NOMBRE=VALOR.')
    vars.push(pair(entry.slice(0,i),entry.slice(i+1)))
  }
  const payload=prepare(collection.items[0],{vars},Number(v.timeout??30))
  const number=value=>value===undefined?undefined:Number(value)
  const plan=validateLoad(payload,{users:number(v.users),iterations:number(v.iterations),
    pauseMs:number(v['pause-ms']),thresholdMs:number(v['p95-ms'])})
  const address=new URL(payload.url)
  console.error(payload.method,address.origin+address.pathname,'·',plan.total,'envíos sin scripts')
  if (!v.confirm) throw Error('Vista previa sin envíos. Usa --confirm solo con autorización para probar este servicio.')
  const controller=new AbortController()
  const stop=()=>controller.abort()
  process.once('SIGINT',stop)
  try {
    const report=await runLoad(payload,plan,{signal:controller.signal})
    console.log(JSON.stringify(report,null,2))
    process.exitCode=report.state==='cancelled'?130:report.ok?0:1
  } finally {process.removeListener('SIGINT',stop)}
}
