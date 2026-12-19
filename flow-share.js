import {randomUUID} from 'node:crypto'
import {validateFlow} from './workflows.js'
import {sensitive, requirements, dependencies} from './public/flow-vars.js'
import {readableNode, storedNode} from './public/flow-format.js'
import {t} from './public/i18n.js'

const format = 'cuyman.flow'
const pick = (source, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(source, k)).map(k => [k, source[k]]))
const variable = /^(?:(?:Bearer|Basic)\s+)?{{[^{}]+}}$/i
const validPath = p => Array.isArray(p) && p.every(k => typeof k === 'string')

// Solo se comparten campos de edición. El almacenamiento de cron contiene además
// históricos, respuestas y lotes pendientes que nunca se deben incluir aquí.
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
  const params = (match, sep, key, value) => {
    let decoded = key
    try {
      decoded = decodeURIComponent(key)
    } catch {}
    return sep + key + '=' + hide(decoded, value)
  }
  node.url = node.url.replace(/^(https?:\/\/)[^/?#]*@/i, '$1').replace(/([?&])([^=?&#]+)=([^&#]*)/g, params)
  if (node.method === 'GET' || node.method === 'HEAD') node.body = ''
  else if (node.body) {
    let changed = false
    try {
      const body = JSON.parse(node.body, (k, v) => {
        const safe = hide(k, v)
        if (safe !== v) changed = true
        return safe
      })
      if (changed) node.body = JSON.stringify(body)
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw new Error(t('Revisa la profundidad del JSON.'), {cause: error})
      node.body = node.body.replace(/(^|&)([^=&\s]+)=([^&]*)/g, params)
    }
  }
}

export function shareFlow({action, flow, document}) {
  const importing = action === 'importFlow'
  if (importing) {
    if (document?.format !== format || document.version !== 1)
      throw new Error(t('Selecciona un flujo CuyMan JSON de versión 1.'))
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
  const result = {format, version: 1, flow: {...copy, nodes: copy.nodes.map(readableNode)}}
  if (schedule) result.schedule = pick(schedule, ['cron', 'zone'])
  if (Buffer.byteLength(JSON.stringify(result)) > 2 * 1024 * 1024 - 1024) throw new Error(t('El flujo supera 2 MiB.'))
  const missing = [...new Set([...dependencies(draft).values()].flatMap(p => p.missing.map(m => m.key)))]
  return importing ? {draft, missing, hasSchedule: !!schedule} : {document: result, missing}
}
