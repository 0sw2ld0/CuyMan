import {cookieJar} from './cookies.js'
import {send} from './http.js'
import {runScripts} from './scripts.js'
import {activeScripts, applyScript, scriptInput, assign} from './public/runner.js'
import {withAuth} from './public/auth.js'
import {
  binaryFile,
  importCollection,
  importEnv,
  isLive,
  prepare,
  request,
  pair,
  part,
  methods,
  sendOptions,
  uid
} from './public/model.js'
import {fullName, runSteps} from './public/run-steps.js'
import {multipart} from './public/transport.js'
import {folderList} from './public/tree.js'

export {fullName}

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

export function select(doc, name, folder) {
  const {collection: c, warnings} = importCollection(doc)
  if (folder) {
    const found = folderList(c).filter(f => f.name === folder || f.path === folder)
    if (found.length !== 1) throw new Error('Carpeta ausente o ambigua. Usa su ruta completa, como «Grupo / Subgrupo».')
    c.items = found[0].requests
  }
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

// Archivo que se envía tal cual como cuerpo.
export function attachBody(r, file) {
  if (['GET', 'HEAD'].includes(r.method)) throw new Error(r.method + ' no admite cuerpo.')
  if (!['Ninguno', 'binary'].includes(r.format)) throw new Error('La solicitud ya tiene otro tipo de cuerpo.')
  r.format = 'binary'
  r.file = binaryFile(file.name, [file])
}

// Envía una solicitud con sus scripts. `r` se modifica. `bearer` sustituye su autorización, `onChange` recibe las
// variables que cambian los scripts y `onSend`, la petición ya resuelta.
export async function runRequest(
  r,
  c,
  scopes,
  {timeout = 30, signal, scripts, redirects, jar: saved, iteration, bearer, limit, onChange, onSend},
  output
) {
  const options = sendOptions(r, {redirects, cookies: !!saved})
  const jar = options.cookies ? saved : undefined
  const events = scripts ? activeScripts(r, c) : []
  async function phase(listen, prepared, result) {
    const selected = events.filter(s => s.listen === listen)
    if (!selected.length) return
    const input = scriptInput({r, scopes, scripts: selected, timeout, prepared, result, iteration})
    const out = await runScripts(input, signal, {jar, redirects: options.redirects})
    applyScript(out, r, scopes, prepared, onChange)
    output.tests.push(...out.tests)
    output.logs.push(...out.logs)
    if (out.nextRequest !== undefined) output.nextRequest = out.nextRequest
    return out.skipped
  }
  if (isLive(r)) {
    if (c?.singleSelection)
      throw new Error('WebSocket, Socket.IO, MQTT y gRPC solo están disponibles en la app de CuyMan.')
    output.logs.push('WebSocket, Socket.IO, MQTT y gRPC solo se abren en la app.')
    output.skipped = output.ok = true
    return
  }
  if (await phase('prerequest')) {
    output.skipped = true
    output.ok = !output.tests.some(t => t.ok === false)
    return
  }
  if (bearer) {
    r.auth = {type: 'none'}
    r.headers = r.headers.filter(h => h.key.trim().toLowerCase() !== 'authorization')
  }
  const payload = prepare(withAuth(r, c), {vars: Object.values(scopes).flat()}, timeout)
  if (bearer) payload.headers.push(['Authorization', 'Bearer ' + bearer])
  onSend?.(payload)
  if (payload.parts) {
    const form = multipart(payload.parts)
    payload.headers.push(['Content-Type', form.headers.get('content-type')])
    payload.body = Buffer.from(await form.arrayBuffer())
  } else if (payload.file) {
    payload.body = Buffer.from(await payload.file.arrayBuffer())
    delete payload.file
  }
  const res = await send({...payload, redirects: options.redirects}, signal, limit, {jar})
  const text = Buffer.from(res.data, 'base64').toString('utf8')
  Object.assign(output, res)
  await phase('test', payload, {...res, text})
  output.ok = res.status < 400 && !output.tests.some(t => t.ok === false)
}

// Solo se comparten variables y cookies entre solicitudes de la misma ejecución. `rows` son los datos de cada
// iteración, en el formato de readData.
export async function runCollection(c, options = {}, onResult) {
  const {
    env,
    vars = {},
    timeout = 30,
    scripts,
    failFast,
    signal = new AbortController().signal,
    redirects = false,
    cookies = true,
    rows = [],
    iterations = rows.length || 1,
    delay
  } = options
  const jar = cookies ? cookieJar() : undefined
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 120)
    throw new Error('El tiempo de espera debe ser de 1 a 120 segundos.')
  const environment = env ? importEnv(env).vars : []
  for (const [key, value] of Object.entries(vars)) assign(environment, key, String(value))
  const shared = {globals: [], collection: structuredClone(c.vars ?? []), environment, data: [], local: []}
  for (const r of c.items) {
    if (scripts === undefined && activeScripts(r, c).length)
      throw new Error('Revisa los scripts y elige --scripts o --skip-scripts.')
    const files = {
      'form-data': r.parts.filter(p => p.enabled && p.type === 'file'),
      binary: [r.file ?? {files: []}]
    }[r.format]
    if (files?.some(p => !p.files.length)) {
      throw new Error('Faltan archivos adjuntos para «' + fullName(r) + '».')
    }
  }
  const plan = {single: c.singleSelection, failFast, signal, iterations, delay, rows}
  return runSteps(
    c.items,
    plan,
    (source, report, {row, ...iteration}) => {
      if (row) shared.data = structuredClone(row)
      const r = {...source, headers: structuredClone(source.headers)}
      return runRequest(r, c, shared, {timeout, signal, scripts, redirects, jar, iteration}, report)
    },
    onResult
  )
}

export function asJSON(report) {
  const {data, ...rest} = report
  return data === undefined ? rest : {...rest, body: Buffer.from(data, 'base64').toString('utf8')}
}
