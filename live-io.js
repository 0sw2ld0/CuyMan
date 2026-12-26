// Socket.IO 3 y 4 sobre WebSocket: Engine.IO 4 por debajo y Socket.IO 5 por encima.
// https://socket.io/docs/v4/socket-io-protocol/
import {closeSocket, dial, sendFrame, throttle} from './live-ws.js'
import {t} from './public/i18n.js'

const reserved = ['connect', 'connect_error', 'disconnect', 'disconnecting', 'newListener', 'removeListener']

// «2/admin,7["hola",1]» → tipo, adjuntos, espacio de nombres, confirmación y datos.
export function readPacket(text) {
  const [, type, , count, , nsp = '/', ack, json] = /^(\d)((\d+)-)?((\/[^,]*),)?(\d+)?([\s\S]*)$/.exec(text) ?? []
  if (type === undefined) return
  let data
  try {
    data = json ? JSON.parse(json) : undefined
  } catch {
    return
  }
  return {type: Number(type), count: Number(count ?? 0), nsp, ack: ack === undefined ? undefined : Number(ack), data}
}

// Los adjuntos binarios llegan aparte. En el mensaje queda su contenido en base64.
export function fillBinary(value, files) {
  if (Array.isArray(value)) return value.map(item => fillBinary(item, files))
  if (typeof value !== 'object' || value === null) return value
  if (value._placeholder === true) return {base64: files[value.num]?.toString('base64') ?? ''}
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fillBinary(item, files)]))
}

const show = args => Buffer.from(JSON.stringify(args.length === 1 ? args[0] : args) ?? 'null')

export async function openSocketIo({target, fields, signal, jar, options, emit}) {
  const nsp = target.pathname
  const path = '/' + (options.path || '/socket.io').replace(/^\/+|\/+$/g, '') + '/'
  const address = new URL(path, target)
  address.search = target.search
  address.searchParams.set('EIO', '4')
  address.searchParams.set('transport', 'websocket')
  const {socket, head} = await dial({target: address, fields, signal, jar})
  const prefix = nsp === '/' ? '' : nsp + ','
  const acks = new Map()
  let nextAck = 0
  let opened = false
  let problem, watchdog, wait, waiting
  const fail = message => {
    problem = message
    closeSocket(socket)
  }
  // El servidor pregunta cada poco si seguimos ahí. Si deja de hacerlo, la conexión se perdió.
  const alive = () => {
    clearTimeout(watchdog)
    watchdog = setTimeout(() => {
      problem = t('El servidor dejó de responder.')
      socket.terminate()
    }, wait)
  }
  function deliver({type, ack, data}, files = []) {
    const args = fillBinary(data, files)
    if (!Array.isArray(args)) return
    if (type === 3) {
      const name = acks.get(ack)
      if (name === undefined) return
      acks.delete(ack)
      return emit.message(show(args), {name, tag: t('confirmación')})
    }
    const [name, ...rest] = args
    return emit.message(show(rest), {name: String(name), ...(ack === undefined ? {} : {tag: t('pide confirmación')})})
  }
  const result = new Promise((resolve, reject) => {
    const abort = () => {
      reject(signal.reason)
      socket.terminate()
    }
    signal.addEventListener('abort', abort, {once: true})
    socket.on('error', error => {
      problem = error.message
    })
    socket.on('close', (code, reason) => {
      clearTimeout(watchdog)
      if (opened) emit.close({code, reason: reason.toString(), error: problem})
      else reject(Error(problem ?? t('El servidor cerró la conexión antes de aceptarla.')))
    })
    function connected({data}) {
      signal.removeEventListener('abort', abort)
      opened = true
      emit.open({...head, detail: [nsp === '/' ? '' : nsp, data?.sid && 'sid ' + data.sid].filter(Boolean).join(' · ')})
      resolve()
    }
    function packet(text) {
      const item = readPacket(text)
      if (!item || item.nsp.split('?')[0] !== nsp) return
      if (item.type === 0) return connected(item)
      if (item.type === 1) return fail(t('El servidor cerró este espacio de nombres.'))
      if (item.type === 4) return fail(item.data?.message ?? JSON.stringify(item.data ?? ''))
      if (item.type === 2 || item.type === 3) return deliver(item)
      if (item.type === 5 || item.type === 6) {
        if (!item.count) return deliver({...item, type: item.type - 3})
        waiting = {item: {...item, type: item.type - 3}, files: []}
      }
    }
    function frame(data, binary) {
      if (binary) {
        if (!waiting) return
        waiting.files.push(data)
        if (waiting.files.length < waiting.item.count) return
        const {item, files} = waiting
        waiting = undefined
        return deliver(item, files)
      }
      const text = data.toString()
      if (text[0] === '0') {
        const {pingInterval = 25000, pingTimeout = 20000} = JSON.parse(text.slice(1))
        wait = pingInterval + pingTimeout
        alive()
        const auth = options.handshake === undefined ? '' : JSON.stringify(options.handshake)
        sendFrame(socket, '40' + prefix + auth).catch(() => {})
      } else if (text[0] === '2') {
        alive()
        sendFrame(socket, '3' + text.slice(1)).catch(() => {})
      } else if (text[0] === '1') socket.close()
      else if (text[0] === '4') return packet(text.slice(1))
    }
    socket.on('message', (data, binary) => {
      try {
        throttle(socket, frame(data, binary))
      } catch {
        fail(t('El servidor no habla Socket.IO.'))
      }
    })
  })
  socket.resume()
  await result
  return {
    // `list`: cada elemento del JSON es un argumento del evento.
    async send({event, data, binary, list, ack}) {
      if (!event) throw Error(t('Escribe el nombre del evento.'))
      if (reserved.includes(event)) throw Error(t('«{event}» es un nombre reservado de Socket.IO.', {event}))
      let args = [binary ? {_placeholder: true, num: 0} : data.toString()]
      if (!binary && list !== undefined) {
        const value = JSON.parse(data.toString())
        if (list && !Array.isArray(value)) throw Error(t('Escribe los argumentos como una lista JSON.'))
        args = list ? value : [value]
      }
      const number = ack ? nextAck++ : ''
      if (ack) acks.set(number, event)
      const type = binary ? '451-' : '42'
      await sendFrame(socket, type + prefix + number + JSON.stringify([event, ...args]))
      if (binary) await sendFrame(socket, data, true)
    },
    close() {
      sendFrame(socket, '41' + prefix).catch(() => {})
      closeSocket(socket)
    },
    stop: () => socket.terminate()
  }
}
