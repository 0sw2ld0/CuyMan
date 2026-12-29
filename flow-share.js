import {randomUUID} from 'node:crypto'
import {validateFlow} from './workflows.js'
import {cleanAuth} from './public/auth.js'
import {sensitive, requirements, dependencies} from './public/flow-vars.js'
import {readableNode, storedNode} from './public/flow-format.js'
import {t} from './public/i18n.js'

const format = 'cuyman.flow'
const pick = (source, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(source, k)).map(k => [k, source[k]]))
const variable = /^(?:(?:Bearer|Basic)\s+)?{{[^{}]+}}$/i
const validPath = p => Array.isArray(p) && p.every(k => typeof k === 'string')

// Solo se comparten campos de edición. El almacenamiento de cron contiene además
// históricos, respuestas y lotes pendientes que nunca se deben incluir aquí.
const itemKeys =
  'name method url disabled headers parts events format body auth encoded pathVars graphVars operationName settings'
// La solicitud viaja con sus scripts, siempre desactivados: quien la recibe decide si los ejecuta.
function portableRequest({collection, item}) {
  const copy = structuredClone(pick(item ?? {}, itemKeys.split(' ')))
  copy.auth = cleanAuth(copy.auth)
  return {collection: typeof collection === 'string' ? collection.slice(0, 200) : '', scripts: false, item: copy}
}
function portableNode(source, ids) {
  const n = pick(source, ['id', 'type', 'x', 'y', 'name', 'success', 'error'])
  if (source.type === 'parallel')
    Object.assign(n, pick(source, ['join', 'branches', 'concurrency', 'retries', 'retryDelayMs', 'retryOverrides']))
  if (source.type === 'join') n.policy = source.policy
  if (source.type === 'condition') {
    n.mode = source.mode
    if (n.mode === 'refresh') n.tokenPath = source.tokenPath
    else Object.assign(n, pick(source, ['rule', 'codes', 'path', 'equals', 'attempts', 'delay']))
  }
  if (source.type === 'bash') {
    n.command = source.command
    n.cwd = source.cwd ?? ''
    if (typeof n.cwd !== 'string') throw new Error(t('Directorio de trabajo inválido.'))
  } else if (n.type === 'http' || (n.type === 'condition' && n.mode === 'refresh')) {
    Object.assign(n, pick(source, ['method', 'url', 'headers', 'body', 'threshold', 'slowAsError', 'recordBody']))
    if (typeof n.slowAsError !== 'boolean') n.slowAsError = false
    if (typeof n.recordBody !== 'boolean') n.recordBody = true
    if (n.type === 'http' && source.request !== undefined) n.request = portableRequest(source.request)
  }
  if (source.forEach != null) {
    n.forEach = pick(source.forEach, ['from', 'path', 'concurrency', 'limit', 'retries', 'retryDelayMs'])
  }
  if (source.bindings) {
    const entries = []
    for (const {key, automatic} of requirements(n)) {
      if (automatic || !Object.hasOwn(source.bindings, key)) continue
      const b = source.bindings[key]
      if (!b?.from) {
        entries.push([key, {value: ''}])
        continue
      }
      if (!ids.has(b.from) || !['output', 'status', 'json'].includes(b.field))
        throw new Error(t('Revisa el origen de {variable}.', {variable: '{{' + key + '}}'}))
      const binding = {from: b.from, field: b.field}
      if (b.field === 'json') {
        if (typeof b.path !== 'string' && !validPath(b.path)) throw new Error(t('Ruta JSON inválida.'))
        binding.path = b.path
        if (b.encodeQuery === true) binding.encodeQuery = true
      }
      entries.push([key, binding])
    }
    n.bindings = Object.fromEntries(entries)
  }
  return n
}

