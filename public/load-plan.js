// Compartido por el formulario, la CLI y el servidor. El servidor siempre vuelve a validar.
export const fields = {
  users: { label:'Usuarios simultáneos', min:1, max:20, initial:3 },
  iterations: { label:'Peticiones por usuario', min:1, max:100, initial:5 },
  pauseMs: { label:'Pausa por usuario (ms)', min:100, max:10000, initial:250 },
  thresholdMs: { label:'Objetivo p95 (ms)', min:1, max:120000, initial:1000 }
}
export const maxRequests = 500
export const maxDurationMs = 120000

export function loadPlan(input = {}) {
  const plan = {}
  for (const [key,{label,min,max,initial}] of Object.entries(fields)) {
    const value = input[key] === undefined ? initial : input[key]
    if (!Number.isInteger(value) || value < min || value > max) {
      throw Error(label+' debe ser un entero de '+min+' a '+max+'.')
    }
    plan[key] = value
  }
  plan.total = plan.users * plan.iterations
  if (plan.total > maxRequests) throw Error('Máximo '+maxRequests+' peticiones por prueba.')
  if (plan.pauseMs * (plan.iterations-1) >= maxDurationMs) throw Error('Las pausas ya superan el límite de dos minutos.')
  return plan
}

export function checkTarget(payload) {
  if (payload.vault || payload.parts) throw Error('La carga no admite multipart ni permisos de un solo uso del Llavero.')
  const url = new URL(payload.url)
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw Error('Revisa la URL HTTP o HTTPS.')
  return url
}
