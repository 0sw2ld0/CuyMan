import {dynamicNames} from './dynamic.js'
import {t} from './i18n.js'

export const sensitive = /authorization|cookie|token|secret|password|passwd|clave|api[-_]?key|signature|credential/i

// Los flujos de 0.19 usaban los dos puertos HTTP para las ramas A y B.
export function routes(n) {
  if (n.type === 'parallel') return n.branches ?? {A: n.success, B: n.error}
  return {success: n.success, error: n.error}
}

export function destinations(n) {
  return Object.values(routes(n))
}

export function setRoute(n, key, id) {
  if (n.type !== 'parallel') {
    n[key] = id
    return
  }
  n.branches = {...routes(n), [key]: id}
  delete n.success
  delete n.error
}

// Las claves de las ramas restantes no cambian al retirar otra.
export function nextBranch(n) {
  const used = routes(n)
  for (let index = 1; ; index++) {
    let key = ''
    for (let i = index; i; i = Math.floor((i - 1) / 26)) key = String.fromCharCode(65 + ((i - 1) % 26)) + key
    if (!Object.hasOwn(used, key)) return key
  }
}

// Textos de una solicitud de colección que pueden llevar variables, con el sitio donde están.
function requestTexts(r) {
  const on = rows => (rows ?? []).filter(row => row.enabled)
  const pairs = (rows, field) => on(rows).flatMap(row => [row.key, row.value].map(text => [text, field]))
  const own = {
    Texto: [r.body],
    JSON: [r.body],
    graphql: [r.body, r.graphVars, r.operationName]
  }[r.format]
  return [
    [r.url, 'URL'],
    ...on(r.pathVars).map(row => [row.value, 'URL']),
    ...pairs(r.headers, t('Cabeceras')),
    ...(['GET', 'HEAD'].includes(r.method)
      ? []
      : [
          ...(own ?? []).map(text => [text, t('Cuerpo')]),
          ...pairs({urlencoded: r.encoded, 'form-data': r.parts}[r.format], t('Cuerpo'))
        ]),
    ...Object.values(r.auth ?? {}).map(text => [text, t('Autorización')])
  ].filter(([text]) => typeof text === 'string')
}

