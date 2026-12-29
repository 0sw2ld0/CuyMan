import {open, readdir} from 'node:fs/promises'
import {constants} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {executeFlow, restoreCanvas, validateFlow} from './workflows.js'
import {shareFlow} from './flow-share.js'
import {assign} from './public/runner.js'
import {dependencies, requirements, routes} from './public/flow-vars.js'
import {importEnv} from './public/model.js'
import {t} from './public/i18n.js'

export const flowSuffix = '.cuyman.flow.json'

export function flowPort(port = 4177) {
  if (!/^\d+$/.test(String(port)) || Number(port) < 1 || Number(port) > 65535)
    throw new Error(t('Puerto de flujos inválido.'))
  return Number(port)
}

// Leer la instantánea escrita por la aplicación. Crear otro programador duplicaría el cron.
async function savedFlows(port) {
  const path = join(homedir(), '.cuyman', 'flows-' + flowPort(port) + '.json')
  let file
  try {
    file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  } catch (e) {
    if (e.code === 'ENOENT') return []
    throw e
  }
  try {
    if (!(await file.stat()).isFile()) throw new Error()
    const {flows} = JSON.parse(await file.readFile('utf8'))
    if (!Array.isArray(flows)) throw new Error()
    return flows.map(restoreCanvas)
  } catch {
    throw new Error(t('No se pudieron leer los flujos guardados del puerto {port}.', {port}))
  } finally {
    await file.close()
  }
}

export async function listFlows(dir, port) {
  const files = (await readdir(dir, {withFileTypes: true}))
    .filter(f => f.isFile() && f.name.endsWith(flowSuffix))
    .map(f => f.name)
    .sort()
  const saved =
    port === undefined
      ? []
      : (await savedFlows(port)).map(f => ({
          id: f.id,
          name: f.name,
          steps: f.nodes.length,
          hasBash: f.nodes.some(n => n.type === 'bash')
        }))
  return {files, saved, port}
}

export async function getFlow(ref, port, loadFile) {
  if (ref.endsWith(flowSuffix)) {
    const document = await loadFile(ref)
    return shareFlow({action: 'importFlow', document}).draft
  }
  if (port === undefined)
    throw new Error(t('Usa un archivo .cuyman.flow.json del catálogo o inicia el servidor con --saved-flows.'))
  const flows = await savedFlows(port)
  const exact = flows.find(f => f.id === ref)
  const matches = exact ? [exact] : flows.filter(f => f.name === ref)
  if (matches.length !== 1)
    throw new Error(
      matches.length
        ? t('Nombre ambiguo. Usa el ID del flujo.')
        : t('No se encontró el flujo guardado en el puerto {port}.', {port})
    )
  return {...matches[0], enabled: false, mac: false}
}

export const hasScripts = flow => flow.nodes.some(n => n.request?.item.events.length)

// `scripts` activa o desactiva los de todas las solicitudes de colección. Sin indicarlo se conserva cada paso.
export function prepareFlow(source, {env, variables = {}, timeout, scripts} = {}) {
  const flow = structuredClone(source)
  flow.enabled = false
  flow.mac = false
  if (timeout !== undefined) flow.timeout = timeout
  validateFlow(flow)
  const vars = new Map()
  if (env) for (const row of importEnv(env).vars) if (row.enabled) vars.set(row.key, row.value)
  for (const [k, v] of Object.entries(variables)) vars.set(k, v)
  // Las solicitudes de colección leen las variables del entorno, para que un script pueda cambiarlas.
  if (flow.nodes.some(n => n.request)) {
    const scope = (flow.scope ??= {})
    scope.environment = {...scope.environment, vars: scope.environment?.vars ?? []}
    for (const [key, value] of vars) assign(scope.environment.vars, key, String(value))
  }
  for (const n of flow.nodes) {
    if (n.request) {
      n.request.scripts = scripts ?? n.request.scripts
      continue
    }
    for (const {key, automatic} of requirements(n)) {
      if (automatic || !vars.has(key) || n.bindings?.[key]?.from) continue
      n.bindings = {...n.bindings, [key]: {value: vars.get(key)}}
    }
  }
  return flow
}

