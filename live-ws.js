// WebSocket, y el transporte que comparten Socket.IO y MQTT cuando viajan por él.
import {WebSocket, WebSocketServer} from 'ws'
import {cookieHeader} from './cookies.js'
import {connectionOptions} from './network.js'
import {t} from './public/i18n.js'

const MiB = 1024 * 1024
export const maxMessage = 8 * MiB

export function rawPairs({rawHeaders}) {
  const pairs = []
  for (let i = 0; i < rawHeaders.length; i += 2) pairs.push(rawHeaders.slice(i, i + 2))
  return pairs
}

// Abre un WebSocket y lo devuelve en pausa, para no perder mensajes antes de que alguien los escuche.
export async function dial({target, fields, signal, jar, protocols = []}) {
  const cookie = jar && cookieHeader(fields.cookie, jar.match(target))
  const options = await connectionOptions(target, signal)
  const address = new URL(target)
  address.protocol = target.protocol === 'https:' ? 'wss:' : 'ws:'
  address.hash = ''
  const socket = new WebSocket(address, protocols, {
    ...options,
    headers: cookie ? {...fields, cookie} : fields,
    maxPayload: maxMessage
  })
  let head
  await new Promise((resolve, reject) => {
    const abort = () => {
      reject(signal.reason)
      socket.terminate()
    }
    signal.addEventListener('abort', abort, {once: true})
    socket.on('upgrade', response => {
      if (jar) for (const text of response.headers['set-cookie'] ?? []) jar.set(text, target)
      head = {status: response.statusCode, reason: response.statusMessage, headers: rawPairs(response)}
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
    socket.on('error', reject)
    socket.on('open', () => {
      signal.removeEventListener('abort', abort)
      socket.pause()
      resolve()
    })
  })
  return {socket, head}
}

export function closeSocket(socket, code = 1000, reason = '') {
  if (socket.readyState >= WebSocket.CLOSING) return
  if (socket.isPaused) socket.resume()
  socket.close(code, reason)
  // Si el servidor no contesta al cierre, no se le espera.
  setTimeout(() => socket.terminate(), 2000).unref()
}

export const sendFrame = (socket, data, binary = false) =>
  new Promise((resolve, reject) => {
    if (socket.readyState !== WebSocket.OPEN) return reject(Error(t('La conexión está cerrada. Vuelve a conectar.')))
    socket.send(data, {binary}, error => (error ? reject(error) : resolve()))
  })

// Deja de leer mientras la interfaz no se pone al día.
export async function throttle(socket, pending) {
  if (!pending) return
  socket.pause()
  await pending
  socket.resume()
}

export async function openWebSocket({target, fields, signal, jar, emit}) {
  const protocols = (fields['sec-websocket-protocol'] ?? []).flatMap(value => value.split(',')).map(v => v.trim())
  delete fields['sec-websocket-protocol']
  const {socket, head} = await dial({target, fields, signal, jar, protocols: protocols.filter(Boolean)})
  let problem
  socket.on('error', error => {
    problem = error.message
  })
  socket.on('message', (data, binary) => throttle(socket, emit.message(data, {binary})))
  socket.on('close', (code, reason) => emit.close({code, reason: reason.toString(), error: problem}))
  emit.open({...head, protocol: socket.protocol})
  socket.resume()
  return {
    send: ({data, binary}) => sendFrame(socket, data, binary),
    close: () => closeSocket(socket),
    stop: () => socket.terminate()
  }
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
