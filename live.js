// Conexiones en vivo de la app: eventos SSE y WebSocket. Cada una es una respuesta del servidor local que queda
// abierta y manda una línea JSON por novedad. Si la interfaz cierra esa respuesta, la conexión se corta.
import {randomUUID} from 'node:crypto'
import {WebSocket, WebSocketServer} from 'ws'
import {authorize} from './authorization.js'
import {cookieHeader} from './cookies.js'
import {send, validateHttp} from './http.js'
import {connectionOptions, explain} from './network.js'
import {t} from './public/i18n.js'

const MiB = 1024 * 1024
export const maxMessage = 8 * MiB
// Un navegador abre hasta seis conexiones con el servidor local. Con más de cuatro ocupadas no podría hacer nada más.
export const maxLive = 4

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

export function liveConnections() {
  let open = 0
  const sockets = new Map()

  // `start` manda la primera línea. Hasta entonces quien llama aún puede responder con un error normal.
  function channel(res) {
    let started = false
    let reserved = false
    // Devuelve una promesa solo si hay que esperar a que la interfaz lea lo pendiente.
    function write(value) {
      if (!res.destroyed && !res.write(JSON.stringify(value) + '\n')) return drained(res)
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
        if (!res.destroyed) res.end(JSON.stringify(value) + '\n')
      }
    }
  }

  async function connect({url, headers, auth, timeout, vault}, res, {jar} = {}) {
    if (vault) throw Error(t('WebSocket no admite claves del Llavero. Usa una variable del entorno.'))
    if (auth?.type === 'digest') throw Error(t('WebSocket no admite autorización Digest.'))
    if (!/^wss?:\/\//i.test(url)) throw Error(t('Escribe una URL con ws:// o wss://.'))
    const seconds = Number.isInteger(timeout) && timeout >= 1 && timeout <= 120 ? timeout : 30
    const live = channel(res)
    live.reserve()
    const closed = new AbortController()
    res.on('close', () => closed.abort())
    const expired = AbortSignal.timeout(seconds * 1000)
    const signal = AbortSignal.any([closed.signal, expired])
    const start = performance.now()
    // La conexión empieza como una petición GET, así que sirve la misma autorización.
    let request = {method: 'GET', url: url.replace(/^ws/i, 'http'), headers, body: ''}
    if (auth) request = await authorize(request, auth, {send, signal, timeout: seconds})
    const {target, fields} = validateHttp(request)
    const protocols = (fields['sec-websocket-protocol'] ?? []).flatMap(value => value.split(',')).map(v => v.trim())
    delete fields['sec-websocket-protocol']
    for (const name of Object.keys(fields))
      if (name.startsWith('sec-websocket-'))
        throw Error(t('CuyMan gestiona automáticamente la cabecera {header}', {header: name}))
    const cookie = jar && cookieHeader(fields.cookie, jar.match(target))
    if (cookie) fields.cookie = cookie
    const failed = error =>
      expired.aborted && !closed.signal.aborted
        ? Error(t('Tiempo de espera agotado ({seconds} s).', {seconds}))
        : explain(error, target)
    let options
    try {
      options = await connectionOptions(target, signal)
    } catch (error) {
      throw failed(error)
    }
    const address = new URL(target)
    address.protocol = target.protocol === 'https:' ? 'wss:' : 'ws:'
    address.hash = ''
    const socket = new WebSocket(address, protocols.filter(Boolean), {
      ...options,
      headers: fields,
      maxPayload: maxMessage
    })
    const id = randomUUID()
    let problem, head
    await new Promise((resolve, reject) => {
      const abort = () => {
        reject(failed(signal.reason))
        socket.terminate()
      }
      signal.addEventListener('abort', abort, {once: true})
      socket.on('upgrade', ({statusCode, statusMessage, rawHeaders, headers}) => {
        const pairs = []
        for (let i = 0; i < rawHeaders.length; i += 2) pairs.push(rawHeaders.slice(i, i + 2))
        if (jar) for (const text of headers['set-cookie'] ?? []) jar.set(text, target)
        head = {status: statusCode, reason: statusMessage, headers: pairs}
      })
      socket.on('unexpected-response', async (_, response) => {
        const {statusCode, statusMessage} = response
        const chunks = []
        try {
          for await (const chunk of response) if (chunks.push(chunk) > 4) break
        } catch {}
        const text = Buffer.concat(chunks).toString('utf8').slice(0, 500).trim()
        const status = [statusCode, statusMessage].filter(Boolean).join(' ')
        const message = t('El servidor respondió {status} en lugar de abrir el WebSocket.', {status})
        reject(Error(message + (text ? ' ' + text : '')))
        socket.terminate()
      })
      socket.on('open', () => {
        signal.removeEventListener('abort', abort)
        sockets.set(id, socket)
        const ms = Math.max(1, Math.round(performance.now() - start))
        live.start({...head, id, protocol: socket.protocol, ms, at: Date.now()})
        resolve()
      })
      // Tras abrir la conexión, un error va siempre seguido de «close».
      socket.on('error', error => {
        problem = error.message
        reject(failed(error))
      })
      socket.on('message', async (data, binary) => {
        const row = {at: Date.now(), size: data.length, binary, data: data.toString(binary ? 'base64' : 'utf8')}
        const pending = live.write({message: row})
        if (!pending) return
        socket.pause()
        await pending
        socket.resume()
      })
      socket.on('close', (code, reason) => {
        sockets.delete(id)
        if (live.started) live.end({close: {at: Date.now(), code, reason: reason.toString(), error: problem}})
      })
    })
    closed.signal.addEventListener('abort', () => close(socket), {once: true})
    if (closed.signal.aborted) close(socket)
  }

  function close(socket, code = 1000, reason = '') {
    if (socket.readyState >= WebSocket.CLOSING) return
    socket.close(code, reason)
    // Si el servidor no contesta al cierre, no se le espera.
    setTimeout(() => socket.terminate(), 2000).unref()
  }

  async function handle({action, id, text, base64}) {
    const socket = sockets.get(id)
    if (!socket || socket.readyState !== WebSocket.OPEN) throw Error(t('La conexión está cerrada. Vuelve a conectar.'))
    if (action === 'close') {
      close(socket)
      return {ok: true}
    }
    if (action !== 'send' || (typeof text !== 'string' && typeof base64 !== 'string'))
      throw Error(t('Acción desconocida.'))
    const binary = typeof base64 === 'string'
    const data = binary ? Buffer.from(base64, 'base64') : Buffer.from(text)
    if (data.length > maxMessage) throw Error(t('El mensaje supera {n} MiB.', {n: maxMessage / MiB}))
    await new Promise((resolve, reject) => socket.send(data, {binary}, error => (error ? reject(error) : resolve())))
    return {at: Date.now(), size: data.length}
  }

  function stop() {
    for (const socket of sockets.values()) socket.terminate()
    sockets.clear()
  }
  return {channel, connect, handle, stop}
}

// WebSocket de la API de prueba: devuelve cada mensaje tal como llega. Solo lo usan programas de este equipo: una
// página web abierta en el navegador manda su origen y se rechaza.
export function echoSocket() {
  const echo = new WebSocketServer({noServer: true, maxPayload: MiB})
  return {
    upgrade(req, socket, head) {
      const refuse = () => socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
      socket.on('error', () => socket.destroy())
      const local = req.headers.host === '127.0.0.1:' + req.socket.localPort && !req.headers.origin
      if (!local || req.url.split('?')[0] !== '/api/eco') return refuse()
      echo.handleUpgrade(req, socket, head, client => {
        client.on('error', () => client.terminate())
        client.on('message', (data, binary) => client.send(data, {binary}))
      })
    },
    close() {
      for (const client of echo.clients) client.terminate()
    }
  }
}
