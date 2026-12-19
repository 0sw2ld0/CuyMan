// Textos y etiquetas del canvas de flujos. No dependen del estado del editor.
import {routes} from './flow-vars.js'
import {t, language} from './i18n.js'

export const $ = selector => document.querySelector(selector)
export const states = {
  start: t('Inicio'),
  recovered: t('Recuperado'),
  success: t('Correcto'),
  error: t('Error'),
  cancelled: t('Cancelado'),
  skipped: t('Omitido'),
  retrying: t('Reintentando')
}
export const originLabel = e =>
  e.source === 'partial'
    ? t('Desde nodo')
    : e.source === 'cron'
      ? 'Cron'
      : e.source === 'branches'
        ? t('Ramas')
        : e.source === 'retry'
          ? t('Fallidos')
          : t('Manual')
export const time = date =>
  new Date(date).toLocaleString(language() === 'en' ? 'en-US' : 'es-PE', {dateStyle: 'short', timeStyle: 'medium'})
export const title = n =>
  ({http: n.method, bash: 'Bash', condition: t('Condición'), parallel: t('Paralelo'), join: t('Unión')})[n.type]
export const portName = (n, route) =>
  n.type === 'parallel'
    ? t('Rama {key}', {key: route})
    : ({
        condition: n.mode === 'route' ? [t('Sí'), t('No')] : [t('Recuperado'), t('Otro / fallo')]
      }[n.type] ?? [t('Éxito'), t('Error')])[route === 'success' ? 0 : 1]
export const controlHint = n =>
  n.type === 'parallel'
    ? t(Object.keys(routes(n)).length === 1 ? '{n} rama' : '{n} ramas', {n: Object.keys(routes(n)).length}) +
      ' · ' +
      (n.concurrency === 1 ? t('secuencial') : n.concurrency ? t('máx. {n}', {n: n.concurrency}) : t('todas a la vez'))
    : n.type === 'join'
      ? n.policy === 'any'
        ? t('Al menos una correcta')
        : t('Todas correctas')
      : n.type === 'condition'
        ? n.mode === 'refresh'
          ? t('401 → renovar y repetir')
          : (n.mode === 'retry' ? '↻ ' : '') +
            (n.rule === 'status'
              ? 'HTTP ' + n.codes
              : n.rule === 'timeout'
                ? t('Tiempo agotado')
                : n.path + ' = ' + n.equals)
        : ''
export const progress = e =>
  e?.iteration
    ? (e.originalPosition ?? e.iteration) + '/' + (e.originalTotal ?? e.total)
    : e?.total === 0
      ? t('Lista vacía')
      : ''
export const modeLabel = value => (value > 1 ? t('Paralelo ×{n}', {n: value}) : t('Secuencial'))
