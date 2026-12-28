import {agentSend} from './agent-access.js'
import {answerDigest, authorize} from './authorization.js'
import {ntlmExchange} from './ntlm.js'
import http from 'node:http'
import {pipeline} from 'node:stream'
import {promisify} from 'node:util'
import zlib from 'node:zlib'
import {cookieHeader} from './cookies.js'
import {explain, openRequest, singleConnection} from './network.js'
import {sensitive} from './public/flow-vars.js'
import {methods} from './public/model.js'
import {t} from './public/i18n.js'

const MiB = 1024 * 1024

const tooLarge = limit =>
  Object.assign(new Error(t('Se excedió el límite de {size} MiB.', {size: limit / MiB})), {code: 'CUY_SIZE'})

export async function readBody(stream, limit, {discard = false} = {}) {
  if (Number(stream.headers['content-length']) > limit) {
    if (discard) stream.destroy()
    throw tooLarge(limit)
  }
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > limit) throw tooLarge(limit)
    if (!discard) chunks.push(chunk)
  }
  return discard ? size : Buffer.concat(chunks)
}

const decoders = Object.fromEntries(
  ['gunzip', 'brotliDecompress', 'inflate', 'inflateRaw', 'zstdDecompress'].flatMap(name =>
    zlib[name] ? [[name, promisify(zlib[name])]] : []
  )
)
const encodings = {
  gzip: 'gunzip',
  'x-gzip': 'gunzip',
  br: 'brotliDecompress',
  deflate: 'inflate',
  zstd: 'zstdDecompress'
}

// El límite también vale para el contenido ya descomprimido. Si el servidor anuncia un formato
// que no corresponde al cuerpo, se devuelven los bytes recibidos y el nombre del formato.
async function decode(bytes, header, limit) {
  const names = (header ?? '')
    .toLowerCase()
    .split(',')
    .map(name => name.trim())
    .filter(name => name && name !== 'identity')
  if (!bytes.length || !names.length) return {bytes}
  const encoding = names.join(', ')
  let output = bytes
  try {
    for (const name of names.toReversed()) {
      const options = {maxOutputLength: limit}
      const decoder = decoders[encodings[name]]
      if (!decoder) return {bytes, undecoded: encoding}
      output = await decoder(output, options).catch(error => {
        // Algunos servidores envían deflate sin la cabecera zlib.
        if (name !== 'deflate' || error.code === 'ERR_BUFFER_TOO_LARGE') throw error
        return decoders.inflateRaw(output, options)
      })
    }
  } catch (error) {
    if (error.code === 'ERR_BUFFER_TOO_LARGE') throw tooLarge(limit)
    return {bytes, undecoded: encoding}
  }
  return {bytes: output, encoding, wireSize: bytes.length}
}

const inflaters = {
  gzip: 'createGunzip',
  'x-gzip': 'createGunzip',
  br: 'createBrotliDecompress',
  deflate: 'createInflate',
  zstd: 'createZstdDecompress'
}
// Eventos SSE: se entregan a `live` según llegan. Terminan cuando cierra el servidor o al llegar al límite.
async function readEvents(response, live, {head, limit, start}) {
  const encoding = (response.headers['content-encoding'] ?? '').trim().toLowerCase()
  const inflater = zlib[inflaters[encoding]]
  const source = inflater ? pipeline(response, inflater(), () => {}) : response
  const undecoded = encoding && encoding !== 'identity' && !inflater ? encoding : undefined
  let size = 0
  let ended
  await live.start({...head, undecoded, ms: elapsed(start)})
  try {
    for await (const chunk of source) {
      const part = chunk.subarray(0, limit - size)
      size += part.length
      await live.write({chunk: part.toString('base64'), at: Date.now()})
      if (size === limit) {
        ended = {limit: limit / MiB}
        response.destroy()
        break
      }
    }
  } catch (error) {
    ended = {error: error.code === 'ECONNRESET' ? t('El servidor la cerró a medias.') : error.message}
  }
  return {...head, undecoded, ended, size, ms: elapsed(start)}
}

export const maxRedirects = 10
const isCredential = name => sensitive.test(name) || name.toLowerCase() === 'proxy-authorization'

// Mismo origen, o el paso de HTTP a HTTPS del mismo servidor. Fuera de él no se reenvían credenciales.
function sameService(a, b) {
  const [from, to] = [new URL(a), new URL(b)]
  const upgrade = from.protocol === 'http:' && to.protocol === 'https:' && !from.port && !to.port
  return from.origin === to.origin || (upgrade && from.hostname === to.hostname)
}

// Siguiente petición de una redirección, o undefined si la respuesta es la definitiva. `credentials` son
// los nombres de cabecera que la solicitud usa como clave.
export function redirected({method, url, headers, body, credentials = [], ...rest}, {status, headers: received}) {
  if (![301, 302, 303, 307, 308].includes(status)) return
  const location = received.find(([k]) => k.toLowerCase() === 'location')?.[1]
  const from = new URL(url)
  let to
  try {
    to = new URL(location, from)
  } catch {
    return
  }
  // Un destino como miapp://sesion no se puede seguir: se muestra la respuesta 3xx.
  if (location === undefined || !['http:', 'https:'].includes(to.protocol)) return
  if ((status === 303 && method !== 'HEAD') || (status <= 302 && method === 'POST')) {
    method = 'GET'
    body = ''
    headers = headers.filter(([k]) => !/^content-/i.test(k))
  }
  if (!sameService(from, to))
    headers = headers.filter(([k]) => !isCredential(k) && !credentials.some(c => c.toLowerCase() === k.toLowerCase()))
  return {...rest, credentials, method, url: to.href, headers, body}
}

