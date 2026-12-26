// Lo que comparten las conexiones en vivo: líneas del servidor local, lectura de eventos SSE y registro de mensajes.
import {t} from './i18n.js'

// Entrega cada línea JSON de una respuesta que sigue abierta.
export async function readLines(response, onLine) {
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let rest = ''
  for (;;) {
    const {done, value} = await reader.read()
    const lines = (rest + decoder.decode(value, {stream: !done})).split('\n')
    rest = lines.pop()
    for (const line of lines) if (line) onLine(JSON.parse(line))
    if (done) return
  }
}

// Convierte texto SSE, que puede llegar cortado en cualquier punto, en eventos {name, id, data}.
export function eventReader() {
  let rest = ''
  let first = true
  let event = {data: []}
  function line(text, events) {
    if (!text) {
      if (event.data.length) events.push({name: event.name || 'message', id: event.id, data: event.data.join('\n')})
      event = {data: []}
      return
    }
    const [, field, value] = text.match(/^([^:]*)(?::[ ]?([\s\S]*))?$/)
    if (field === 'data') event.data.push(value ?? '')
    if (field === 'event') event.name = value
    if (field === 'id') event.id = value
  }
  return {
    push(text) {
      if (first && text) {
        first = false
        text = text.replace(/^\uFEFF/, '')
      }
      const events = []
      rest += text
      // Un \r al final puede ser la mitad de un \r\n: se espera a lo que siga.
      const parts = rest.split(/\r\n|\n|\r(?!$)/)
      rest = parts.pop()
      for (const part of parts) line(part, events)
      return events
    },
    // Al cortarse la conexión, lo que quedó sin la línea vacía final se muestra como incompleto.
    end() {
      const events = []
      if (rest.replace(/\r$/, '')) line(rest.replace(/\r$/, ''), events)
      const whole = rest === '\r'
      rest = ''
      line('', events)
      return whole ? events : events.map(e => ({...e, partial: true}))
    }
  }
}

export const maxRows = 2000
export const maxBytes = 8 * 1024 * 1024
// Registro acotado: al llenarse descarta lo más antiguo. Avisa en grupos para no repintar con cada mensaje.
export function liveLog({rows: limit = maxRows, bytes: room = maxBytes} = {}) {
  const log = {rows: [], total: 0, dropped: 0, filter: '', open: new Set(), onchange: undefined}
  let bytes = 0
  let n = 0
  let timer
  const flush = () => {
    timer = undefined
    log.onchange?.()
  }
  log.add = row => {
    log.rows.push(Object.assign(row, {n: ++n}))
    if (row.kind !== 'note') log.total++
    bytes += row.size ?? 0
    while (log.rows.length > limit || (bytes > room && log.rows.length > 1)) {
      const [old] = log.rows.splice(0, 1)
      bytes -= old.size ?? 0
      log.open.delete(old.n)
      log.dropped++
    }
    timer ??= setTimeout(flush, 50)
    return row
  }
  log.clear = () => {
    log.rows = []
    log.open.clear()
    log.total = log.dropped = bytes = 0
    log.onchange?.()
  }
  return log
}

export function clockTime(at) {
  const date = new Date(at)
  const two = value => String(value).padStart(2, '0')
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join(':')
  return time + '.' + String(date.getMilliseconds()).padStart(3, '0')
}

// Significado de los códigos de cierre más comunes de WebSocket.
export const closeCodes = {
  1000: t('cierre normal'),
  1001: t('el servidor se va'),
  1002: t('error de protocolo'),
  1003: t('tipo de datos no admitido'),
  1005: t('sin código'),
  1006: t('conexión cortada'),
  1007: t('datos no válidos'),
  1008: t('rechazado por una norma del servidor'),
  1009: t('mensaje demasiado grande'),
  1011: t('error del servidor'),
  1012: t('el servidor se reinicia'),
  1013: t('servidor ocupado')
}