export function describeFlow(flow) {
  const plan = dependencies(flow)
  return {
    name: flow.name,
    entry: flow.entry,
    timeout: flow.timeout,
    hasBash: flow.nodes.some(n => n.type === 'bash'),
    hasScripts: hasScripts(flow),
    missing: [...new Set([...plan.values()].flatMap(p => p.missing.map(m => m.key)))],
    steps: flow.nodes.map(n => ({
      id: n.id,
      name: n.name,
      type: n.type,
      method: n.method,
      collection: n.request?.collection,
      scripts: n.request ? n.request.item.events.length : undefined,
      mode: n.mode,
      rule: n.rule,
      join: n.join,
      policy: n.policy,
      branches: n.type === 'parallel' ? routes(n) : undefined,
      concurrency: n.type === 'parallel' ? (n.concurrency ?? Object.keys(routes(n)).length) : undefined,
      success: n.success || null,
      error: n.error || null,
      retries: n.type === 'parallel' ? (n.retries ?? 0) : undefined,
      retryDelayMs: n.type === 'parallel' ? (n.retryDelayMs ?? 1000) : undefined,
      retryOverrides: n.retryOverrides,
      variables: plan
        .get(n.id)
        .needs.map(v => ({key: v.key, from: v.binding?.from, automatic: v.automatic, ready: v.ready})),
      loop: n.forEach
        ? {from: n.forEach.from, concurrency: n.forEach.concurrency ?? 1, retries: n.forEach.retries ?? 0}
        : undefined
    }))
  }
}

function reason(state, info, node) {
  if (state === 'skipped') return t('Lista vacía')
  if (!['error', 'retrying'].includes(state)) return
  if (node.type === 'condition') return info.details?.error
  if (node.type === 'join') return t('No se cumplió el criterio de unión')
  if (info.slow && node.slowAsError) return t('Umbral de tiempo superado')
  if (info.output === t('Tiempo de espera agotado.')) return info.output
  if (info.status === -1)
    return info.details?.error?.startsWith(t('No se pudo leer'))
      ? info.details.error
      : t('Error de conexión o de ejecución')
  if (info.details?.tests?.some(row => row.ok === false)) return info.details.error
  return node.type === 'bash' ? t('Código de salida {code}', {code: info.status}) : 'HTTP ' + info.status
}

export async function runFlow(
  flow,
  {allowBash = false, includeOutput = false, signal = new AbortController().signal} = {}
) {
  if (!allowBash && flow.nodes.some(n => n.type === 'bash')) {
    throw new Error(t('El flujo contiene Bash. Revisa todas las ramas y habilita --allow-bash para ejecutarlo.'))
  }
  const start = performance.now(),
    results = []
  const counts = {success: 0, recovered: 0, error: 0, retrying: 0, skipped: 0, cancelled: 0}
  let remaining = 128 * 1024,
    omitted = 0
  function emit(state, n, info) {
    if (state === 'start') return
    counts[state]++
    const row = {
      id: n.id,
      name: n.name,
      type: n.type,
      method: n.method,
      state,
      status: info.status,
      ms: info.ms,
      branch: info.branch,
      branchNode: info.branchNode,
      branchAttempt: info.branchAttempt,
      branchAttempts: info.branchAttempts,
      branchDelayMs: info.branchDelayMs,
      slow: !!info.slow,
      concurrency: info.concurrency,
      iteration: info.iteration,
      total: info.total,
      attempt: info.attempt,
      next: info.next || null,
      error: reason(state, info, n)
    }
    if (includeOutput && n.recordBody !== false && state !== 'retrying' && info.status !== -1) {
      const d = info.details
      const output = n.type === 'bash' ? d?.stdout : d?.response?.body
      if (output !== undefined) {
        const text = typeof output === 'string' ? output : JSON.stringify(output)
        if (text.length <= remaining) row.output = output
        else {
          row.output = text.slice(0, remaining)
          row.truncated = true
        }
        remaining -= Math.min(remaining, text.length)
      }
    }
    // Retener el final de la ruta incluso cuando hay miles de iteraciones.
    if (results.length === 500) {
      results.splice(250, 1)
      omitted++
    }
    results.push(row)
  }
  const state = await executeFlow(flow, signal, emit)
  return {
    name: flow.name,
    ok: state === 'success',
    state,
    ms: Math.round(performance.now() - start),
    counts,
    omitted,
    results
  }
}
