import { send } from './http.js'
import { runScripts } from './scripts.js'
import { activeScripts, applyScript, scriptInput, assign } from './public/runner.js'
import { importCollection, importEnv, prepare, request, pair, part, methods, uid } from './public/model.js'
import { multipart } from './public/transport.js'

export const fullName = r => [...(r.folders ?? []),r.name].join(' / ')

export function single({method='GET',url,headers={},body,pre,test}) {
  method = method.toUpperCase()
  if (!methods.includes(method) || !url) throw new Error('Indica un método válido y una URL.')
  const r = request('Solicitud',method,url)
  r.headers = Object.entries(headers).map(([k,v])=>pair(k,String(v)))
  if (body !== undefined) {
    if (['GET','HEAD'].includes(method)) throw new Error(method + ' no admite cuerpo.')
    r.body = body
    try { JSON.parse(body); r.format = 'JSON' } catch { r.format = 'Texto' }
  }
  if (pre) r.events.push({listen:'prerequest',code:pre})
  if (test) r.events.push({listen:'test',code:test})
  return {id:uid(),name:'CuyMan',vars:[],items:[r]}
}

export function describe(doc) {
  const {collection,warnings} = importCollection(doc)
  const items = collection.items.map(r=>({name:fullName(r),method:r.method,scripts:activeScripts(r,collection).length}))
  return {name:collection.name,items,warnings}
}

export function select(doc, name) {
  const {collection:c,warnings} = importCollection(doc)
  if (name) {
    c.items = c.items.filter(r=>r.name === name || fullName(r) === name)
    if (c.items.length !== 1) throw new Error('Solicitud ausente o ambigua. Consulta la lista de solicitudes.')
  }
  if (!c.items.length) throw new Error('La colección está vacía.')
  return {collection:c,warnings}
}

export function attach(r,key,value,file) {
  if (['GET','HEAD'].includes(r.method)) throw new Error(r.method + ' no admite cuerpo.')
  if (!['Ninguno','form-data'].includes(r.format)) throw new Error('Elige un cuerpo raw o un formulario.')
  r.format = 'form-data'
  const type = file ? 'file' : 'text'
  let row = r.parts.find(p=>p.key === key && p.enabled && p.type === type && !p.supplied)
  if (!row) { row = part(key,type); r.parts.push(row) }
  row.supplied = true
  if (file) { row.files.push(file); row.src = file.name }
  else row.value = value
}

async function runOne(r,c,shared,{timeout=30,signal,scripts},output) {
  const scopes = {...shared,local:[]}
  const events = scripts ? activeScripts(r,c) : []
  async function phase(listen,prepared,result) {
    const selected = events.filter(s => s.listen === listen)
    if (!selected.length) return
    const input = scriptInput({r,scopes,scripts:selected,timeout,prepared,result})
    const out = await runScripts(input,signal)
    applyScript(out,r,scopes,prepared)
    output.tests.push(...out.tests)
    output.logs.push(...out.logs)
  }
  await phase('prerequest')
  const payload = prepare(r,{vars:Object.values(scopes).flat()},timeout)
  if (payload.parts) {
    const form = multipart(payload.parts)
    payload.headers.push(['Content-Type',form.headers.get('content-type')])
    payload.body = Buffer.from(await form.arrayBuffer())
  }
  const res = await send(payload,signal)
  const text = Buffer.from(res.data,'base64').toString('utf8')
  Object.assign(output,res)
  await phase('test',payload,{...res,text})
  output.ok = res.status < 400 && !output.tests.some(t=>t.ok === false)
}

// Solo se comparten variables entre solicitudes de la misma ejecución.
export async function runCollection(c, options = {}, onResult) {
  const {env,vars={},timeout=30,scripts,failFast,signal=new AbortController().signal} = options
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 120) throw new Error('El tiempo de espera debe ser de 1 a 120 segundos.')
  const environment = env ? importEnv(env).vars : []
  for (const [key,value] of Object.entries(vars)) assign(environment,key,String(value))
  const shared = {globals:[],collection:structuredClone(c.vars ?? []),environment}
  for (const r of c.items) {
    if (scripts === undefined && activeScripts(r,c).length) throw new Error('Revisa los scripts y elige --scripts o --skip-scripts.')
    if (r.format === 'form-data' && r.parts.some(p=>p.enabled && p.type === 'file' && !p.files.length)) {
      throw new Error('Faltan archivos adjuntos para «' + fullName(r) + '».')
    }
  }
  let ok = true
  for (const source of c.items) {
    signal.throwIfAborted()
    const r = {...source,headers:structuredClone(source.headers)}
    const report = {name:fullName(r),method:r.method,tests:[],logs:[],ok:false}
    try { await runOne(r,c,shared,{timeout,signal,scripts},report) }
    catch (e) { signal.throwIfAborted(); report.error = e.message }
    await onResult(report)
    if (!report.ok) {
      ok = false
      if (failFast) break
    }
  }
  return ok
}

export function asJSON(report) {
  const { data, ...rest } = report
  return data === undefined ? rest : {...rest,body:Buffer.from(data,'base64').toString('utf8')}
}
