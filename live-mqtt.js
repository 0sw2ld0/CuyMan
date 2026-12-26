// MQTT 3.1.1 y 5 por TCP, TLS o WebSocket: publica, se suscribe y confirma según la calidad de servicio.
// https://docs.oasis-open.org/mqtt/mqtt/v5.0/mqtt-v5.0.html
import {isUtf8} from 'node:buffer'
import {createWebSocketStream} from 'ws'
import {dial, maxMessage} from './live-ws.js'
import {openStream} from './network.js'
import {t} from './public/i18n.js'

const types = {
  connect: 1,
  connack: 2,
  publish: 3,
  puback: 4,
  pubrec: 5,
  pubrel: 6,
  pubcomp: 7,
  subscribe: 8,
  suback: 9,
  unsubscribe: 10,
  unsuback: 11,
  pingreq: 12,
  pingresp: 13,
  disconnect: 14
}
const reasons = {
  0x80: t('error sin especificar'),
  0x82: t('error de protocolo'),
  0x84: t('versión no admitida'),
  0x85: t('identificador de cliente no válido'),
  0x86: t('usuario o contraseña incorrectos'),
  0x87: t('sin autorización'),
  0x88: t('servidor no disponible'),
  0x89: t('servidor ocupado'),
  0x8a: t('cliente bloqueado'),
  0x8b: t('el servidor se apaga'),
  0x8d: t('sin actividad'),
  0x8e: t('otra conexión usa el mismo identificador'),
  0x8f: t('filtro de tema no válido'),
  0x90: t('tema no válido'),
  0x95: t('mensaje demasiado grande'),
  0x97: t('cuota superada'),
  0x9b: t('calidad de servicio no admitida')
}
// En la versión 3.1.1 la conexión se rechaza con otros números.
const refused = {1: 0x84, 2: 0x85, 3: 0x88, 4: 0x86, 5: 0x87}
const reasonText = code => (reasons[code] ? reasons[code] + ' (' + code + ')' : t('código {code}', {code}))

const short = n => Buffer.from([n >> 8, n & 255])
const text = value => {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value)
  if (bytes.length > 65535) throw Error(t('Un texto de MQTT supera 65 535 bytes.'))
  return Buffer.concat([short(bytes.length), bytes])
}
function varint(n) {
  const bytes = []
  do {
    bytes.push((n % 128) | (n > 127 ? 128 : 0))
    n = Math.floor(n / 128)
  } while (n)
  return Buffer.from(bytes)
}
// Devuelve [valor, bytes leídos], o nada si faltan datos.
function readVarint(buffer, from) {
  let value = 0
  for (let i = 0; i < 4; i++) {
    if (from + i >= buffer.length) return
    const byte = buffer[from + i]
    value += (byte & 127) * 128 ** i
    if (byte < 128) return [value, i + 1]
  }
  throw Error(t('El servidor no habla MQTT.'))
}
const pack = (name, flags, ...parts) => {
  const body = Buffer.concat(parts)
  return Buffer.concat([Buffer.from([(types[name] << 4) | flags]), varint(body.length), body])
}

// Junta los trozos que llegan y entrega paquetes {type, flags, body} completos.
export function packetReader(onPacket) {
  let chunks = []
  let size = 0
  let needed = 2
  return chunk => {
    chunks.push(chunk)
    size += chunk.length
    if (size < needed) return
    let buffer = Buffer.concat(chunks)
    needed = 2
    while (buffer.length >= 2) {
      const length = readVarint(buffer, 1)
      if (!length) break
      const start = 1 + length[1]
      const total = start + length[0]
      if (length[0] > maxMessage + 70000) throw Error(t('El mensaje supera {n} MiB.', {n: maxMessage / 1024 / 1024}))
      if (buffer.length < total) {
        needed = total
        break
      }
      onPacket({type: buffer[0] >> 4, flags: buffer[0] & 15, body: buffer.subarray(start, total)})
      buffer = buffer.subarray(total)
    }
    chunks = [buffer]
    size = buffer.length
  }
}

