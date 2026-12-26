// Solicitudes que abren una conexión: qué guarda cada protocolo y cómo se preparan la conexión y los mensajes.
import {expander, isLive, resolvePath, resolveTarget} from './model.js'
import {fillDynamic} from './dynamic.js'
import {t} from './i18n.js'

export const protocols = {
  WS: {
    kind: 'ws',
    name: 'WebSocket',
    scheme: 'ws',
    fields: ['Parámetros', 'Cabeceras', 'Cuerpo', 'Autorización', 'Ajustes'],
    formats: ['JSON', 'Texto', 'binary']
  },
  IO: {
    kind: 'io',
    name: 'Socket.IO',
    scheme: 'http',
    fields: ['Parámetros', 'Cabeceras', 'Cuerpo', 'Autorización', 'Ajustes'],
    formats: ['JSON', 'Texto', 'binary']
  },
  MQTT: {
    kind: 'mqtt',
    name: 'MQTT',
    scheme: 'mqtt',
    fields: ['Cuerpo', 'Suscripciones', 'Autorización', 'Ajustes'],
    formats: ['JSON', 'Texto', 'binary']
  },
  GRPC: {
    kind: 'grpc',
    name: 'gRPC',
    scheme: 'grpc',
    fields: ['Servicio', 'Cabeceras', 'Cuerpo', 'Autorización'],
    formats: ['JSON']
  }
}
export const httpFields = ['Parámetros', 'Cabeceras', 'Cuerpo', 'Autorización', 'Scripts', 'Ajustes']
export const fieldsOf = r => protocols[r.method]?.fields ?? httpFields
export const methodName = method => protocols[method]?.name ?? method

const any = /^(http|ws|mqtt|grpc)(s?):\/\//i
// Método que corresponde a la dirección que se escribe. Se conserva el actual si también la admite.
export function methodForUrl(url, method) {
  const plain = any.exec(url)?.[1].toLowerCase()
  if (!plain) return method
  if (plain === 'http') return ['WS', 'MQTT'].includes(method) ? 'GET' : method
  if (plain === 'ws') return ['IO', 'MQTT'].includes(method) ? method : 'WS'
  return plain.toUpperCase()
}
// Al elegir otro método, la dirección pasa a su esquema y conserva si va cifrada.
export function urlForMethod(url, method) {
  const scheme = protocols[method]?.scheme ?? 'http'
  const bare = any.exec(url)?.[0].length === url.length
  if (!url || bare) return isLive({method}) ? scheme + 's://' : ''
  return url.replace(any, (_, plain, secure) => scheme + secure + '://')
}

const text = (value, max = 2000) => (typeof value === 'string' ? value.slice(0, max) : '')
const qos = value => ([0, 1, 2].includes(Number(value)) ? Number(value) : 0)
export const maxProtos = 1024 * 1024
// Lo propio de cada protocolo, con valores válidos aunque venga de un archivo importado.
export function liveConfig({method, live = {}}) {
  if (method === 'IO')
    return {
      event: text(live.event),
      ack: live.ack === true,
      list: live.list === true,
      path: text(live.path),
      handshake: text(live.handshake, 20000)
    }
  if (method === 'MQTT') {
    const subs = Array.isArray(live.subs) ? live.subs : []
    return {
      topic: text(live.topic),
      qos: qos(live.qos),
      retain: live.retain === true,
      version: live.version === 5 ? 5 : 4,
      clientId: text(live.clientId, 200),
      keepalive: Number.isInteger(live.keepalive) ? Math.min(Math.max(live.keepalive, 5), 65535) : 60,
      subs: subs.map(sub => ({topic: text(sub?.topic), qos: qos(sub?.qos), enabled: sub?.enabled !== false}))
    }
  }
  if (method === 'GRPC') {
    const protos = Array.isArray(live.protos) ? live.protos : []
    return {
      call: text(live.call),
      source: live.source === 'files' ? 'files' : 'server',
      protos: protos.flatMap(file =>
        typeof file?.name === 'string' && typeof file.text === 'string' && file.text.length <= maxProtos
          ? [{name: file.name, text: file.text}]
          : []
      )
    }
  }
  return {}
}

