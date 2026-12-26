import {withAuth} from './auth.js'
import {activeScripts} from './runner.js'
import {requirements, routes} from './flow-vars.js'
import {t} from './i18n.js'

const split = p => (Array.isArray(p) ? p : p.split('.'))
export const fieldName = path =>
  path.reduce((s, k) => s + (k === null ? '[*]' : /^\w+$/.test(k) ? '.' + k : '[' + JSON.stringify(k) + ']'), '$')
function endpoint(r) {
  // Coincidencia aproximada para copias del mismo servicio en el canvas.
  return r.method + ' ' + r.url.split(/[?#]/)[0].replace(/\/$/, '')
}
function references(code) {
  const names = new Set(['pm.response.json()'])
  for (const m of code.matchAll(/\b(?:var|let|const)\s+(\w+)\s*=\s*pm\.response\.json\(\)\s*(?=;|\n|$)/g))
    names.add(m[1])
  const paths = []
  for (const m of code.matchAll(/(pm\.response\.json\(\)|\b\w+)((?:\.\w+|\[\d+\])+)/g)) {
    if (names.has(m[1])) paths.push(m[2].match(/\w+/g))
  }
  for (const m of code.matchAll(/\.jsonBody\(\s*["']([^"']+)["']/g)) paths.push(split(m[1]))
  return paths
}

// El modelo público contiene nombres y relaciones, nunca cuerpos, URL completas ni valores de variables.
export function contextGraph(collections, flows) {
  const nodes = [],
    edges = [],
    seen = new Set(),
    services = new Map()
  const add = (id, label, kind, group = '') => {
    nodes.push({id, label, kind, group})
    return id
  }
  function link(from, to, label, path, kind = 'data') {
    const key = JSON.stringify([from, to, label, path, kind])
    if (!seen.has(key)) edges.push({from, to, label, path, kind})
    seen.add(key)
    if (edges.length > 25000) throw Error(t('Demasiadas relaciones. Reduce el catálogo.'))
  }
  const vars = new Map()
  function variable(key) {
    if (!vars.has(key)) vars.set(key, add('v' + vars.size, '{{' + key + '}}', t('Variable')))
    return vars.get(key)
  }
  for (const [i, c] of collections.entries()) {
    const cid = add('c' + i, c.name, t('Colección'))
    for (const [j, r] of c.items.entries()) {
      const id = add(cid + '.' + j, [...(r.folders ?? []), r.name].join(' / '), r.method, c.name)
      link(cid, id, t('Contiene'), undefined, 'group')
      const key = endpoint(r)
      if (!services.has(key)) services.set(key, [])
      services.get(key).push(id)
      const values = [r.url, r.body, r.graphVars, r.operationName, ...Object.values(withAuth(r, c).auth ?? {})]
      for (const p of [...r.headers, ...r.parts, ...(r.encoded ?? []), ...(r.pathVars ?? [])])
        if (p.enabled) values.push(p.key, p.value)
      for (const v of values)
        for (const m of String(v ?? '').matchAll(/{{\s*([^{}]+?)\s*}}/g)) link(variable(m[1]), id, t('Usa'))
      for (const {code, listen} of activeScripts(r, c)) {
        for (const m of code.matchAll(
          /\bpm\.(variables|environment|globals|collectionVariables)\.(get|set|has)\(\s*["']([^"']+)["']/g
        )) {
          const v = variable(m[3])
          if (m[2] === 'set') link(id, v, t('Define'))
          else link(v, id, t('Lee'))
        }
        if (listen === 'test') for (const path of references(code)) link(id, id, t('Script posterior'), path)
      }
    }
  }
  for (const [i, f] of flows.entries()) {
    const fid = add('f' + i, f.name, t('Flujo'))
    const ids = new Map(
      f.nodes.map((n, j) => [
        n.id,
        add(
          fid + '.' + j,
          n.name,
          n.method ?? {bash: 'Bash', condition: t('Condición'), parallel: t('Paralelo'), join: t('Unión')}[n.type],
          f.name
        )
      ])
    )
    for (const n of f.nodes) {
      const id = ids.get(n.id)
      link(fid, id, t('Contiene'), undefined, 'group')
      if (n.url)
        for (const source of services.get(endpoint(n)) ?? []) link(source, id, t('Misma ruta'), undefined, 'alias')
      for (const [key, dest] of Object.entries(routes(n))) {
        if (!ids.has(dest)) continue
        const next = f.nodes.find(m => m.id === dest)
        const path = next.type === 'condition' && next.rule === 'json' ? split(next.path) : undefined
        link(id, ids.get(dest), {success: t('Éxito'), error: t('Error')}[key] ?? t('Rama {key}', {key}), path, 'route')
      }
      if (n.mode === 'refresh' && n.tokenPath) link(id, id, t('Renovación'), split(n.tokenPath))
      if (n.forEach && ids.has(n.forEach.from)) link(ids.get(n.forEach.from), id, t('Recorre lista'), n.forEach.path)
      for (const {key, automatic} of requirements(n)) {
        const b = n.bindings?.[key]
        if (b?.from && ids.has(b.from)) {
          const path = b.field === 'json' ? split(b.path) : undefined
          link(ids.get(b.from), id, '{{' + key + '}}', path)
        } else if (!automatic) link(variable(key), id, t('Usa'))
        else if (key === 'previousOutput') {
          for (const parent of f.nodes)
            if (Object.values(routes(parent)).includes(n.id)) {
              link(ids.get(parent.id), id, '{{previousOutput}}')
            }
        }
      }
    }
  }
  return {nodes, edges}
}

// Las muestras se reducen a rutas y tipos, incluidos todos los objetos de cada lista.
export function shape(value) {
  const rows = new Map()
  let visits = 0
  function visit(v, path) {
    if (++visits > 60000 || path.length > 60 || rows.size > 5000) throw Error(t('Usa una muestra JSON más pequeña.'))
    const key = JSON.stringify(path)
    const type = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v
    if (!rows.has(key)) rows.set(key, {path, types: []})
    const row = rows.get(key)
    if (!row.types.includes(type)) row.types.push(type)
    if (type === 'array') for (const item of v) visit(item, [...path, null])
    if (type === 'object') for (const [k, item] of Object.entries(v)) visit(item, [...path, k])
  }
  visit(value, [])
  return [...rows.values()]
}
function prefix(a, b) {
  return a.length <= b.length && a.every((k, i) => k === b[i] || (k === null && /^\d+$/.test(b[i])))
}
export function impact(graph, source, before, after) {
  if (!graph.nodes.some(n => n.id === source)) throw Error(t('Elige un servicio del mapa.'))
  const index = new Map(after.map(row => [JSON.stringify(row.path), row.types]))
  const changes = []
  for (const {path, types} of before) {
    const next = index.get(JSON.stringify(path))
    if (!next || types.some(t => !next.includes(t)) || next.some(t => !types.includes(t))) {
      changes.push({path, previous: types, current: next ?? []})
    }
  }
  const sources = new Set([source])
  for (const e of graph.edges)
    if (e.kind === 'alias' && (e.from === source || e.to === source)) {
      sources.add(e.from)
      sources.add(e.to)
    }
  const direct = [],
    visited = new Set(sources),
    pending = []
  const downstream = new Map()
  for (const e of graph.edges) {
    if (e.kind === 'group') continue
    if (!downstream.has(e.from)) downstream.set(e.from, [])
    downstream.get(e.from).push(e.to)
    if (!sources.has(e.from)) continue
    if (
      (e.path && changes.some(c => prefix(c.path, e.path) || prefix(e.path, c.path))) ||
      (changes.length && ['Define', t('Define'), '{{previousOutput}}'].includes(e.label))
    ) {
      direct.push(e)
      if (!visited.has(e.to)) {
        visited.add(e.to)
        pending.push(e.to)
      }
    }
  }
  const indirect = []
  for (const id of pending)
    for (const dest of downstream.get(id) ?? []) {
      if (!visited.has(dest)) {
        visited.add(dest)
        indirect.push(dest)
        pending.push(dest)
      }
    }
  return {changes, direct, indirect}
}
