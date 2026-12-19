import {agentSend} from './agent-access.js'
import http from 'node:http'
import https from 'node:https'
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

// Una sola petición. No reenviar credenciales ni cuerpos a una redirección.
export async function send(payload, signal, limit, options) {
  return agentSend(payload, p => sendHttp(p, signal, limit, options))
}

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

async function sendHttp(payload, signal, limit = 8 * MiB, {discard = false} = {}) {
  const {target, fields} = validateHttp(payload)
  const {timeout, method, body} = payload
  const duration = Number.isInteger(timeout) && timeout >= 1 && timeout <= 120 ? timeout : 30
  const deadline = AbortSignal.timeout(duration * 1000)
  const start = performance.now()
  const client = target.protocol === 'https:' ? https : http
  try {
    const response = await new Promise((resolve, reject) => {
      const upstream = client.request(
        target,
        {
          method,
          headers: fields,
          signal: AbortSignal.any([signal, deadline]),
          agent: false
        },
        resolve
      )
      upstream.on('error', reject)
      upstream.end(body || undefined)
    })
    const bytes = await readBody(response, limit, {discard})
    if (discard) return {status: response.statusCode, size: bytes, ms: Math.round(performance.now() - start)}
    const pairs = []
    for (let i = 0; i < response.rawHeaders.length; i += 2) pairs.push(response.rawHeaders.slice(i, i + 2))
    return {
      status: response.statusCode,
      reason: response.statusMessage,
      headers: pairs,
      ms: Math.max(1, Math.round(performance.now() - start)),
      size: bytes.length,
      data: bytes.toString('base64')
    }
  } catch (error) {
    if (deadline.aborted)
      throw Object.assign(new Error(t('Tiempo de espera agotado ({seconds} s).', {seconds: duration})), {
        code: 'CUY_TIMEOUT'
      })
    throw error
  }
}
