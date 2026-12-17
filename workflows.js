import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Cron } from 'croner'
import { methods } from './public/model.js'
import { dependencies, resolveInputs } from './public/flow-vars.js'
import { single, runCollection } from './client.js'

const preview = value => String(value ?? '').slice(0,8192)
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id)
const states = {start:'Inicio',success:'Finalizado',error:'Finalizado con error',cancelled:'Cancelado',skipped:'Omitido',slow:'Servicio lento'}
const sensitive = /authorization|cookie|token|secret|password|passwd|clave|api[-_]?key|signature|credential/i
function redact(value) {
  if (Array.isArray(value)) return value.map(redact)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,sensitive.test(k) ? '***' : redact(v)]))
}
function bodyLog(value) {
  if (!value) return ''
  try { return redact(JSON.parse(value)) }
  catch { return String(value).replace(/(bearer|basic)\s+[\w=./+-]+/ig,'$1 ***')
    .replace(/((?:password|passwd|token|api[-_]?key|secret|authorization)\s*[:=]\s*)[^\s&]+/ig,'$1***') }
}
function publicUrl(raw) {
  try {
    const url = new URL(raw)
    url.username = url.password = ''
    for (const key of [...url.searchParams.keys()]) if (sensitive.test(key)) url.searchParams.set(key,'***')
    return url.href
  } catch { return 'URL inválida' }
}

export function macNotification(title,message,onError) {
  if (process.platform !== 'darwin') return
  // Los argumentos no forman parte del código AppleScript.
  const source = 'on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv)\nend run'
  execFile('/usr/bin/osascript',['-e',source,'--',title,message],{timeout:5000},err=>{
    if (err) onError('macOS no pudo enviar el aviso. Revisa los permisos de notificaciones.')
  })
}

function schedule(flow, trigger) {
  if (!flow.enabled) return
  if (typeof flow.cron !== 'string' || flow.cron.trim().split(/\s+/).length !== 5) {
    throw new Error('Cron requiere cinco campos, por ejemplo 0 9 * * 1-5.')
  }
  try {
    const job = new Cron(flow.cron.trim(),{timezone:flow.zone,unref:true,paused:!trigger},trigger)
    if (!job.nextRun()) { job.stop(); throw new Error() }
    return job
  } catch { throw new Error('Revisa la expresión cron y la zona horaria.') }
}

export function validateFlow(flow) {
  if (!validId(flow?.id) || typeof flow.name !== 'string' || !flow.name.trim() || flow.name.length>100) throw new Error('Indica el nombre del flujo.')
  if (!Array.isArray(flow.nodes) || !flow.nodes.length || flow.nodes.length>60) throw new Error('Cada flujo admite entre 1 y 60 pasos.')
  if (typeof flow.enabled !== 'boolean' || typeof flow.zone !== 'string') throw new Error('Programación inválida.')
  if (!Number.isInteger(flow.timeout) || flow.timeout < 1 || flow.timeout > 3600) throw new Error('El tiempo por paso debe ser de 1 a 3600 segundos.')
  const nodes = new Map()
  for (const n of flow.nodes) {
    if (!validId(n.id) || nodes.has(n.id) || typeof n.name !== 'string' || !n.name.trim() || n.name.length>100 ||
      ![n.x,n.y].every(v=>Number.isFinite(v) && v>=0 && v<=8000)) throw new Error('Paso inválido o duplicado.')
    if (n.type === 'bash') {
      if (typeof n.command !== 'string' || !n.command.trim() || n.command.length>64000) throw new Error('Revisa el comando de ' + n.name)
      if (n.cwd && (typeof n.cwd !== 'string' || !n.cwd.startsWith('/'))) throw new Error('El directorio de trabajo debe ser una ruta absoluta.')
    } else if (n.type === 'http') {
      if (n.threshold != null && (!Number.isInteger(n.threshold) || n.threshold<0 || n.threshold>3600000)) {
        throw new Error('El umbral debe ser un número entero de milisegundos. Usa 0 para desactivarlo.')
      }
      if (!methods.includes(n.method) || typeof n.url !== 'string' || !/^(https?:\/\/|{{[^{}]+}})/i.test(n.url) ||
          typeof n.body !== 'string' || typeof n.headers !== 'string') throw new Error('Revisa la solicitud de ' + n.name)
      const h = JSON.parse(n.headers || '{}')
      if (!h || Array.isArray(h) || typeof h !== 'object' || Object.values(h).some(v=>typeof v !== 'string')) throw new Error('Usa un objeto JSON de cabeceras con valores de texto.')
    } else throw new Error('Tipo de paso desconocido.')
    nodes.set(n.id,n)
  }
  const visiting = new Set(), visited = new Set()
  function visit(id) {
    if (visited.has(id)) return
    if (visiting.has(id)) throw new Error('El flujo contiene un ciclo. Usa cron para repetirlo.')
    const node = nodes.get(id)
    if (!node) throw new Error('Falta el paso inicial o el destino de una conexión.')
    visiting.add(id)
    if (node.success) visit(node.success)
    if (node.error) visit(node.error)
    visiting.delete(id)
    visited.add(id)
  }
  visit(flow.entry)
  if (visited.size !== nodes.size) throw new Error('Conecta todos los pasos con el inicio o elimina los que no uses.')
  if (flow.enabled) checkInputs(flow)
  schedule(flow)?.stop()
  return nodes
}

