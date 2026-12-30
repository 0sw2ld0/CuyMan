// Solicitudes de una colección usadas como pasos de un flujo, con su autorización, sus formularios y sus scripts.
import {runRequest} from './client.js'
import {cookieJar} from './cookies.js'
import {requirements} from './public/flow-vars.js'
import {masker} from './public/masker.js'
import {methods} from './public/model.js'
import {assign} from './public/runner.js'
import {t} from './public/i18n.js'

const isRows = rows => Array.isArray(rows) && rows.every(r => typeof r?.key === 'string' && typeof r.value === 'string')

export function validateRequest(n, flow) {
  const {item, scripts} = n.request ?? {}
  const fail = () => {
    throw new Error(t('Revisa la solicitud de {name}', {name: n.name}))
  }
  if (!item || typeof item !== 'object' || typeof scripts !== 'boolean') fail()
  // El canvas muestra estos dos campos: deben ser los que se envían.
  if (item.method !== n.method || item.url !== n.url) fail()
  if (!methods.includes(item.method) || typeof item.url !== 'string' || !item.url.trim()) fail()
  if (typeof item.body !== 'string' || typeof item.format !== 'string' || typeof item.auth?.type !== 'string') fail()
  if (item.auth.type === 'inherit' || !Array.isArray(item.disabled)) fail()
  for (const rows of [item.headers, item.parts, item.encoded ?? [], item.pathVars ?? []]) if (!isRows(rows)) fail()
  if (item.format === 'binary' || item.parts.some(p => p.type !== 'text')) fail()
  if (!Array.isArray(item.events) || item.events.some(e => typeof e?.code !== 'string')) fail()
  const {globals = [], environment, collections = {}} = flow.scope ?? {}
  const scopes = [globals, environment?.vars ?? [], ...Object.values(collections).map(c => c?.vars)]
  if (!scopes.every(isRows)) throw new Error(t('Revisa las variables del flujo.'))
}

// Variables y cookies que comparten los pasos de una ejecución. `changes` son los cambios que hicieron los scripts
// de una anterior: [ámbito, clave, valor, colección].
export function flowState(flow, {changes = [], jar = cookieJar()} = {}) {
  const {globals = [], environment, collections = {}} = flow.scope ?? {}
  const rows = {globals: structuredClone(globals), environment: structuredClone(environment?.vars ?? []), local: []}
  const own = new Map(Object.entries(collections).map(([id, c]) => [id, structuredClone(c.vars ?? [])]))
  const vars = id => {
    if (!own.has(id)) own.set(id, [])
    return own.get(id)
  }
  const made = new Map()
  function set(scope, key, value, id = '') {
    const target = scope === 'collection' ? vars(id) : Object.hasOwn(rows, scope) ? rows[scope] : undefined
    if (!target || typeof key !== 'string' || (value !== null && typeof value !== 'string')) return
    assign(target, key, value)
    made.set(JSON.stringify([scope, scope === 'collection' ? id : '', key]), [scope, key, value, id])
  }
  for (const change of changes) set(...change)
  return {
    jar,
    environment: environment?.name,
    set,
    get changes() {
      return [...made.values()]
    },
    // Cada petición trabaja con su copia: dos ramas o elementos a la vez no se pisan las variables.
    fork: (id, data) =>
      structuredClone({
        globals: rows.globals,
        collection: vars(id),
        environment: rows.environment,
        data,
        local: rows.local
      })
  }
}

// Con qué configuración se envió, sin valores: el doctor del historial explica con esto por qué falló un paso.
function describeSetup(n, scopes, environment, bearer) {
  const {item, scripts} = n.request
  const values = new Map(
    Object.values(scopes)
      .flat()
      .filter(v => v.enabled)
      .map(v => [v.key, v.value])
  )
  const keys = requirements(n).map(row => row.key)
  return {
    environment,
    auth: bearer ? 'bearer' : item.auth.type,
    scripts: {total: item.events.length, on: scripts},
    missing: keys.filter(key => !values.has(key)),
    empty: keys.filter(key => values.has(key) && !values.get(key).trim())
  }
}

// Un script puede escribir en la consola el token que acaba de recibir, y el historial se guarda en el disco.
function hideSecrets(report, scopes, {headers = [], credentials} = {}) {
  if (!report.logs.length && !report.tests.some(row => row.error)) return
  const mask = masker(Object.values(scopes).flat())
  for (const [name, value] of headers) mask.header(name, String(value), credentials)
  try {
    mask.data(JSON.parse(Buffer.from(report.data, 'base64').toString('utf8')))
  } catch {
    // Sin respuesta o sin JSON quedan los secretos de las variables.
  }
  const hide = value => mask.seal(mask.text(String(value).slice(0, 8192)))
  report.logs = report.logs.slice(0, 100).map(hide)
  report.tests = report.tests.map(row => (row.error ? {...row, error: hide(row.error)} : row))
}

export async function requestStep(n, vars, state, {timeout, ...options}) {
  const {item, collectionId = '', scripts} = n.request
  const data = Object.entries(vars).map(([key, value]) => ({key, value, enabled: true}))
  const report = {tests: [], logs: []}
  const scopes = state.fork(collectionId, data)
  // Justo antes de enviar: el script previo ya pudo dar valor a las variables.
  const describe = () => (report.setup ??= describeSetup(n, scopes, state.environment, !!options.bearer))
  let sent
  const sending = runRequest(
    structuredClone(item),
    undefined,
    scopes,
    {
      ...options,
      onSend(payload) {
        describe()
        sent = payload
        options.onSend?.(payload)
      },
      timeout: Math.min(timeout, 120),
      scripts,
      redirects: item.settings?.redirects ?? true,
      jar: state.jar,
      onChange: (scope, key, value) => state.set(scope, key, value, collectionId)
    },
    report
  )
  try {
    await sending
  } catch (e) {
    describe()
    hideSecrets(report, scopes, sent)
    // Sus pruebas y su consola explican el fallo mejor que el mensaje solo.
    throw Object.assign(e, {report})
  }
  describe()
  hideSecrets(report, scopes, sent)
  return report
}