// El editor y el ejecutor comparten las mismas reglas de dependencias.
export function requirements(n) {
  if (!['http', 'bash'].includes(n.type) && !(n.type === 'condition' && n.mode === 'refresh')) return []
  const keys = new Map()
  function add(key, field) {
    if (!keys.has(key)) keys.set(key, new Set())
    keys.get(key).add(field)
  }
  // Los datos de prueba como {{$guid}} se generan al enviar: no hay que darles un valor.
  function scan(text, field) {
    for (const [, key] of text.matchAll(/{{\s*([^{}]+?)\s*}}/g)) if (!dynamicNames.includes(key)) add(key, field)
  }
  if (n.request) {
    for (const [text, field] of requestTexts(n.request.item)) scan(text, field)
  } else if (n.type === 'bash') {
    for (const [, key] of n.command.matchAll(/\$\{?CUYMAN_(PREVIOUS_OUTPUT|PREVIOUS_STATUS|VAR_[a-zA-Z0-9_]+)\b/g)) {
      add(
        key === 'PREVIOUS_OUTPUT' ? 'previousOutput' : key === 'PREVIOUS_STATUS' ? 'previousStatus' : key.slice(4),
        'Bash'
      )
    }
  } else {
    scan(n.url, 'URL')
    let headers
    try {
      headers = Object.entries(JSON.parse(n.headers)).flat()
    } catch {}
    for (const text of headers ?? [n.headers]) scan(String(text), t('Cabeceras'))
    if (!['GET', 'HEAD'].includes(n.method)) scan(n.body, t('Cuerpo'))
  }
  return [...keys].map(([key, fields]) => ({
    key,
    fields: [...fields],
    automatic: ['previousOutput', 'previousStatus'].includes(key),
    // Una solicitud de colección puede tomarla del entorno, de la colección o de un script anterior.
    ...(n.request ? {optional: true} : {})
  }))
}

export function dependencies(flow) {
  const nodes = new Map(flow.nodes.map(n => [n.id, n]))
  const parents = new Map(flow.nodes.map(n => [n.id, []]))
  for (const n of flow.nodes) for (const dest of new Set(destinations(n))) parents.get(dest)?.push(n)
  // Intersección de antecesores en todas las rutas, incluida la rama de error.
  const memo = new Map()
  function upstream(n) {
    if (memo.has(n.id)) return memo.get(n.id)
    memo.set(n.id, [])
    if (n.id === flow.entry) return []
    const paths = parents.get(n.id).map(p => [p, ...upstream(p)])
    // La unión siempre espera todas las entradas, también con el criterio «una».
    const fork = n.type === 'join' && flow.nodes.find(p => p.type === 'parallel' && p.join === n.id)
    const shared = fork
      ? blockSources(fork)
      : (paths[0] ?? []).filter(p => p !== n && paths.every(path => path.includes(p)))
    memo.set(n.id, shared)
    return shared
  }
  function blockSources(fork) {
    const sources = new Set(upstream(fork))
    function include(n) {
      if (!n || sources.has(n)) return
      sources.add(n)
      if (n.type === 'parallel') {
        for (const id of destinations(n)) include(nodes.get(id))
        const join = nodes.get(n.join)
        if (join) sources.add(join)
      }
    }
    include(fork)
    return [...sources]
  }
  return new Map(
    flow.nodes.map(n => {
      const sources = upstream(n).filter(p => !['parallel', 'condition'].includes(p.type))
      const needs = requirements(n).map(item => {
        const {key, automatic} = item
        const binding = Object.hasOwn(n.bindings ?? {}, key) ? n.bindings[key] : undefined
        const provider = nodes.get(binding?.from)
        const ready = automatic
          ? n.id !== flow.entry && parents.get(n.id).length > 0
          : binding?.from
            ? sources.includes(provider) &&
              (['status', 'output'].includes(binding.field) ||
                (binding.field === 'json' &&
                  (Array.isArray(binding.path)
                    ? binding.path.length > 0 && binding.path.every(key => typeof key === 'string')
                    : typeof binding.path === 'string' && binding.path.trim() !== '')))
            : binding || !item.optional
              ? typeof binding?.value === 'string' && binding.value !== ''
              : true
        const origin = automatic
          ? parents
              .get(n.id)
              .map(p => p.name)
              .join(' / ')
          : !binding && item.optional
            ? t('Entorno, colección o script')
            : (provider?.name ?? (typeof binding?.label === 'string' ? binding.label : t('Valor fijo')))
        return {...item, binding, ready, origin}
      })
      return [n.id, {sources, needs, missing: needs.filter(i => !i.ready)}]
    })
  )
}

const parts = path => (Array.isArray(path) ? path : path.trim().split('.'))
function readField(value, keys) {
  for (const key of keys) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) throw new Error()
    value = value[key]
  }
  return value
}

export const defaultLoopLimit = 1000
export const maxConcurrency = 64
export const maxRetries = 20,
  maxRetryDelay = 3600000
export function retryPolicy({retries = 0, retryDelayMs = 1000} = {}) {
  if (!Number.isInteger(retries) || retries < 0 || retries > maxRetries)
    throw new Error(t('Usa de 0 a {max} reintentos.', {max: maxRetries}))
  if (!Number.isInteger(retryDelayMs) || retryDelayMs < 0 || retryDelayMs > maxRetryDelay) {
    throw new Error(t('La espera debe ser de 0 a {max} milisegundos.', {max: maxRetryDelay}))
  }
  return {retries, retryDelayMs}
}
export function loopConcurrency(loop) {
  const value = loop?.concurrency === undefined ? 1 : loop.concurrency
  if (!Number.isInteger(value) || value < 1 || value > maxConcurrency) {
    throw new Error(t('Elige ejecución secuencial o entre 2 y {max} ejecuciones simultáneas.', {max: maxConcurrency}))
  }
  return value
}
export function listLabel(path) {
  return (
    path
      .map(k => (/^[\w-]+$/.test(k) ? '.' + k : '[' + JSON.stringify(k) + ']'))
      .join('')
      .replace(/^\./, '') || '$'
  )
}

