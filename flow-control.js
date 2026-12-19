import {setTimeout as wait} from 'node:timers/promises'
import {destinations, routes, retryPolicy} from './public/flow-vars.js'
export const recovery = n => n?.type === 'condition' && n.mode !== 'route'
const pathOK = p => typeof p === 'string' && p.length <= 512 && p.split('.').every(k => k.trim())
const codes = /^([1-5]\d\d)(?:-([1-5]\d\d))?$/

export function validateControls(flow, nodes) {
  const owners = new Map()
  const parents = n => flow.nodes.filter(p => destinations(p).includes(n.id))
  // Reservar primero las uniones permite validar independientemente del orden del archivo.
  for (const n of nodes.values())
    if (n.type === 'parallel') {
      if (nodes.get(n.join)?.type !== 'join' || owners.has(n.join))
        throw Error(n.name + ' · Cada bloque necesita su propia unión.')
      const count = destinations(n).length
      if (
        n.concurrency !== undefined &&
        (!Number.isInteger(n.concurrency) || n.concurrency < 1 || n.concurrency > count)
      ) {
        throw Error(n.name + ' · Elige entre 1 y ' + count + ' ramas simultáneas.')
      }
      retryPolicy(n)
      if (n.retryOverrides !== undefined) {
        if (!n.retryOverrides || typeof n.retryOverrides !== 'object' || Array.isArray(n.retryOverrides))
          throw Error('Revisa los reintentos de ' + n.name)
        for (const [key, settings] of Object.entries(n.retryOverrides)) {
          if (
            !Object.hasOwn(routes(n), key) ||
            !settings ||
            typeof settings !== 'object' ||
            Array.isArray(settings) ||
            Object.keys(settings).some(k => !['retries', 'retryDelayMs'].includes(k))
          )
            throw Error('Revisa los reintentos de la rama ' + key)
          retryPolicy(settings)
        }
      }
      owners.set(n.join, n.id)
    }
  for (const n of nodes.values()) {
    if (['http', 'bash'].includes(n.type)) continue
    const fail = message => {
      throw Error(n.name + ' · ' + message)
    }
    if (n.forEach) fail('Recorre listas en los servicios de la rama.')
    if (n.type === 'condition') {
      if (flow.entry === n.id || !parents(n).length) fail('Conecta un paso antes de la condición.')
      if (!['refresh', 'retry', 'route'].includes(n.mode)) fail('Acción de condición inválida.')
      if (recovery(n) && parents(n).some(p => p.type !== 'http' || p.success === n.id)) {
        fail('Conecta la recuperación únicamente a la salida de error de un servicio HTTP.')
      }
      if (n.mode === 'refresh') {
        if (!pathOK(n.tokenPath)) fail('Indica la ruta JSON del token.')
      } else {
        if (n.rule === 'status') {
          const m = typeof n.codes === 'string' && codes.exec(n.codes)
          if (!m || (m[2] && m[2] < m[1])) fail('Usa un código HTTP o un intervalo como 500-599.')
        } else if (n.rule === 'json') {
          if (!pathOK(n.path) || typeof n.equals !== 'string') fail('Revisa el campo JSON y su valor.')
        } else if (n.rule !== 'timeout') fail('Regla de condición desconocida.')
        if (
          n.mode === 'retry' &&
          (!Number.isInteger(n.attempts) ||
            n.attempts < 1 ||
            n.attempts > 5 ||
            !Number.isInteger(n.delay) ||
            n.delay < 0 ||
            n.delay > 60000)
        )
          fail('Usa 1 a 5 reintentos y 0 a 60000 ms de espera.')
      }
    } else if (n.type === 'parallel') {
      const group = new Set(),
        exits = new Set()
      for (const start of destinations(n)) {
        const branch = new Set()
        let reaches = false
        function walk(id) {
          if (!id || branch.has(id)) return
          if (id === n.join) {
            reaches = true
            return
          }
          const step = nodes.get(id)
          if (step.type === 'join' || owners.has(id) || id === n.id)
            fail('Mantén las ramas separadas hasta su propia unión.')
          branch.add(id)
          owners.set(id, n.id)
          group.add(id)
          // Un bloque interno sale únicamente desde su propia unión.
          const exit = step.type === 'parallel' ? nodes.get(step.join) : step
          exits.add(exit.id)
          for (const dest of destinations(exit)) walk(dest)
        }
        walk(start)
        if (!branch.size || !reaches) fail('Cada rama debe tener un paso y conectarse a la unión.')
      }
      for (const id of [...group, n.join]) {
        if (flow.entry === id || parents(nodes.get(id)).some(p => p !== n && !exits.has(p.id))) {
          fail('Entra al bloque por el nodo Paralelo.')
        }
      }
    }
  }
  for (const n of nodes.values())
    if (n.type === 'join' && (!owners.has(n.id) || !['all', 'any'].includes(n.policy))) {
      throw Error(n.name + ' · Vincula la unión a un bloque paralelo y elige su criterio.')
    }
  return owners
}