function checkInputs(flow) {
  const plan=dependencies(flow)
  for (const n of flow.nodes) {
    const {missing}=plan.get(n.id)
    if (missing.length) throw new Error(n.name+' · Faltan variables: '+missing.map(m=>m.key).join(', '))
  }
  return plan
}

function bash(node, previous, signal, vars) {
  return new Promise(resolve=>{
    const sub = spawn('/bin/bash',['--noprofile','--norc','-o','pipefail','-c',node.command],{
      cwd:node.cwd || homedir(),detached:true,stdio:['ignore','pipe','pipe'],
      env:{...Object.fromEntries(Object.entries(vars).map(([k,v])=>['CUYMAN_VAR_'+k,v.replaceAll('\0','')])),
        PATH:process.env.PATH,HOME:homedir(),LANG:process.env.LANG || 'en_US.UTF-8',
        CUYMAN_PREVIOUS_OUTPUT:previous.output.replaceAll('\0',''),CUYMAN_PREVIOUS_STATUS:String(previous.status)}
    })
    let stdout = '', stderr = ''
    sub.stdout.setEncoding('utf8').on('data',s=>{ stdout=preview(stdout+s) })
    sub.stderr.setEncoding('utf8').on('data',s=>{ stderr=preview(stderr+s) })
    const kill = () => {
      if (!sub.pid) return
      try { process.kill(-sub.pid,'SIGKILL') } catch {}
    }
    signal.addEventListener('abort',kill,{once:true})
    if (signal.aborted) kill()
    sub.on('error',error=>{stderr=error.message})
    sub.on('close',(code,reason)=>{
      signal.removeEventListener('abort',kill)
      resolve({ok:code===0,status:code ?? reason ?? -1,output:preview([stdout,stderr].filter(Boolean).join('\n')),
        details:{command:bodyLog(node.command),cwd:node.cwd || homedir(),stdout:bodyLog(stdout),stderr:bodyLog(stderr),signal:reason}})
    })
  })
}

async function httpStep(n,vars,timeout,signal) {
  const body = ['GET','HEAD'].includes(n.method) ? undefined : n.body
  const c = single({method:n.method,url:n.url,headers:JSON.parse(n.headers || '{}'),body})
  let result
  await runCollection(c,{vars,timeout:Math.min(timeout,120),signal},r=>{
    const text = r.error ?? Buffer.from(r.data,'base64').toString('utf8')
    result={ok:r.ok,status:r.status ?? -1,ms:r.ms,output:preview(text),jsonText:text,details:{
      response:{status:r.status,reason:r.reason,bytes:r.size,headers:r.headers?.map(([k,v])=>[k,sensitive.test(k)?'***':v]),
        body:n.recordBody === false ? undefined : bodyLog(text),error:r.error}}}
  })
  return result
}