export function checkTopic(topic) {
  if (!topic) throw Error(t('Escribe el tema del mensaje.'))
  if (/[+#\0]/.test(topic)) throw Error(t('El tema de un mensaje no puede llevar + ni #.'))
}

export async function openMqtt({target, fields, signal, jar, options, emit, websocket}) {
  const {version = 4, clientId, keepalive = 60, username, password, subs = []} = options
  if (![4, 5].includes(version)) throw Error(t('versión no admitida'))
  const v5 = version === 5
  // Sin propiedades: en la versión 5 hay que decir que ocupan cero bytes.
  const none = v5 ? [Buffer.from([0])] : []
  let stream
  let head = {}
  if (websocket) {
    const opened = await dial({target, fields, signal, jar, protocols: ['mqtt']})
    head = opened.head
    stream = createWebSocketStream(opened.socket)
    opened.socket.resume()
  } else stream = await openStream(target, signal)
  const id = clientId || 'cuyman-' + Math.random().toString(16).slice(2, 10)
  const pending = new Map() // Confirmaciones que faltan, por número de paquete.
  const received = new Set() // Mensajes QoS 2 a medio confirmar.
  const topics = new Map()
  let opened = false
  let closing = false
  let greeted = false
  let lastId = 0
  let awaitingPong = false
  let problem, reason, timer

  const write = packet => {
    if (stream.destroyed || closing) throw Error(t('La conexión está cerrada. Vuelve a conectar.'))
    stream.write(packet)
  }
  function nextId() {
    do lastId = (lastId % 65535) + 1
    while (pending.has(lastId))
    return lastId
  }
  // Envía un paquete numerado y espera su confirmación.
  function request(make) {
    const number = nextId()
    return new Promise((resolve, reject) => {
      const late = setTimeout(() => {
        pending.delete(number)
        reject(Error(t('El servidor no confirmó en 10 s.')))
      }, 10000)
      const finish = settle => value => {
        clearTimeout(late)
        pending.delete(number)
        settle(value)
      }
      pending.set(number, {resolve: finish(resolve), reject: finish(reject)})
      try {
        write(make(short(number)))
      } catch (error) {
        pending.get(number).reject(error)
      }
    })
  }
  async function subscribe(list) {
    const wanted = new Map(list.map(({topic, qos}) => [topic, qos]))
    const extra = [...topics.keys()].filter(topic => !wanted.has(topic))
    const fresh = [...wanted].filter(([topic, qos]) => topics.get(topic) !== qos)
    if (extra.length) {
      await request(number => pack('unsubscribe', 2, number, ...none, ...extra.map(text)))
      for (const topic of extra) topics.delete(topic)
      emit.note(t('Suscripción cancelada · {topics}', {topics: extra.join(', ')}))
    }
    if (!fresh.length) return
    const filters = fresh.flatMap(([topic, qos]) => [text(topic), Buffer.from([qos])])
    const codes = await request(number => pack('subscribe', 2, number, ...none, ...filters))
    for (const [i, [topic, qos]] of fresh.entries()) {
      const code = codes[i] ?? 0x80
      if (code >= 0x80)
        emit.note(t('No se pudo suscribir a {topic}. {reason}', {topic, reason: reasonText(code)}), true)
      else {
        topics.set(topic, qos)
        emit.note(t('Suscrito a {topic} · QoS {qos}', {topic, qos: code}))
      }
    }
  }
  // Reparte la respuesta a su petición. En la versión 5 lleva propiedades antes de los códigos.
  function answer(body, codes) {
    pending.get(body.readUInt16BE(0))?.resolve(codes)
  }
  const skipProperties = (body, at) => {
    if (!v5) return at
    const [length, bytes] = readVarint(body, at)
    return at + bytes + length
  }
  function publish({flags, body}) {
    const qos = (flags >> 1) & 3
    const end = 2 + body.readUInt16BE(0)
    const topic = body.toString('utf8', 2, end)
    const number = qos ? body.readUInt16BE(end) : undefined
    const data = body.subarray(skipProperties(body, end + (qos ? 2 : 0)))
    if (qos) stream.write(pack(qos === 1 ? 'puback' : 'pubrec', 0, short(number)))
    if (qos === 2) {
      if (received.has(number)) return
      received.add(number)
    }
    const binary = !isUtf8(data) || data.includes(0)
    const tag = [qos ? 'QoS ' + qos : '', flags & 1 ? t('retenido') : ''].filter(Boolean).join(' · ')
    return emit.message(data, {binary, name: topic, ...(tag ? {tag} : {})})
  }
  const connected = new Promise((resolve, reject) => {
    const abort = () => {
      stream.destroy()
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, {once: true})
    function accept(body) {
      const code = v5 ? body[1] : (refused[body[1]] ?? (body[1] ? 0x80 : 0))
      signal.removeEventListener('abort', abort)
      if (code) {
        reject(Error(t('El servidor rechazó la conexión: {reason}.', {reason: reasonText(code)})))
        return stream.destroy()
      }
      opened = true
      resolve()
    }
    function packet({type, flags, body}) {
      if (!opened) {
        if (type !== types.connack) throw Error(t('El servidor no habla MQTT.'))
        return accept(body)
      }
      if (type === types.publish) return publish({flags, body})
      if (type === types.pubrel) {
        received.delete(body.readUInt16BE(0))
        return stream.write(pack('pubcomp', 0, body.subarray(0, 2)))
      }
      if (type === types.pubrec) {
        if (body[2] >= 0x80) return pending.get(body.readUInt16BE(0))?.reject(Error(reasonText(body[2])))
        return stream.write(pack('pubrel', 2, body.subarray(0, 2)))
      }
      if (type === types.puback || type === types.pubcomp) {
        if (body[2] >= 0x80) return pending.get(body.readUInt16BE(0))?.reject(Error(reasonText(body[2])))
        return answer(body)
      }
      if (type === types.suback) return answer(body, [...body.subarray(skipProperties(body, 2))])
      if (type === types.unsuback) return answer(body)
      if (type === types.pingresp) awaitingPong = false
      if (type === types.disconnect) reason = reasonText(body[0] ?? 0)
    }
    let blocked
    const read = packetReader(item => {
      blocked = packet(item) ?? blocked
    })
    stream.on('data', async chunk => {
      try {
        blocked = undefined
        // Otro servidor puede contestar algo que parezca el comienzo de un paquete muy largo.
        if (!opened && !greeted && chunk[0] >> 4 !== types.connack) throw Error(t('El servidor no habla MQTT.'))
        greeted = true
        read(chunk)
      } catch (error) {
        problem = error.message
        return stream.destroy()
      }
      if (!(blocked instanceof Promise)) return
      stream.pause()
      await blocked
      stream.resume()
    })
    stream.on('error', error => {
      problem ??= error.message
    })
    stream.on('close', () => {
      clearInterval(timer)
      for (const {reject: fail} of [...pending.values()]) fail(Error(t('La conexión está cerrada. Vuelve a conectar.')))
      if (!opened) return reject(Error(problem ?? t('El servidor cerró la conexión antes de aceptarla.')))
      emit.close(closing ? {reason: t('cierre normal')} : {error: problem ?? reason ?? t('conexión cortada')})
    })
  })
  const secret = password === undefined || password === ''
  const flags = 2 | (username ? 128 : 0) | (secret ? 0 : 64)
  if (!username && !secret && !v5) throw Error(t('MQTT 3.1.1 no admite contraseña sin usuario.'))
  const beat = Math.min(Math.max(Math.trunc(Number(keepalive)) || 60, 5), 65535)
  stream.write(
    pack(
      'connect',
      0,
      text('MQTT'),
      Buffer.from([version, flags]),
      short(beat),
      ...none,
      text(id),
      ...(username ? [text(username)] : []),
      ...(secret ? [] : [text(password)])
    )
  )
  await connected
  timer = setInterval(() => {
    if (awaitingPong) {
      problem = t('El servidor dejó de responder.')
      return stream.destroy()
    }
    awaitingPong = true
    stream.write(pack('pingreq', 0))
  }, beat * 1000)
  emit.open({...head, detail: t('MQTT {version} · cliente {id}', {version: v5 ? '5' : '3.1.1', id})})
  subscribe(subs).catch(error => emit.note(error.message, true))
  return {
    async send({topic, qos = 0, retain, data}) {
      checkTopic(topic)
      const mark = (qos << 1) | (retain ? 1 : 0)
      if (qos) await request(number => pack('publish', mark, text(topic), number, ...none, data))
      else write(pack('publish', mark, text(topic), ...none, data))
    },
    subscribe: ({subs: list}) => subscribe(list),
    close() {
      if (closing) return
      closing = true
      stream.end(pack('disconnect', 0))
      setTimeout(() => stream.destroy(), 2000).unref()
    },
    stop: () => stream.destroy()
  }
}
