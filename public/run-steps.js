// Orden de una ejecución de colección: iteraciones, saltos de setNextRequest y límites. Lo usan la app,
// la terminal y MCP. Cada uno envía a su manera con `run`.
import {t} from './i18n.js'

export const maxIterations = 1000
export const fullName = r => [...(r.folders ?? []), r.name].join(' / ')

const pause = (ms, signal) =>
  new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal.addEventListener('abort', stop, {once: true})
  })

export function checkPlan({iterations = 1, delay = 0}) {
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > maxIterations)
    throw Error(t('Usa de 1 a {n} iteraciones.', {n: maxIterations}))
  if (!Number.isInteger(delay) || delay < 0 || delay > 60000) throw Error(t('Usa una pausa de 0 a 60000 ms.'))
}

// `run(solicitud, informe, iteración)` completa el informe. `nextRequest` elige la siguiente, y null termina
// la iteración. Con `single` se ignoran los saltos, para no salir de la solicitud elegida.
export async function runSteps(items, {single, failFast, signal, iterations = 1, delay = 0, rows = []}, run, onReport) {
  checkPlan({iterations, delay})
  let ok = true
  let started = false
  for (let index = 0; index < iterations; index++) {
    const visits = new Map()
    let remaining = items.length + 100
    for (let i = 0; i < items.length;) {
      signal.throwIfAborted()
      if (started && delay) await pause(delay, signal)
      started = true
      const r = items[i]
      visits.set(i, (visits.get(i) ?? 0) + 1)
      const report = {name: fullName(r), method: r.method, tests: [], logs: [], ok: false}
      if (iterations > 1) report.iteration = index + 1
      try {
        await run(r, report, {index, count: iterations, row: rows[index]})
      } catch (e) {
        signal.throwIfAborted()
        report.error = e.message
        report.ok = false
      }
      // Nunca salir de la selección explícita ni permitir saltos sin límite.
      let next = i + 1,
        invalid = false
      const target = report.nextRequest
      if (!report.error && !single && target !== undefined) {
        if (target === null) next = items.length
        else {
          let matches = items.filter(item => (item.postmanId ?? item.id) === target)
          if (!matches.length) matches = items.filter(item => item.name === target || fullName(item) === target)
          if (matches.length !== 1) {
            report.error = t('Destino de setNextRequest ausente o ambiguo. Usa un ID de solicitud único.')
            invalid = true
          } else next = items.indexOf(matches[0])
        }
      }
      remaining--
      if ((remaining <= 0 && next < items.length) || visits.get(next) >= 10) {
        report.error = t('Límite de setNextRequest alcanzado (10 visitas por solicitud o 100 pasos adicionales).')
        invalid = true
      }
      if (invalid) report.ok = false
      await onReport(report)
      if (!report.ok) {
        ok = false
        if (failFast || invalid) return false
      }
      i = next
    }
  }
  return ok
}
