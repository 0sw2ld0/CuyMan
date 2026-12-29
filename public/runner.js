import {pair, scriptGroups, params, updateQuery} from './model.js'

// Los scripts importados esperan a que alguien los revise, salvo que haya confiado en toda la colección.
export const needsReview = (c, r) => !!(c?.imported || r?.imported) && !c?.trusted

export function activeScripts(request, collection) {
  return scriptGroups(request, collection)
    .flatMap(group => group.events.map(event => ({...event, label: event.label ?? group.label})))
    .filter(event => !event.disabled && event.code.trim())
}

// Variables globales que dejaron los scripts previos de cada solicitud para los de después de responder.
const sharedGlobals = new WeakMap()

export function scriptInput({r, scopes, scripts, timeout, prepared, result, iteration}) {
  const list = headers => headers.map(([key, value]) => ({key, value}))
  const request = {
    id: r.postmanId ?? r.id,
    name: r.name,
    method: r.method,
    url: prepared?.url ?? r.url,
    query: params(prepared ? {url: prepared.url, disabled: []} : r).filter(p => p.enabled),
    pathVars: (r.pathVars ?? []).filter(p => p.enabled),
    mode: {'form-data': 'formdata', urlencoded: 'urlencoded', graphql: 'graphql', binary: 'file'}[r.format] ?? 'raw',
    encoded: r.format === 'urlencoded' ? r.encoded?.filter(p => p.enabled) : undefined,
    graphql:
      r.format === 'graphql'
        ? {query: r.body, variables: r.graphVars ?? '', operationName: r.operationName}
        : undefined,
    body: prepared?.body ?? (['Texto', 'JSON'].includes(r.format) ? r.body : ''),
    headers: prepared ? list(prepared.headers) : r.headers.filter(h => h.enabled)
  }
  const response = result && {
    status: result.status,
    reason: result.reason,
    text: result.text,
    ms: result.ms,
    size: result.size,
    headers: list(result.headers)
  }
  const shared = result ? sharedGlobals.get(r) : undefined
  return {scripts, phase: result ? 'test' : 'prerequest', request, response, scopes, timeout, iteration, shared}
}

export function assign(rows, key, value) {
  const index = rows.findIndex(h => h.key === key)
  if (value === null) {
    if (index >= 0) rows.splice(index, 1)
  } else if (index >= 0) Object.assign(rows[index], pair(key, value))
  else rows.push(pair(key, value))
}

export function applyScript(out, r, scopes, prepared, persistChange) {
  if (out.error) throw new Error(String(out.error))
  if (!prepared) {
    sharedGlobals.set(r, out.shared)
    r.headers = out.headers.map(h => pair(String(h.key), String(h.value)))
    if (['Texto', 'JSON'].includes(r.format)) r.body = String(out.body)
    const pairs = rows => rows.map(p => pair(String(p.key), String(p.value)))
    if (out.query)
      updateQuery(
        r,
        pairs(out.query).map((p, i) => {
          const raw = out.query[i].raw
          if (typeof raw === 'string') p.raw = raw
          return p
        })
      )
    if (out.pathVars) r.pathVars = pairs(out.pathVars)
    if (r.format === 'urlencoded' && out.encoded) r.encoded = pairs(out.encoded)
    if (r.format === 'graphql' && out.graphql) {
      r.body = String(out.graphql.query)
      r.graphVars =
        typeof out.graphql.variables === 'string' ? out.graphql.variables : JSON.stringify(out.graphql.variables)
      r.operationName = String(out.graphql.operationName ?? '')
    }
  }
  for (const [scope, key, value] of out.changes) {
    if (!Object.hasOwn(scopes, scope) || typeof key !== 'string' || !(value === null || typeof value === 'string'))
      continue
    assign(scopes[scope], key, value)
    persistChange?.(scope, key, value)
  }
}