export function field(text, path) {
  try {
    let value = JSON.parse(text)
    for (const key of path.split('.')) {
      if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return
      value = value[key]
    }
    return value
  } catch {
    return undefined
  }
}

export function matches(n, result) {
  if (n.mode === 'refresh') return result.status === 401
  if (n.rule === 'timeout') return result.status === -1 && /^Tiempo de espera agotado/.test(result.output)
  if (n.rule === 'json') {
    const value = field(result.jsonText ?? result.output, n.path)
    return value !== undefined && String(value) === n.equals
  }
  const [min, max = min] = n.codes.split('-').map(Number)
  return result.status >= min && result.status <= max
}

// Un trabajador ocupa una plaza hasta que la rama completa llega a su unión.
// Un bloque interno administra sus propias plazas sin bloquear las del padre.
export async function runBranches(n, previous, walk, signal, session) {
  const entries = Object.entries(routes(n))
  const limit = n.concurrency ?? entries.length
  const saved = session?.blocks.get(n.id)
  const selection = session?.retry?.node === n.id ? session.retry.keys : undefined
  const pending = entries.filter(([key]) => !saved?.outcomes[key]?.ok && (!selection || selection.includes(key)))
  const block = saved ?? {outcomes: {}, terminals: {}, previous}
  // Un reintento del padre puede volver a entrar en el hijo, pero no
  // reinicia su presupuesto automático ni repite sus ramas correctas.
  const visited = (session.visited ??= new Set())
  const firstVisit = !visited.has(n.id)
  visited.add(n.id)
  const attempts = {}
  let cursor = 0
  async function worker() {
    while (!signal.aborted && cursor < pending.length) {
      const [key, id] = pending[cursor++]
      const policy = retryPolicy({...retryPolicy(n), ...n.retryOverrides?.[key]})
      const maxAttempts = firstVisit ? policy.retries + 1 : 1
      let value
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (attempt > 1) {
          try {
            await wait(policy.retryDelayMs, undefined, {signal})
          } catch (e) {
            if (signal.aborted) return
            throw e
          }
        }
        if (signal.aborted) return
        attempts[key] = attempt
        value = await walk(id, previous, n.join, {
          branch: key,
          branchNode: n.id,
          branchAttempt: attempt,
          branchAttempts: maxAttempts,
          branchDelayMs: policy.retryDelayMs
        })
        if (signal.aborted) return
        if (!value.failed) break
      }
      block.outcomes[key] = {ok: !value.failed, status: value.previous.status}
      if (value.terminal) block.terminals[key] = value.terminal
      else delete block.terminals[key]
    }
  }
  const workers = Array.from({length: Math.min(limit, pending.length)}, worker)
  const rejected = (await Promise.allSettled(workers)).find(r => r.status === 'rejected')
  if (rejected) throw rejected.reason
  if (signal.aborted) return
  block.outcomes = Object.fromEntries(entries.map(([key]) => [key, block.outcomes[key]]))
  session?.blocks.set(n.id, block)
  return {outcomes: block.outcomes, limit, executed: pending.map(([key]) => key), attempts}
}

export function joinResult(join, outcomes) {
  const passed = Object.values(outcomes).map(b => b.ok)
  const ok = join.policy === 'any' ? passed.some(Boolean) : passed.every(Boolean)
  return {ok, body: {...outcomes, ok}}
}
