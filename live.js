// Conexiones en vivo de la app: eventos SSE, WebSocket, Socket.IO, MQTT y gRPC. Cada una es una respuesta del
// servidor local que queda abierta y manda una línea JSON por novedad. Si la interfaz la cierra, la conexión se corta.
import {randomUUID} from 'node:crypto'
import {authorize} from './authorization.js'
import {send, validateHttp} from './http.js'
import {openSocketIo} from './live-io.js'
import {callGrpc, describeGrpc} from './live-grpc.js'
import {openMqtt} from './live-mqtt.js'
import {maxMessage, openWebSocket} from './live-ws.js'
import {explain} from './network.js'
import {authName, challenged, signsUrl} from './public/auth.js'
import {t} from './public/i18n.js'

const MiB = 1024 * 1024
// Un navegador abre hasta seis conexiones con el servidor local. Con más de cuatro ocupadas no podría hacer nada más.
export const maxLive = 4

const protocols = {
  ws: {name: 'WebSocket', schemes: 'ws', open: openWebSocket},
  io: {name: 'Socket.IO', schemes: 'http', open: openSocketIo},
  mqtt: {name: 'MQTT', schemes: 'mqtt', open: openMqtt},
  grpc: {name: 'gRPC', schemes: 'grpc', open: callGrpc}
}
const ports = {mqtt: 1883, mqtts: 8883, grpc: 80, grpcs: 443}

const drained = res =>
  new Promise(resolve => {
    const done = () => {
      res.off('drain', done)
      res.off('close', done)
      resolve()
    }
    res.on('drain', done)
    res.on('close', done)
  })

