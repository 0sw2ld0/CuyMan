// Solicitudes de tus colecciones como pasos de un flujo. El paso guarda una copia completa, porque el flujo también
// se ejecuta sin la interfaz, y se actualiza desde la colección al guardar, probar o ejecutar.
import {authName, vaultName, withAuth} from './auth.js'
import {html} from './html.js'
import {t} from './i18n.js'
import {isLive, pair, sendDefaults, sendOptions, storable} from './model.js'
import {activeScripts} from './runner.js'

const itemKeys =
  'id postmanId name method url disabled headers parts events format body auth encoded pathVars graphVars operationName'
const sorted = rows => (rows ?? []).filter(v => v.enabled && v.key).map(v => pair(v.key, String(v.value ?? '')))

// Por qué una solicitud no puede ser un paso, o nada si puede.
export function linkProblem(r, c) {
  if (isLive(r)) return t('Los flujos admiten solo solicitudes HTTP.')
  if (!r.url.trim()) return t('Le falta la URL.')
  if (!['GET', 'HEAD'].includes(r.method)) {
    if (r.format === 'binary' || (r.format === 'form-data' && r.parts?.some(p => p.enabled && p.type === 'file')))
      return t('Los flujos no guardan archivos adjuntos.')
  }
  if (Object.values(withAuth(r, c).auth ?? {}).some(vaultName))
    return t('Los flujos no usan el Llavero. Guarda la credencial en una variable.')
}

function snapshot(r, c, db) {
  const own = {...storable({...withAuth(r, c)}), events: activeScripts(r, c)}
  const item = Object.fromEntries(
    itemKeys
      .split(' ')
      .filter(key => own[key] !== undefined)
      .map(key => [key, own[key]])
  )
  item.url = r.url.trim()
  item.disabled ??= []
  item.parts = item.format === 'form-data' ? item.parts.filter(p => p.type === 'text') : []
  if (item.format === 'binary') Object.assign(item, {format: 'Ninguno', body: ''})
  item.events = item.events.map(({listen, code, label}) => ({listen, code, label}))
  item.settings = sendOptions(r, sendDefaults(db))
  return item
}

export function linkStep(n, r, c, db, scripts) {
  const problem = linkProblem(r, c)
  if (problem) throw new Error(r.name + ' · ' + problem)
  Object.assign(n, {
    name: r.name.slice(0, 100) || r.method,
    headers: '{}',
    body: '',
    bindings: {},
    forEach: null,
    collectionId: c.id,
    request: {id: r.id, collectionId: c.id, collection: c.name, scripts, item: snapshot(r, c, db)}
  })
  n.method = n.request.item.method
  n.url = n.request.item.url
}

export function sourceOf(n, db) {
  const c = db.collections.find(c => c.id === n.request?.collectionId)
  const r = c?.items.find(r => r.id === n.request.id)
  return r && {r, c}
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
export function outdated(n, db) {
  const source = sourceOf(n, db)
  return !!source && !linkProblem(source.r, source.c) && !same(snapshot(source.r, source.c, db), n.request.item)
}

// Pasos cuya solicitud cambió en la colección después de copiarla.
export const outdatedSteps = (flow, db) => flow.nodes.filter(n => n.request && outdated(n, db))

function readScope(flow, db, envId) {
  const old = flow.scope ?? {}
  const env = db.envs.find(e => e.id === (envId ?? old.environment?.id ?? db.envId))
  const collections = {}
  for (const {request} of flow.nodes) {
    if (!request?.collectionId) continue
    const c = db.collections.find(c => c.id === request.collectionId)
    const vars = c ? sorted(c.vars) : (old.collections?.[request.collectionId]?.vars ?? [])
    collections[request.collectionId] = {name: c?.name ?? request.collection, vars}
  }
  return {
    globals: sorted(db.globals),
    // Si el entorno se eliminó, el flujo conserva su última copia.
    environment: env ? {id: env.id, name: env.name, vars: sorted(env.vars)} : old.environment,
    collections
  }
}

// Actualiza las copias del flujo con lo guardado en las colecciones y el entorno. Devuelve si algo cambió.
export function syncRequests(flow, db, envId) {
  if (!flow.nodes.some(n => n.request)) {
    const had = !!flow.scope
    delete flow.scope
    return had
  }
  let changed = false
  for (const n of flow.nodes) {
    if (!n.request || !outdated(n, db)) continue
    const {r, c} = sourceOf(n, db)
    n.request = {...n.request, collection: c.name, item: snapshot(r, c, db)}
    n.method = n.request.item.method
    n.url = n.request.item.url
    changed = true
  }
  const scope = readScope(flow, db, envId)
  if (!same(scope, flow.scope)) {
    flow.scope = scope
    changed = true
  }
  return changed
}

// Resumen para el panel y las tarjetas.
export function requestParts({item}) {
  const auth = item.auth.type === 'none' ? '' : authName(item.auth.type)
  const format = ['GET', 'HEAD', undefined].includes(item.method) || item.format === 'Ninguno' ? '' : t(item.format)
  const scripts = item.events.length
  return [format, auth, scripts ? t(scripts === 1 ? '{n} script' : '{n} scripts', {n: scripts}) : ''].filter(Boolean)
}
export const scriptList = ({item}) =>
  html`${item.events.map(
    e =>
      html`<p><b>${e.label}</b> · ${e.listen === 'test' ? t('Después de responder') : t('Antes de enviar')}</p><pre class="wfPreview">${e.code}</pre>`
  )}`

// De dónde saldrá una variable sin vincular.
export function variableOrigin(flow, n, key) {
  const {globals = [], environment, collections = {}} = flow.scope ?? {}
  const own = collections[n.request.collectionId]
  const places = [
    [environment?.vars, t('Entorno · {name}', {name: environment?.name})],
    [own?.vars, t('Colección · {name}', {name: own?.name})],
    [globals, t('Globales')]
  ]
  const found = places.find(([vars]) => vars?.some(v => v.key === key))
  if (found) return found[1]
  const names = flow.nodes.filter(p => p.request?.scripts && p.request.item.events.some(e => e.code.includes(key)))
  if (names.length) return t('Script de {name}', {name: names[0].name})
}