// Punto de envío de la app, los flujos, la CLI y MCP. Por defecto hace una sola petición. Con
// `redirects` sigue las respuestas 3xx, y con `jar` envía y guarda cookies. El plazo es para todos los saltos.
// `auth` es una autorización que se calcula aquí. Se repite en cada salto del mismo servicio.
// `live` recibe los eventos de una respuesta SSE según llegan. Una vez abierta, el plazo ya no se aplica.
export async function send(payload, signal, limit, {jar, discard, live} = {}) {
  const {redirects, auth, ...first} = payload
  const {timeout} = payload
  const seconds = Number.isInteger(timeout) && timeout >= 1 && timeout <= 120 ? timeout : 30
  const deadline = AbortSignal.timeout(seconds * 1000)
  const start = performance.now()
  const hops = []
  // Cada envío pasa por la política de agentes, que decide si admite cookies guardadas.
  const deliver = (request, connection) =>
    agentSend(request, (p, open) =>
      sendHttp(p, {jar: open ? jar : undefined, signal, limit, discard, live, deadline, seconds, connection})
    )
  let access = auth
  for (let request = first; ;) {
    const {url} = request
    let response = await deliver(access ? await authorize(request, access, {send, signal, timeout: seconds}) : request)
    if (access?.type === 'digest' && response.status === 401 && response.headers) {
      const answer = answerDigest(request, access, response.headers)
      if (answer) response = await deliver(answer)
    }
    if (access?.type === 'ntlm' && response.status === 401 && response.headers) {
      const connection = singleConnection()
      try {
        response = await ntlmExchange(request, access, response, r => deliver(r, connection))
      } finally {
        connection.close()
      }
    }
    const next = redirects && !discard ? redirected(request, response) : undefined
    if (next && !sameService(url, next.url)) access = undefined
    if (!next) return hops.length ? {...response, ms: elapsed(start), url, redirects: hops} : response
    if (hops.length >= maxRedirects)
      throw new Error(t('La respuesta redirige más de {n} veces. Revisa si hay un bucle.', {n: maxRedirects}))
    hops.push({status: response.status, method: request.method, url})
    request = next
  }
}
const elapsed = start => Math.max(1, Math.round(performance.now() - start))

export function validateHttp({method, url, headers, body, vault}) {
  if (vault) throw Error(t('Usa el Llavero desde la app de CuyMan para Mac.'))
  const target = new URL(url)
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) {
    throw new Error(t('Usa HTTP o HTTPS y coloca las credenciales en Autorización.'))
  }
  if (!methods.includes(method) || !Array.isArray(headers) || !(typeof body === 'string' || Buffer.isBuffer(body))) {
    throw new Error(t('Solicitud inválida.'))
  }
  const fields = Object.create(null)
  for (const [key, value] of headers) {
    if (typeof key !== 'string' || typeof value !== 'string') throw new Error(t('Cabecera inválida.'))
    http.validateHeaderName(key)
    http.validateHeaderValue(key, value)
    const name = key.toLowerCase()
    if (
      [
        'host',
        'connection',
        'content-length',
        'transfer-encoding',
        'upgrade',
        'expect',
        'trailer',
        'x-cuyman'
      ].includes(name)
    ) {
      throw new Error(t('CuyMan gestiona automáticamente la cabecera {header}', {header: key}))
    }
    ;(fields[name] ??= []).push(value)
  }
  if (body && ['GET', 'HEAD'].includes(method)) throw new Error(t('Este método no admite cuerpo.'))
  if (body) fields['content-length'] = Buffer.byteLength(body)
  return {target, fields}
}

async function sendHttp(payload, {jar, signal, limit = 8 * MiB, discard = false, live, deadline, seconds, connection}) {
  const {target, fields} = validateHttp(payload)
  if (jar) {
    const cookie = cookieHeader(fields.cookie, jar.match(target))
    if (cookie) fields.cookie = cookie
  }
  const {method, body} = payload
  const start = performance.now()
  const late = new AbortController()
  const expire = () => late.abort(deadline.reason)
  if (deadline.aborted) expire()
  deadline.addEventListener('abort', expire)
  try {
    const options = {method, headers: fields, signal: AbortSignal.any([signal, late.signal])}
    const upstream = await (connection ? connection.request(target, options) : openRequest(target, options))
    const response = await new Promise((resolve, reject) => {
      upstream.on('response', resolve)
      upstream.on('error', reject)
      upstream.end(body || undefined)
    })
    const pairs = []
    for (let i = 0; i < response.rawHeaders.length; i += 2) pairs.push(response.rawHeaders.slice(i, i + 2))
    const head = {status: response.statusCode, reason: response.statusMessage, headers: pairs}
    const keepCookies = () => {
      if (jar) for (const text of response.headers['set-cookie'] ?? []) jar.set(text, target)
    }
    if (live && head.status === 200 && /^text\/event-stream\s*(;|$)/i.test(response.headers['content-type'] ?? '')) {
      deadline.removeEventListener('abort', expire)
      keepCookies()
      return await readEvents(response, live, {head, limit, start})
    }
    const received = await readBody(response, limit, {discard})
    if (discard) return {status: response.statusCode, size: received, ms: Math.round(performance.now() - start)}
    const {bytes, ...compression} = await decode(received, response.headers['content-encoding'], limit)
    keepCookies()
    return {
      ...head,
      ms: elapsed(start),
      size: bytes.length,
      ...compression,
      data: bytes.toString('base64')
    }
  } catch (error) {
    if (late.signal.aborted)
      throw Object.assign(new Error(t('Tiempo de espera agotado ({seconds} s).', {seconds})), {
        code: 'CUY_TIMEOUT'
      })
    throw explain(error, target)
  } finally {
    deadline.removeEventListener('abort', expire)
  }
}