// Lo que comparten todos los protocolos antes de conectar: dirección, cabeceras, autorización y plazo.
async function prepareTarget({kind, url, headers = [], auth, timeout, vault}, closed) {
  const protocol = Object.hasOwn(protocols, kind) ? protocols[kind] : undefined
  if (!protocol) throw Error(t('Acción desconocida.'))
  const {name} = protocol
  if (vault) throw Error(t('{name} no admite claves del Llavero. Usa una variable del entorno.', {name}))
  if (challenged.includes(auth?.type) || (['io', 'grpc'].includes(kind) && signsUrl.includes(auth?.type)))
    throw Error(t('{name} no admite autorización {type}.', {name, type: authName(auth.type)}))
  const [, scheme, rest] = /^([a-z]+):\/\/(.+)$/i.exec(url) ?? []
  const secure = /^(https|wss|mqtts|grpcs)$/i.test(scheme)
  const plain = scheme?.toLowerCase().slice(0, secure ? -1 : undefined)
  if (plain !== protocol.schemes && !(kind === 'mqtt' && plain === 'ws'))
    throw Error(
      t('Escribe una URL con {plain}:// o {secure}://.', {plain: protocol.schemes, secure: protocol.schemes + 's'})
    )
  const address = new URL((secure ? 'https://' : 'http://') + rest)
  const usual = ports[scheme.toLowerCase()]
  // Un puerto igual al de HTTP desaparece de la URL, así que se mira en el texto.
  if (usual && !/^[^/?#]*:\d+(?:[/?#]|$)/.test(rest)) address.port = usual
  const seconds = Number.isInteger(timeout) && timeout >= 1 && timeout <= 120 ? timeout : 30
  const expired = AbortSignal.timeout(seconds * 1000)
  const signal = AbortSignal.any([closed, expired])
  // Casi todas empiezan como una petición HTTP, así que sirve la misma autorización.
  let request = {method: kind === 'grpc' ? 'POST' : 'GET', url: address.href, headers, body: ''}
  if (auth) request = await authorize(request, auth, {send, signal, timeout: seconds})
  const {target, fields} = validateHttp(request)
  for (const header of Object.keys(fields))
    if (header.startsWith('sec-websocket-') && !(kind === 'ws' && header === 'sec-websocket-protocol'))
      throw Error(t('CuyMan gestiona automáticamente la cabecera {header}', {header}))
  const failed = error =>
    expired.aborted && !closed.aborted
      ? Error(t('Tiempo de espera agotado ({seconds} s).', {seconds}))
      : explain(error, target)
  return {protocol, target, fields, signal, seconds, failed, websocket: plain === 'ws'}
}

export function liveConnections() {
  let open = 0
  const sessions = new Map()
  const schemas = new Map() // Servicios gRPC ya leídos.

  // `start` manda la primera línea. Hasta entonces quien llama aún puede responder con un error normal.
  function channel(res) {
    let started = false
    let reserved = false
    // Devuelve una promesa solo si hay que esperar a que la interfaz lea lo pendiente.
    function write(value) {
      if (!res.destroyed && !res.writableEnded && !res.write(JSON.stringify(value) + '\n')) return drained(res)
    }
    function reserve() {
      if (reserved) return
      // Si la interfaz ya se fue, no habría un cierre que liberase el hueco.
      if (res.destroyed) throw Error(t('La conexión está cerrada. Vuelve a conectar.'))
      if (open >= maxLive)
        throw Error(t('Ya hay {n} conexiones en vivo. Cierra una antes de abrir otra.', {n: maxLive}))
      reserved = true
      open++
      res.once('close', () => open--)
    }
    return {
      get started() {
        return started
      },
      reserve,
      start(head) {
        reserve()
        started = true
        res.writeHead(200, {'Content-Type': 'application/x-ndjson; charset=utf-8'})
        return write({head})
      },
      write,
      end(value) {
        if (!res.destroyed && !res.writableEnded) res.end(JSON.stringify(value) + '\n')
      }
    }
  }

  async function connect({kind = 'ws', ...command}, res, {jar} = {}) {
    const live = channel(res)
    live.reserve()
    const closed = new AbortController()
    res.on('close', () => closed.abort())
    const {protocol, failed, ...context} = await prepareTarget({kind, ...command}, closed.signal)
    const start = performance.now()
    const id = randomUUID()
    let finished = false
    // Novedades que un protocolo cuenta a la interfaz.
    const emit = {
      open(head = {}) {
        const ms = Math.max(1, Math.round(performance.now() - start))
        return live.start({headers: [], ...head, id, ms, at: Date.now()})
      },
      message(data, {binary = false, ...extra} = {}) {
        const text = data.toString(binary ? 'base64' : 'utf8')
        return live.write({message: {at: Date.now(), size: data.length, binary, data: text, ...extra}})
      },
      note: (text, isError = false) => live.write({note: {at: Date.now(), data: text, failed: isError}}),
      update: patch => live.write({update: patch}),
      close(details) {
        finished = true
        sessions.delete(id)
        if (live.started) live.end({close: {at: Date.now(), ...details}})
      }
    }
    let session
    try {
      session = await protocol.open({...context, options: command, jar, emit, schemas})
    } catch (error) {
      // Si falla después de abrir, la interfaz ya espera líneas y no un error HTTP.
      if (!live.started) throw failed(error)
      return emit.close({error: failed(error).message})
    }
    if (!finished) sessions.set(id, session)
    closed.signal.addEventListener('abort', () => session.close(), {once: true})
    if (closed.signal.aborted) session.close()
  }

  async function handle({action, id, text, base64, ...command}, signal = new AbortController().signal) {
    if (action === 'describe') {
      const {failed, ...context} = await prepareTarget({...command, kind: 'grpc'}, signal)
      return describeGrpc({...context, options: command, schemas}).catch(error => {
        throw failed(error)
      })
    }
    const session = sessions.get(id)
    if (!session) throw Error(t('La conexión está cerrada. Vuelve a conectar.'))
    if (action === 'close') {
      session.close()
      return {ok: true}
    }
    if (['end', 'subscribe'].includes(action) && session[action]) return (await session[action](command)) ?? {ok: true}
    if (action !== 'send' || (typeof text !== 'string' && typeof base64 !== 'string'))
      throw Error(t('Acción desconocida.'))
    const binary = typeof base64 === 'string'
    const data = binary ? Buffer.from(base64, 'base64') : Buffer.from(text)
    if (data.length > maxMessage) throw Error(t('El mensaje supera {n} MiB.', {n: maxMessage / MiB}))
    await session.send({...command, data, binary})
    return {at: Date.now(), size: data.length}
  }

  function stop() {
    for (const session of sessions.values()) session.stop()
    sessions.clear()
  }
  return {channel, connect, handle, stop}
}