export async function executeFlow(flow,signal,emit) {
  const nodes = validateFlow(flow)
  const plan=checkInputs(flow), results=new Map()
  const jsonSources=new Set([...plan.values()].flatMap(p=>p.needs.filter(i=>i.binding?.field==='json').map(i=>i.binding.from)))
  let jsonBytes=0
  let next = flow.entry, failed = false
  let previous = {status:'',output:''}
  while (next && !signal.aborted) {
    const n = nodes.get(next)
    const started = Date.now()
    const clock = performance.now()
    let request
    emit('start',n)
    const deadline = AbortSignal.timeout(flow.timeout*1000)
    const step = AbortSignal.any([signal,deadline])
    try {
      const vars=resolveInputs(plan.get(n.id).needs,results,previous)
      if (n.type==='http') {
        const replace=v=>v.replace(/{{\s*([^{}]+?)\s*}}/g,(_,key)=>sensitive.test(key)?'***':vars[key])
        request={method:n.method,url:publicUrl(replace(n.url)),
          headers:redact(Object.fromEntries(Object.entries(JSON.parse(n.headers || '{}')).map(([k,v])=>[replace(k),replace(v)]))),
          body:n.recordBody === false || ['GET','HEAD'].includes(n.method) ? undefined : bodyLog(replace(n.body))}
        previous=await httpStep(n,vars,flow.timeout,step)
      } else previous=await bash(n,previous,step,vars)
    } catch (e) { previous={ok:false,status:-1,output:preview(e.message)} }
    if (deadline.aborted) previous = {...previous,ok:false,status:-1,output:'Tiempo de espera agotado.'}
    const {status,output,jsonText}=previous
    delete previous.jsonText
    const saved={status,output}
    if (jsonSources.has(n.id) && jsonText!=null) {
      jsonBytes+=Buffer.byteLength(jsonText)
      if (jsonBytes>24*1024*1024) throw new Error('Se superaron 24 MiB de respuestas enlazadas.')
      saved.jsonText=jsonText
    }
    results.set(n.id,saved)
    previous.started = started
    previous.ms ??= Math.max(1,Math.round(performance.now()-clock))
    previous.details = {...previous.details,request,timeout:n.type==='http'?Math.min(flow.timeout,120):flow.timeout,
      threshold:n.threshold || 0,slowAsError:!!n.slowAsError,recordBody:n.recordBody!==false,
      routes:{success:nodes.get(n.success)?.name,error:nodes.get(n.error)?.name}}
    if (signal.aborted) { emit('cancelled',n,previous); return 'cancelled' }
    if (n.type === 'http' && n.threshold && previous.ms>n.threshold) {
      previous.slow=true
      if (n.slowAsError) previous.ok=false
    }
    const state = previous.ok ? 'success' : 'error'
    if (!previous.ok) failed = true
    emit(state,n,{...previous,next:n[state]})
    next = n[state]
  }
  return signal.aborted ? 'cancelled' : failed ? 'error' : 'success'
}

