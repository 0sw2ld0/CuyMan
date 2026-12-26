import {t} from './i18n.js'

// Compartido por el formulario, la CLI y el servidor. El servidor siempre vuelve a validar.
// Las etiquetas se leen en el idioma activo en cada uso: el servidor cambia de idioma en cada petición.
export const fields = {
  users: {
    get label() {
      return t('Usuarios simultáneos')
    },
    min: 1,
    max: 20,
    initial: 3
  },
  iterations: {
    get label() {
      return t('Peticiones por usuario')
    },
    min: 1,
    max: 100,
    initial: 5
  },
  pauseMs: {
    get label() {
      return t('Pausa por usuario (ms)')
    },
    min: 100,
    max: 10000,
    initial: 250
  },
  thresholdMs: {
    get label() {
      return t('Objetivo p95 (ms)')
    },
    min: 1,
    max: 120000,
    initial: 1000
  }
}
export const maxRequests = 500
export const maxDurationMs = 120000

export function loadPlan(input = {}) {
  const plan = {}
  for (const [key, {label, min, max, initial}] of Object.entries(fields)) {
    const value = input[key] === undefined ? initial : input[key]
    if (!Number.isInteger(value) || value < min || value > max) {
      throw Error(t('{label} debe ser un entero de {min} a {max}.', {label, min, max}))
    }
    plan[key] = value
  }
  plan.total = plan.users * plan.iterations
  if (plan.total > maxRequests) throw Error(t('Máximo {n} peticiones por prueba.', {n: maxRequests}))
  if (plan.pauseMs * (plan.iterations - 1) >= maxDurationMs)
    throw Error(t('Las pausas ya superan el límite de dos minutos.'))
  return plan
}

export function checkTarget(payload) {
  if (payload.vault || payload.parts || payload.file)
    throw Error(t('La carga no admite archivos, multipart ni permisos de un solo uso del Llavero.'))
  const url = new URL(payload.url)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw Error(t('Revisa la URL HTTP o HTTPS.'))
  return url
}

// Semáforo de un servicio durante la carga. Un error frecuente sin recuperar o un p95 fuera del umbral es crítico.
// Un error que el flujo recupera, como un 401 seguido de una renovación, solo avisa.
export const gradeRules = {badErrorPercent: 5, warnRatio: 0.7}
export function serviceGrade(stats, thresholdMs, recovered = 0) {
  if (!stats?.count) return 'idle'
  const failed = Math.max(0, stats.errors - recovered)
  if ((100 * failed) / stats.count >= gradeRules.badErrorPercent || stats.p95 > thresholdMs) return 'bad'
  if (stats.errors || stats.slow || stats.p95 > thresholdMs * gradeRules.warnRatio) return 'warn'
  return 'good'
}
