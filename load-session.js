import {setTimeout as wait} from 'node:timers/promises'
import {maxDurationMs} from './public/load-plan.js'

const round = n => Math.round(n * 100) / 100

// Rango más próximo. Incluye los errores HTTP y de transporte para no ocultar los timeouts.
export function summarize(samples, elapsed, plan) {
  const sorted = samples.map(s => s.ms).sort((a, b) => a - b)
  const count = sorted.length
  const percentile = p => (count ? sorted[Math.ceil(count * p) - 1] : null)
  const statuses = {}
  let errors = 0,
    slow = 0,
    total = 0
  for (const {status, ms, ok} of samples) {
    statuses[status] = (statuses[status] ?? 0) + 1
    if (!(ok ?? (typeof status === 'number' && status >= 200 && status < 400))) errors++
    if (ms > plan.thresholdMs) slow++
    total += ms
  }
  return {
    count,
    errors,
    slow,
    statuses,
    elapsedMs: Math.round(elapsed),
    errorPercent: count ? round((100 * errors) / count) : 0,
    rps: round((1000 * count) / Math.max(1, elapsed)),
    mean: count ? round(total / count) : null,
    p50: percentile(0.5),
    p90: percentile(0.9),
    p95: percentile(0.95),
    p99: percentile(0.99),
    max: sorted.at(-1) ?? null
  }
}

export async function runPlan(plan, execute, {signal, onProgress = () => {}, details = () => ({}), budget} = {}) {
  const deadline = AbortSignal.timeout(maxDurationMs)
  const stop = AbortSignal.any([deadline, signal, budget].filter(Boolean))
  const start = performance.now()
  const samples = []
  let last = -Infinity
  function report(state) {
    const elapsed = performance.now() - start
    const stats = summarize(samples, elapsed, plan)
    return {
      state,
      plan,
      stats,
      ok: state === 'completed' && !stats.errors && stats.p95 <= plan.thresholdMs,
      ...details(elapsed, state)
    }
  }
  function progress() {
    const now = performance.now()
    if (!stop.aborted && now - last >= 150) {
      last = now
      onProgress(report('running'))
    }
  }
  async function user(id) {
    for (let i = 1; i <= plan.iterations && !stop.aborted; i++) {
      if (i > 1) {
        try {
          await wait(plan.pauseMs, undefined, {signal: stop})
        } catch (error) {
          if (stop.aborted) return
          throw error
        }
      }
      if (stop.aborted) return
      const t = performance.now()
      const trial = {user: id, iteration: i}
      const result = await execute(stop, trial, progress)
      if (stop.aborted) return
      const now = performance.now()
      samples.push({...trial, ...result, ms: Math.max(1, Math.round(now - t)), atMs: Math.round(now - start)})
      progress()
    }
  }
  await Promise.all(Array.from({length: plan.users}, (_, i) => user(i + 1)))
  const state = deadline.aborted ? 'deadline' : budget?.aborted ? 'budget' : stop.aborted ? 'cancelled' : 'completed'
  return {...report(state), samples}
}