// Un único programador por servidor. El historial en disco excluye las salidas.
export function workflows({dir=join(homedir(),'.cuyman'),port,notify=macNotification}={}) {
  const file = join(dir,'flows-'+port+'.json')
  const flows = new Map(), jobs = new Map(), running = new Map(), details = new Map()
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  let events = [], warning = '', invalid = false
  function persist() {
    if (invalid) throw new Error(warning)
    mkdirSync(dir,{recursive:true,mode:0o700})
    const tmp = file + '.' + randomUUID()
    writeFileSync(tmp,JSON.stringify({flows:[...flows.values()],events,details:[...details]}),{mode:0o600,flag:'wx'})
    renameSync(tmp,file)
  }
  function record(flow,run,source,state,node,detail) {
    const event = {id:randomUUID(),time:Date.now(),flow:flow.id,name:flow.name,run,source,state,
      node:node?.id,step:node?.name,status:detail?.status,ms:detail?.ms,started:detail?.started,
      type:node?.type,slow:detail?.slow,threshold:node?.threshold,cron:flow.cron,zone:flow.zone,
      next:flow.nodes.find(n=>n.id===detail?.next)?.name,scheduled:flow.enabled}
    if (detail) {
      const info={...detail.details,output:node?.recordBody === false || detail.details?.response ? undefined : bodyLog(detail.output)}
      details.set(event.id,info)
      let total = 0
      for (const [key,value] of [...details].reverse()) {
        total+=Buffer.byteLength(JSON.stringify(value))
        if (total>24*1024*1024) details.delete(key)
      }
    }
    events.unshift(event)
    for (const old of events.splice(200)) details.delete(old.id)
    if (!node || state === 'error' || detail?.slow) {
      const text = flow.name + (node ? ' · '+node.name : '') +
        (detail?.slow ? ' · '+detail.ms+' ms > '+node.threshold+' ms' : detail?.status ? ' · '+detail.status : '')
      if (flow.mac !== false) notify('CuyMan · '+states[detail?.slow ? 'slow' : state],text,s=>{warning=s})
      try { persist() } catch (e) { warning=e.message }
    }
  }
  function launch(flow,source) {
    checkInputs(flow)
    const run = randomUUID()
    if (running.has(flow.id)) {
      if (source==='cron') return record(flow,run,source,'skipped')
      throw new Error('El flujo ya está en ejecución.')
    }
    const controller = new AbortController()
    running.set(flow.id,controller)
    const emit = (state,node,detail)=>record(flow,run,source,state,node,detail)
    const started=Date.now()
    emit('start')
    executeFlow(flow,controller.signal,emit)
      .then(state=>emit(state,null,{started,ms:Date.now()-started}),error=>emit('error',null,{output:error.message}))
      .finally(()=>running.delete(flow.id))
  }
  function plan(flow) {
    jobs.get(flow.id)?.stop()
    jobs.delete(flow.id)
    if (flow.enabled) jobs.set(flow.id,schedule(flow,()=>launch(flow,'cron')))
  }
  if (existsSync(file)) {
    try {
      const stored = JSON.parse(readFileSync(file,'utf8'))
      for (const flow of stored.flows) { validateFlow(flow); flows.set(flow.id,flow) }
      events = stored.events ?? []
      for (const [key,value] of stored.details ?? []) details.set(key,value)
      for (const flow of flows.values()) plan(flow)
    } catch (e) {
      for (const job of jobs.values()) job.stop()
      invalid=true
      warning='No se pudo cargar el archivo de flujos. '+e.message
    }
  }
  return {
    close() {
      for (const job of jobs.values()) job.stop()
      for (const controller of running.values()) controller.abort()
    },
    handle({action,id,flow,since}) {
      if (action==='detail') {
        const event=events.find(e=>e.id===id)
        if(!event) throw new Error('Registro no disponible.')
        const steps=events.filter(e=>e.run===event.run && e.node && e.state!=='start').reverse()
          .map(e=>({event:e,details:details.get(e.id)}))
        return {event,details:details.get(id),steps:event.node?undefined:steps}
      }
      if (action==='save' || action==='delete') {
        if (action==='save') { validateFlow(flow); id=flow.id }
        if (running.has(id)) throw new Error('Detén el flujo antes de editarlo.')
        const old = flows.get(id)
        if (action==='save') flows.set(id,flow)
        else flows.delete(id)
        try { persist() } catch(e) {
          if (old) flows.set(id,old)
          else flows.delete(id)
          throw e
        }
        if (action==='save') plan(flow)
        else { jobs.get(id)?.stop(); jobs.delete(id) }
      } else if (action==='run') {
        if (!flows.has(id)) throw new Error('Guarda el flujo primero.')
        launch(flows.get(id),'manual')
      } else if (action==='stop') running.get(id)?.abort()
      else if (!['list','status'].includes(action)) throw new Error('Acción inválida.')
      const index = since && events.findIndex(e=>e.id===since)
      return {zone, warning, mac:process.platform==='darwin', running:[...running.keys()],
        next:Object.fromEntries([...jobs].map(([id,job])=>[id,job.nextRun()])),
        events:index>=0 && since ? events.slice(0,index) : events,
        flows:action==='status' ? undefined : [...flows.values()]}
    }
  }
}