const parse = value => {
  try {
    return JSON.parse(value)
  } catch (e) {
    throw new Error(t('JSON inválido. {error}', {error: e.message}), {cause: e})
  }
}
// Formato de los mensajes. Los demás tipos de cuerpo solo existen en HTTP.
export function messageFormat(req) {
  const {formats} = protocols[req.method]
  return formats.includes(req.format) ? req.format : formats.length === 1 ? formats[0] : 'Texto'
}

export function activeSubs(req, expand) {
  const subs = liveConfig(req).subs.filter(sub => sub.enabled && sub.topic)
  return subs.map(({topic, qos}) => ({topic: expand(topic), qos}))
}
// Dónde y cómo se conecta. Con una variable como {{baseUrl}}, http pasa al esquema del protocolo.
export function prepareSession(req, env, timeout) {
  const {kind, scheme} = protocols[req.method]
  const expand = expander(env?.vars)
  const config = liveConfig(req)
  let address = resolvePath(req, expand)
  if (kind === 'io') address = address.replace(/^ws(?=s?:\/\/)/i, 'http')
  else address = address.replace(/^http(?=s?:\/\/)/i, scheme)
  const valid = kind === 'mqtt' ? /^(mqtt|ws)s?:\/\//i : new RegExp(`^${scheme}s?://`, 'i')
  if (!valid.test(address))
    throw new Error(t('Escribe una URL con {plain}:// o {secure}://.', {plain: scheme, secure: scheme + 's'}))
  if (kind === 'mqtt') {
    const {type, user = '', secret = ''} = req.auth
    if (!['none', 'basic'].includes(type))
      throw new Error(t('MQTT usa usuario y contraseña. Elige Basic Auth en Autorización.'))
    if (/^{{vault:/.test(secret))
      throw new Error(t('{name} no admite claves del Llavero. Usa una variable del entorno.', {name: 'MQTT'}))
    const {url} = resolveTarget({...req, headers: [], auth: {type: 'none'}}, expand, address)
    return {
      kind,
      url,
      headers: [],
      timeout,
      version: config.version,
      clientId: expand(config.clientId),
      keepalive: config.keepalive,
      subs: activeSubs(req, expand),
      ...(type === 'basic' ? {username: expand(user), password: expand(secret)} : {})
    }
  }
  const common = {kind, ...resolveTarget(req, expand, address), timeout}
  if (kind === 'io') {
    const handshake = expand(fillDynamic(config.handshake, true)).trim()
    if (handshake) {
      common.handshake = parse(handshake)
      if (typeof common.handshake !== 'object' || common.handshake === null || Array.isArray(common.handshake))
        throw new Error(t('Los datos de conexión deben ser un objeto JSON.'))
    }
    if (config.path) common.path = expand(config.path)
  }
  if (kind === 'grpc') {
    if (!config.call) throw new Error(t('Elige en Servicio el método que quieres llamar.'))
    common.method = config.call
    common.protos = config.source === 'files' ? config.protos : []
    // En las llamadas de un solo mensaje, el mensaje va con la llamada.
    common.text = prepareMessage({...req, body: req.body.trim() ? req.body : '{}'}, env).text
  }
  return common
}

export function prepareMessage(req, env) {
  const format = messageFormat(req)
  const expand = expander(env?.vars)
  const config = liveConfig(req)
  const extra = {}
  if (req.method === 'IO') {
    extra.event = expand(config.event)
    extra.ack = config.ack
    if (format === 'JSON') extra.list = config.list
    if (!extra.event) throw new Error(t('Escribe el nombre del evento.'))
  }
  if (req.method === 'MQTT') Object.assign(extra, {topic: expand(config.topic), qos: config.qos, retain: config.retain})
  if (format === 'binary') {
    const file = req.file?.files?.[0]
    if (!file) throw new Error(t('Selecciona el archivo que se envía como mensaje.'))
    return {...extra, file}
  }
  const message = expand(fillDynamic(req.body, format === 'JSON'))
  // En MQTT, un mensaje vacío borra el retenido de ese tema.
  if (!message && !(req.method === 'MQTT' || (req.method === 'IO' && format === 'Texto')))
    throw new Error(t('Escribe un mensaje.'))
  if (message && format === 'JSON') parse(message)
  return {...extra, text: message}
}
