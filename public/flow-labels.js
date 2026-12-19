// Textos y etiquetas del canvas de flujos. No dependen del estado del editor.
import {routes} from './flow-vars.js'

export const $ = selector => document.querySelector(selector)
export const states = {
  start: 'Inicio',
  recovered: 'Recuperado',
  success: 'Correcto',
  error: 'Error',
  cancelled: 'Cancelado',
  skipped: 'Omitido',
  retrying: 'Reintentando'
}
export const originLabel = e =>
  e.source === 'partial'
    ? 'Desde nodo'
    : e.source === 'cron'
      ? 'Cron'
      : e.source === 'branches'
        ? 'Ramas'
        : e.source === 'retry'
          ? 'Fallidos'
          : 'Manual'
export const time = date => new Date(date).toLocaleString('es-PE', {dateStyle: 'short', timeStyle: 'medium'})
export const title = n =>
  ({http: n.method, bash: 'Bash', condition: 'Condición', parallel: 'Paralelo', join: 'Unión'})[n.type]
export const portName = (n, route) =>
  n.type === 'parallel'
    ? 'Rama ' + route
    : ({
        condition: n.mode === 'route' ? ['Sí', 'No'] : ['Recuperado', 'Otro / fallo']
      }[n.type] ?? ['Éxito', 'Error'])[route === 'success' ? 0 : 1]
export const controlHint = n =>
  n.type === 'parallel'
    ? Object.keys(routes(n)).length +
      ' ramas · ' +
      (n.concurrency === 1 ? 'secuencial' : n.concurrency ? 'máx. ' + n.concurrency : 'todas a la vez')
    : n.type === 'join'
      ? n.policy === 'any'
        ? 'Al menos una correcta'
        : 'Todas correctas'
      : n.type === 'condition'
        ? n.mode === 'refresh'
          ? '401 → renovar y repetir'
          : (n.mode === 'retry' ? '↻ ' : '') +
            (n.rule === 'status'
              ? 'HTTP ' + n.codes
              : n.rule === 'timeout'
                ? 'Tiempo agotado'
                : n.path + ' = ' + n.equals)
        : ''
export const progress = e =>
  e?.iteration
    ? (e.originalPosition ?? e.iteration) + '/' + (e.originalTotal ?? e.total)
    : e?.total === 0
      ? 'Lista vacía'
      : ''
export const modeLabel = value => (value > 1 ? 'Paralelo ×' + value : 'Secuencial')