export function readList(loop, results) {
  const result = results.get(loop.from)
  if (!result) throw new Error(t('Prueba primero el servicio que devuelve la lista.'))
  let root, items
  try {
    root = JSON.parse(result.jsonText ?? result.output)
    items = readField(root, loop.path)
    if (!Array.isArray(items)) throw new Error()
  } catch {
    throw new Error(t('No se encontró la lista JSON «{path}».', {path: listLabel(loop.path)}))
  }
  const limit = loop.limit ?? defaultLoopLimit
  if (items.length > limit)
    throw new Error(
      t('La lista tiene {n} elementos y supera el máximo de {limit}. No se ejecutó el paso.', {
        n: items.length,
        limit
      })
    )
  return {loop, root, items}
}

// El índice elegido en la muestra se sustituye solo dentro de la lista activa.
function relativePath(binding, loop) {
  if (!loop || binding.from !== loop.from || binding.field !== 'json' || !binding.path) return
  const keys = parts(binding.path)
  if (!loop.path.every((k, i) => keys[i] === k)) return
  if (keys.length === loop.path.length) return []
  if (/^\d+$/.test(keys[loop.path.length])) return keys.slice(loop.path.length + 1)
}
export function loopField(binding, loop) {
  if (!binding) return
  const rel = relativePath(binding, loop)
  if (rel) return listLabel(loop.path) + '[*]' + (rel.length ? '.' + listLabel(rel) : '')
}

// Los valores externos al elemento pertenecen a la ejecución original.
export function editedInputs(node, vars, item) {
  const needs = requirements(node).map(i => ({...i, binding: node.bindings?.[i.key]}))
  const dynamic = needs.filter(i => !i.automatic && relativePath(i.binding ?? {}, node.forEach))
  const changed = resolveInputs(dynamic, new Map(), null, {loop: node.forEach, items: [item]})
  return {...vars, ...changed}
}

export function resolveInputs(inputs, results, previous, batch, index = 0) {
  const needs = inputs.filter(i => i.binding || i.automatic || !i.optional)
  return Object.fromEntries(
    needs.map(({key, automatic, binding: b}) => {
      if (automatic) return [key, String(key === 'previousOutput' ? previous.output : previous.status)]
      if (!b.from) return [key, b.value]
      const result = results.get(b.from)
      if (b.field === 'status') return [key, String(result.status)]
      if (b.field === 'output') return [key, result.output]
      try {
        const rel = relativePath(b, batch?.loop)
        const value = rel
          ? readField(batch.items[index], rel)
          : readField(
              batch?.loop.from === b.from ? batch.root : JSON.parse(result.jsonText ?? result.output),
              parts(b.path)
            )
        if (value == null) throw new Error()
        const text = typeof value === 'string' ? value : JSON.stringify(value)
        return [key, b.encodeQuery ? encodeURIComponent(text) : text]
      } catch {
        throw new Error(
          t('No se pudo leer «{path}» para {variable} en la respuesta de origen.', {
            path: loopField(b, batch?.loop) || pathLabel(b.path),
            variable: '{{' + key + '}}'
          })
        )
      }
    })
  )
}

export function pathLabel(path) {
  return Array.isArray(path) ? path.map(k => '[' + JSON.stringify(k) + ']').join('') : path
}

export function downstream(flow, start) {
  const nodes = new Map(flow.nodes.map(n => [n.id, n]))
  const ids = new Set()
  function visit(id) {
    if (!id || ids.has(id)) return
    const n = nodes.get(id)
    if (!n) throw new Error(t('Paso de inicio no disponible.'))
    ids.add(id)
    for (const dest of destinations(n)) visit(dest)
  }
  visit(start)
  return ids
}
