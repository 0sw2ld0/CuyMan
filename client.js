import {cookieJar} from './cookies.js'
import {send} from './http.js'
import {runScripts} from './scripts.js'
import {activeScripts, applyScript, scriptInput, assign} from './public/runner.js'
import {importCollection, importEnv, prepare, request, pair, part, methods, sendOptions, uid} from './public/model.js'
import {multipart} from './public/transport.js'

export const fullName = r => [...(r.folders ?? []), r.name].join(' / ')

export function single({method = 'GET', url, headers = {}, body, pre, test}) {
  method = method.toUpperCase()
  if (!methods.includes(method) || !url) throw new Error('Indica un método válido y una URL.')
  const r = request('Solicitud', method, url)
  r.headers = Object.entries(headers).map(([k, v]) => pair(k, String(v)))
  if (body !== undefined) {
    if (['GET', 'HEAD'].includes(method)) throw new Error(method + ' no admite cuerpo.')
    r.body = body
    try {
      JSON.parse(body)
      r.format = 'JSON'
    } catch {
      r.format = 'Texto'
    }
  }
  if (pre) r.events.push({listen: 'prerequest', code: pre})
  if (test) r.events.push({listen: 'test', code: test})
  return {id: uid(), name: 'CuyMan', vars: [], items: [r]}
}

export function describe(doc) {
  const {collection, warnings} = importCollection(doc)
  const items = collection.items.map(r => ({
    name: fullName(r),
    method: r.method,
    scripts: activeScripts(r, collection).length
  }))
  return {name: collection.name, items, warnings}
}

export function select(doc, name) {
  const {collection: c, warnings} = importCollection(doc)
  if (name) {
    c.singleSelection = true
    c.items = c.items.filter(r => r.name === name || fullName(r) === name)
    if (c.items.length !== 1) throw new Error('Solicitud ausente o ambigua. Consulta la lista de solicitudes.')
  }
  if (!c.items.length) throw new Error('La colección está vacía.')
  return {collection: c, warnings}
}

export function attach(r, key, value, file) {
  if (['GET', 'HEAD'].includes(r.method)) throw new Error(r.method + ' no admite cuerpo.')
  if (!['Ninguno', 'form-data'].includes(r.format)) throw new Error('Elige un cuerpo raw o un formulario.')
  r.format = 'form-data'
  const type = file ? 'file' : 'text'
  let row = r.parts.find(p => p.key === key && p.enabled && p.type === type && !p.supplied)
  if (!row) {
    row = part(key, type)
    r.parts.push(row)
  }
  row.supplied = true
  if (file) {
    row.files.push(file)
    row.src = file.name
  } else row.value = value
}

async function runOne(r, c, shared, {timeout = 30, signal, scripts, redirects, jar: saved}, output) {
  const scopes = shared
  const options = sendOptions(r, {redirects, cookies: !!saved})
  const jar = options.cookies ? saved : undefined
  const events = scripts ? activeScripts(r, c) : []
  async function phase(listen, prepared, result) {
    const selected = events.filter(s => s.listen === listen)
    if (!selected.length) return
    const input = scriptInput({r, scopes, scripts: selected, timeout, prepared, result})
    const out = await runScripts(input, signal, {jar, redirects: options.redirects})
    applyScript(out, r, scopes, prepared)
    output.tests.push(...out.tests)
    output.logs.push(...out.logs)
    if (out.nextRequest !== undefined) output.nextRequest = out.nextRequest
    return out.skipped
  }
  if (await phase('prerequest')) {
    output.skipped = true
    output.ok = !output.tests.some(t => t.ok === false)
    return
  }
  const payload = prepare(r, {vars: Object.values(scopes).flat()}, timeout)
  if (payload.parts) {
    const form = multipart(payload.parts)
    payload.headers.push(['Content-Type', form.headers.get('content-type')])
    payload.body = Buffer.from(await form.arrayBuffer())
  }
  const res = await send({...payload, redirects: options.redirects}, signal, undefined, {jar})
  const text = Buffer.from(res.data, 'base64').toString('utf8')
  Object.assign(output, res)
  await phase('test', payload, {...res, text})
  output.ok = res.status < 400 && !output.tests.some(t => t.ok === false)
}

// Solo se comparten variables y cookies entre solicitudes de la misma ejecución.
export async function runCollection(c, options = {}, onResult) {
  const {
    env,
    vars = {},
    timeout = 30,
    scripts,
    failFast,
    signal = new AbortController().signal,
    redirects = false,
    cookies = true
  } = options
  const jar = cookies ? cookieJar() : undefined
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 120)
    throw new Error('El tiempo de espera debe ser de 1 a 120 segundos.')
  const environment = env ? importEnv(env).vars : []
  for (const [key, value] of Object.entries(vars)) assign(environment, key, String(value))
  const shared = {globals: [], collection: structuredClone(c.vars ?? []), environment, local: []}
  for (const r of c.items) {
    if (scripts === undefined && activeScripts(r, c).length)
      throw new Error('Revisa los scripts y elige --scripts o --skip-scripts.')
    if (r.format === 'form-data' && r.parts.some(p => p.enabled && p.type === 'file' && !p.files.length)) {
      throw new Error('Faltan archivos adjuntos para «' + fullName(r) + '».')
    }
  }
  let ok = true
  const visits = new Map()
  let remaining = c.items.length + 100
  for (let i = 0; i < c.items.length;) {
    signal.throwIfAborted()
    const source = c.items[i]
    visits.set(i, (visits.get(i) ?? 0) + 1)
    const r = {...source, headers: structuredClone(source.headers)}
    const report = {name: fullName(r), method: r.method, tests: [], logs: [], ok: false}
    try {
      await runOne(r, c, shared, {timeout, signal, scripts, redirects, jar}, report)
    } catch (e) {
      signal.throwIfAborted()
      report.error = e.message
    }
    // Nunca salir de la selección explícita ni permitir saltos sin límite.
    let next = i + 1,
      invalid = false
    const target = report.nextRequest
    if (!report.error && !c.singleSelection && target !== undefined) {
      if (target === null) next = c.items.length
      else {
        let matches = c.items.filter(item => (item.postmanId ?? item.id) === target)
        if (!matches.length) matches = c.items.filter(item => item.name === target || fullName(item) === target)
        if (matches.length !== 1) {
          report.error = 'Destino de setNextRequest ausente o ambiguo. Usa un ID de solicitud único.'
          invalid = true
        } else next = c.items.indexOf(matches[0])
      }
    }
    remaining--
    if ((remaining <= 0 && next < c.items.length) || visits.get(next) >= 10) {
      report.error = 'Límite de setNextRequest alcanzado (10 visitas por solicitud o 100 pasos adicionales).'
      invalid = true
    }
    if (invalid) report.ok = false
    await onResult(report)
    if (!report.ok) {
      ok = false
      if (failFast || invalid) break
    }
    i = next
  }
  return ok
}

export function asJSON(report) {
  const {data, ...rest} = report
  return data === undefined ? rest : {...rest, body: Buffer.from(data, 'base64').toString('utf8')}
}
