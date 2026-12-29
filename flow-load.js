import {checkInputs, executeFlow, validateFlow} from './workflows.js'
import {loadPlan, maxRequests, fields} from './public/load-plan.js'
import {runPlan, summarize} from './load-session.js'
import {t} from './public/i18n.js'

const isService = n => n.type === 'http' || n.type === 'bash' || (n.type === 'condition' && n.mode === 'refresh')
const manual = flow => ({...flow, enabled: false, mac: false})

export function validateFlowLoad(source, input, {allowBash = false} = {}) {
  const flow = manual(source)
  if (Buffer.byteLength(JSON.stringify(flow)) > 2 * 1024 * 1024) throw Error(t('El flujo supera 2 MiB.'))
  validateFlow(flow)
  checkInputs(flow)
  if (!flow.nodes.some(isService)) throw Error(t('Añade un servicio al flujo antes de medirlo.'))
  if (allowBash !== true && flow.nodes.some(n => n.type === 'bash')) {
    throw Error(t('Revisa y autoriza explícitamente los comandos Bash de todas las ramas.'))
  }
  return loadPlan(input)
}

// Una plaza por intento, nunca por rama. Una unión o una pausa no retienen plazas.
function servicePool(budget) {
  const waiting = []
  let free = fields.users.max,
    started = 0
  return async function withSlot(signal, task) {
    if (free > 0) free--
    else await new Promise(resolve => waiting.push(resolve))
    try {
      if (!signal.aborted && started >= maxRequests) budget.abort()
      if (signal.aborted) return {ok: false, status: -1, output: ''}
      started++
      return await task()
    } finally {
      if (waiting.length) waiting.shift()()
      else free++
    }
  }
}

function sampleResult(node, result) {
  const {status, ok, issue, slow} = result
  if (issue) return {ok, status: status === -1 ? issue : status, issue}
  if (node.type === 'bash') return {ok, status: 'exit ' + status}
  return {ok, status: status === '' ? 'skipped' : status, issue: slow && !ok && status < 400 ? 'threshold' : undefined}
}

export async function runFlowLoad(source, input, {signal, onProgress, allowBash} = {}) {
  const flow = manual(structuredClone(source))
  const plan = validateFlowLoad(flow, input, {allowBash})
  const budget = new AbortController()
  const withSlot = servicePool(budget)
  const services = new Map()
  for (const n of flow.nodes.filter(isService)) {
    n.recordBody = false
    services.set(n.id, {
      id: n.id,
      name: n.name,
      type: n.type,
      method: n.type === 'bash' ? 'Bash' : n.method,
      thresholdMs: (n.type !== 'bash' && n.threshold) || plan.thresholdMs,
      skipped: 0,
      listErrors: 0,
      recovered: 0,
      samples: []
    })
  }

  function details(elapsed, state) {
    return {
      flow: flow.name,
      services: [...services.values()].map(({samples, ...service}) => ({
        ...service,
        stats: summarize(samples, elapsed, service),
        samples: state === 'running' ? undefined : samples
      }))
    }
  }

  async function execute(stop, trial, progress) {
    const attempts = new Map()
    function event(state, node, detail) {
      const service = services.get(node.id)
      if (!service || stop.aborted) return
      if (state === 'skipped') service.skipped++
      if (state === 'recovered') service.recovered++
      if (detail?.issue === 'list') service.listErrors++
    }
    function measure(node, row, invoke) {
      return withSlot(stop, async () => {
        const item = row?.iteration
        const key = node.id + ':' + (item ?? '')
        const attempt = (attempts.get(key) ?? 0) + 1
        attempts.set(key, attempt)
        const start = performance.now()
        let result
        try {
          result = await invoke()
        } catch (error) {
          // La renovación puede fallar antes de producir una respuesta HTTP.
          const issue =
            error.code === 'CUY_SIZE'
              ? 'size'
              : error.code === 'CUY_TIMEOUT' || error.name === 'AbortError'
                ? 'timeout'
                : 'network'
          result = {ok: false, status: -1, issue}
          throw error
        } finally {
          if (!stop.aborted) {
            const ms = result.ms ?? Math.max(1, Math.round(performance.now() - start))
            services.get(node.id).samples.push({...trial, item, attempt, ms, ...sampleResult(node, result)})
            progress()
          }
        }
        return result
      })
    }
    try {
      const status = await executeFlow(flow, stop, event, {measure, responseLimit: 2 * 1024 * 1024})
      return {status, ok: status === 'success'}
    } catch {
      // Un fallo del motor solo afecta a esta iteración. No publicar el mensaje ni los datos de entrada.
      return {status: 'execution', ok: false}
    }
  }
  return runPlan(plan, execute, {signal, onProgress, details, budget: budget.signal})
}
