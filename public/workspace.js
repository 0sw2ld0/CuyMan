// Espacio de trabajo en un archivo: colecciones, entornos, globales y flujos, con los enlaces entre ellos.
import {isReference} from './auth.js'
import {sensitive} from './flow-vars.js'
import {exportCollection, exportEnv, importCollection, importEnv, storableCollection, uid} from './model.js'
import {redactor} from './redact-request.js'
import {syncRequests} from './flow-requests.js'
import {orderedItems} from './tree.js'
import {t} from './i18n.js'

export const workspaceFormat = 'cuyman.workspace'
const limits = {collections: 50, environments: 50, flows: 100}

const variableNames = value => [...JSON.stringify(value).matchAll(/{{\s*([^{}]+?)\s*}}/g)].map(([, key]) => key)

// `hidden` acumula dónde se quitó un valor, nunca el valor.
function maskRows(rows, place, hidden) {
  for (const row of rows ?? []) {
    if (!row.value || isReference(row.value) || !(row.type === 'secret' || sensitive.test(row.key))) continue
    row.value = ''
    hidden.push(place + ' · ' + row.key)
  }
}
// Los ejemplos conservan la forma de la respuesta. La solicitud original puede llevar credenciales, así que no viaja.
function maskExample(example) {
  const {name, status, code, header, body, _postman_previewlanguage} = example
  const redact = (key, value) => (sensitive.test(key) && value !== '' && value != null ? '***' : value)
  let text = body
  try {
    text = JSON.stringify(JSON.parse(body, redact), null, 2)
  } catch {}
  const headers = Array.isArray(header) ? header.map(h => ({...h, value: redact(h.key, h.value)})) : []
  return {name, status, code, _postman_previewlanguage, header: headers, cookie: [], body: text}
}
function maskCollection(source, hidden) {
  const c = structuredClone(source)
  maskRows(c.vars, c.name, hidden)
  for (const r of c.items) {
    const place = c.name + ' / ' + r.name
    const {rows, url, body} = redactor(new Set(variableNames(r)), key => hidden.push(place + ' · ' + key))
    r.url = url(r.url)
    rows([r.headers, r.parts, r.encoded, r.pathVars, r.disabled])
    if (r.format !== 'graphql') r.body = body(r.body)
    if (r.graphVars) r.graphVars = body(r.graphVars)
    if (r.examples) r.examples = r.examples.map(maskExample)
  }
  return c
}

// `flows` son {flow, document}: el flujo guardado y su archivo para compartir, que ya va sin datos privados.
export function exportWorkspace({name, collections, envs, globals, flows, secrets}) {
  const hidden = []
  const vars = structuredClone(globals)
  const environments = structuredClone(envs)
  if (!secrets) {
    maskRows(vars, t('Globales'), hidden)
    for (const env of environments) maskRows(env.vars, env.name, hidden)
  }
  const position = new Map(collections.map((c, i) => [c.id, {index: i, ids: orderedItems(c).map(r => r.id)}]))
  const document = {
    format: workspaceFormat,
    version: 1,
    name,
    collections: collections.map(c => exportCollection(storableCollection(secrets ? c : maskCollection(c, hidden)))),
    environments: environments.map(exportEnv),
    globals: vars,
    flows: flows.map(({flow, document: {schedule, ...own}}) => {
      // Un flujo recuerda de qué solicitud sale cada paso por su posición: los identificadores cambian al importar.
      const links = {}
      for (const {id, request} of flow.nodes) {
        const place = position.get(request?.collectionId)
        const item = place?.ids.indexOf(request.id) ?? -1
        if (item >= 0) links[id] = [place.index, item]
      }
      const environment = envs.findIndex(e => e.id === flow.scope?.environment?.id)
      return {document: own, links, ...(environment >= 0 ? {environment} : {})}
    })
  }
  return {document, hidden}
}

const list = (value, name) => {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > limits[name]) throw new Error(t('Espacio de trabajo no válido.'))
  return value
}
// Los scripts llegan desactivados: importCollection marca la colección como importada.
export function readWorkspace(document) {
  if (document?.format !== workspaceFormat) throw new Error(t('Espacio de trabajo no válido.'))
  if (document.version !== 1) throw new Error(t('Este archivo es de una versión más nueva de CuyMan. Actualízala.'))
  const globals = importEnv({name: 'globales', values: document.globals ?? []}).vars
  return {
    name: String(document.name ?? '').slice(0, 100) || t('Espacio de trabajo'),
    collections: list(document.collections, 'collections').map(doc => importCollection(doc).collection),
    envs: list(document.environments, 'environments').map(importEnv),
    globals,
    flows: list(document.flows, 'flows').map(row => {
      if (typeof row?.document?.flow?.name !== 'string') throw new Error(t('Espacio de trabajo no válido.'))
      return {
        name: row.document.flow.name,
        document: row.document,
        links: row.links ?? {},
        environment: row.environment
      }
    })
  }
}

export function freeName(name, taken) {
  const names = new Set(taken)
  let free = name
  for (let i = 2; names.has(free); i++) free = name.slice(0, 88) + ' (' + i + ')'
  return free
}

// Añade lo elegido sin tocar lo que ya había. De las globales solo entran las que faltan.
export function mergeWorkspace(db, {collections, envs, globals}) {
  for (const c of collections)
    db.collections.push(
      Object.assign(c, {
        name: freeName(
          c.name,
          db.collections.map(o => o.name)
        )
      })
    )
  for (const env of envs)
    db.envs.push(
      Object.assign(env, {
        name: freeName(
          env.name,
          db.envs.map(o => o.name)
        )
      })
    )
  db.globals ??= []
  const known = new Set(db.globals.map(v => v.key))
  const fresh = globals.filter(v => v.key && !known.has(v.key))
  db.globals.push(...fresh)
  return {globals: fresh.length, kept: globals.length - fresh.length}
}

// Vuelve a unir los pasos con las solicitudes y el entorno recién importados. Lo que no se importó sigue con su copia.
export function relinkFlow(draft, {links, environment}, {collections, envs}, db) {
  draft.id = uid()
  Object.assign(draft, {enabled: false})
  for (const n of draft.nodes) {
    if (!n.request) continue
    n.request.scripts = false
    const [collection, item] = Array.isArray(links[n.id]) ? links[n.id] : []
    const c = collections[collection]
    const r = c && orderedItems(c)[item]
    if (r) Object.assign(n.request, {id: r.id, collectionId: c.id, collection: c.name})
    if (r) n.collectionId = c.id
  }
  syncRequests(draft, db, envs[environment]?.id)
  return draft
}