// Sustituye los valores privados por variables. Una solicitud de colección guarda sus campos en `request.item`.
function redactRequest(node) {
  const keys = new Set(requirements(node).map(i => i.key))
  function placeholder(key) {
    const base = 'local_' + key.replace(/[^a-zA-Z0-9_]/g, '_')
    let name = base,
      i = 0
    while (keys.has(name)) name = base + ++i
    keys.add(name)
    return '{{' + name + '}}'
  }
  function hide(key, value) {
    if (!sensitive.test(key) || value == null || value === '' || (typeof value === 'string' && variable.test(value)))
      return value
    const prefix = typeof value === 'string' ? value.match(/^(Bearer|Basic)\s+/i)?.[0] : ''
    return (prefix || '') + placeholder(key)
  }
  const headers = JSON.parse(node.headers || '{}')
  for (const [key, value] of Object.entries(headers)) headers[key] = hide(key, value)
  node.headers = JSON.stringify(headers, null, 2)
  const {item} = node.request ?? {}
  for (const rows of [item?.headers, item?.parts, item?.encoded, item?.pathVars, item?.disabled])
    for (const row of rows ?? []) {
      row.value = hide(row.key, row.value)
      delete row.raw
    }
  const params = (match, sep, key, value) => {
    let decoded = key
    try {
      decoded = decodeURIComponent(key)
    } catch {}
    return sep + key + '=' + hide(decoded, value)
  }
  node.url = node.url.replace(/^(https?:\/\/)[^/?#]*@/i, '$1').replace(/([?&])([^=?&#]+)=([^&#]*)/g, params)
  if (node.method === 'GET' || node.method === 'HEAD') node.body = ''
  else node.body = hideBody(node.body)
  if (item) {
    item.url = node.url
    item.body = item.format === 'graphql' ? item.body : hideBody(item.body)
    if (item.graphVars) item.graphVars = hideBody(item.graphVars)
  }
  function hideBody(text) {
    if (!text) return text
    let changed = false
    try {
      const body = JSON.parse(text, (k, v) => {
        const safe = hide(k, v)
        if (safe !== v) changed = true
        return safe
      })
      return changed ? JSON.stringify(body) : text
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw new Error(t('Revisa la profundidad del JSON.'), {cause: error})
      return text.replace(/(^|&)([^=&\s]+)=([^&]*)/g, params)
    }
  }
}

export function shareFlow({action, flow, document}) {
  const importing = action === 'importFlow'
  if (importing) {
    if (document?.format !== format || ![1, 2].includes(document.version))
      throw new Error(t('Selecciona un flujo CuyMan JSON de versión 1 o 2.'))
    // Los archivos nuevos traen cabeceras y cuerpos JSON como objetos; los anteriores, como texto.
    flow = Array.isArray(document.flow?.nodes)
      ? {...document.flow, nodes: document.flow.nodes.map(storedNode)}
      : document.flow
  }
  if (!Array.isArray(flow?.nodes) || !flow.nodes.length || flow.nodes.length > 60)
    throw new Error(t('Configuración de flujo no válida.'))
  const schedule = importing ? document.schedule : flow.enabled ? flow : null
  if (schedule && (typeof schedule.cron !== 'string' || typeof schedule.zone !== 'string'))
    throw new Error(t('Horario no válido.'))
  const ids = new Set(flow.nodes.map(n => n?.id))
  const copy = {...pick(flow, ['name', 'entry', 'timeout']), nodes: flow.nodes.map(n => portableNode(n, ids))}
  const draft = {
    ...copy,
    id: randomUUID(),
    enabled: false,
    mac: false,
    cron: schedule?.cron ?? '*/15 * * * *',
    zone: schedule?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  }
  validateFlow(draft, {partial: true})
  for (const n of copy.nodes)
    if (n.type === 'http' || (n.type === 'condition' && n.mode === 'refresh')) redactRequest(n)
  // Una versión anterior de CuyMan enviaría solo la URL de las solicitudes de colección: con otro número no abre el archivo.
  const version = copy.nodes.some(n => n.request) ? 2 : 1
  const result = {format, version, flow: {...copy, nodes: copy.nodes.map(readableNode)}}
  if (schedule) result.schedule = pick(schedule, ['cron', 'zone'])
  if (Buffer.byteLength(JSON.stringify(result)) > 2 * 1024 * 1024 - 1024) throw new Error(t('El flujo supera 2 MiB.'))
  const needs = [...dependencies(draft).values()]
  const missing = [...new Set(needs.flatMap(p => p.missing.map(m => m.key)))]
  // Las que cada persona debe tener en su entorno.
  const external = [
    ...new Set(needs.flatMap(p => p.needs.filter(i => i.optional && !i.automatic && !i.binding).map(i => i.key)))
  ]
  return importing ? {draft, missing, external, hasSchedule: !!schedule} : {document: result, missing, external}
}
