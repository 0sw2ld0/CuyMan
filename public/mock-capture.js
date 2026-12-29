// Convierte llamadas ya ejecutadas en rutas del servidor simulado, y prepara un entorno que apunta a él.
import {assign} from './runner.js'
import {uid} from './model.js'
import {t} from './i18n.js'

const limit = 1024 * 1024
const maxRoutes = 100
const typeOf = headers =>
  String((headers ?? []).find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase()

// `call` es {name, method, url, status, headers, body}. Sin `body`, `problem` dice por qué no se puede simular.
export function mockRoute(call) {
  const fail = problem => ({problem: call.name + ' · ' + problem})
  if (call.problem) return fail(call.problem)
  if (!URL.canParse(call.url) || !(call.status >= 200 && call.status <= 599)) return fail(t('No tuvo respuesta.'))
  const {origin, pathname} = new URL(call.url)
  const body = typeof call.body === 'string' ? call.body : JSON.stringify(call.body, null, 2)
  if (new Blob([body]).size > limit) return fail(t('La respuesta supera 1 MiB.'))
  const type = typeOf(call.headers)
  let json = !type || /json/.test(type)
  try {
    JSON.parse(body)
  } catch {
    json = false
  }
  const row = {method: call.method, path: pathname.replace(/^\/{2,}/, '/'), status: call.status, delay: 0}
  Object.assign(row, {initialFailures: 0, failureStatus: 503, json, body, source: origin})
  if (!json && type) row.type = type
  return {row}
}

const key = r => r.method + ' ' + r.path
// Una ruta tiene una sola respuesta: de las llamadas repetidas queda la última correcta. Sustituye las que ya había.
export function captureRoutes(calls, current = []) {
  const found = new Map()
  const skipped = []
  let repeated = 0
  for (const call of calls) {
    const {row, problem} = mockRoute(call)
    if (problem) {
      skipped.push(problem)
      continue
    }
    const old = found.get(key(row))
    if (old) repeated++
    if (!old || row.status < 400 || old.status >= 400) found.set(key(row), row)
  }
  const rows = new Map([...current.map(r => [key(r), r]), ...found])
  const list = [...rows.values()]
  const extra = Math.max(0, list.length - maxRoutes)
  if (extra) skipped.push(t('Solo caben {n} rutas.', {n: maxRoutes}))
  return {rows: list.slice(0, maxRoutes), first: [...found.values()][0], added: found.size - extra, repeated, skipped}
}

// Una llamada del historial de un flujo.
export function flowCall({event, details}, node) {
  const {request, response, recordBody} = details ?? {}
  const name = event.step
  if (!details) return {name, problem: t('El detalle de este paso ya no está guardado.')}
  if (!request || !response?.status) return {name, problem: t('No tuvo respuesta.')}
  if (recordBody === false) return {name, problem: t('El paso no guarda cuerpos en el historial.')}
  const {status, headers, body = ''} = response
  return {name: name ?? node?.name, method: request.method, url: request.url, status, headers, body}
}

const prefix = 'Mock · '
// Copia un entorno cambiando las direcciones simuladas por la del servidor local. Las variables de las colecciones y
// las globales también cuentan: el entorno tiene prioridad sobre ellas.
export function mockEnvironment(db, origins, target, name) {
  const chosen = db.envs.find(e => e.name === name) ?? db.envs.find(e => e.id === db.envId)
  const original = chosen?.name.startsWith(prefix) && db.envs.find(e => prefix + e.name === chosen.name)
  const base = original || chosen
  const own = base?.vars ?? []
  const seen = new Set(own.filter(v => v.enabled).map(v => v.key))
  const outside = [...db.collections.flatMap(c => c.vars ?? []), ...(db.globals ?? [])].filter(v => {
    if (!v.enabled || seen.has(v.key)) return false
    seen.add(v.key)
    return true
  })
  const used = new Set()
  const changed = []
  for (const {key, value, enabled} of [...own, ...outside]) {
    const text = String(value ?? '').trim()
    const origin = enabled && origins.find(o => text === o || ['/', '?', '#'].some(end => text.startsWith(o + end)))
    if (!origin) continue
    used.add(origin)
    changed.push([key, target + text.slice(origin.length)])
  }
  const title = base?.name.startsWith(prefix) ? base.name : prefix + (base?.name ?? 'Local')
  let env = db.envs.find(e => e.name === title)
  if (!env && changed.length) {
    env = {id: uid(), name: title, vars: structuredClone(own)}
    db.envs.push(env)
  }
  for (const [name, value] of changed) assign(env.vars, name, value)
  return {env, changed: changed.length, literal: origins.filter(o => !used.has(o))}
}
