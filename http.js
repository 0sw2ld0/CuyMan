import {agentSend} from './agent-access.js'
import http from 'node:http'
import https from 'node:https'
import { methods } from './public/model.js'

const MiB = 1024 * 1024

export async function readBody(stream, limit) {
  if (Number(stream.headers['content-length']) > limit) throw new Error('Se excedió el límite de ' + limit / MiB + ' MiB.')
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > limit) throw new Error('Se excedió el límite de ' + limit / MiB + ' MiB.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

// Una sola petición. No reenviar credenciales ni cuerpos a una redirección.
export async function send(payload,signal,limit) {
  return agentSend(payload,p=>sendHttp(p,signal,limit))
}

async function sendHttp({ method, url, headers, body, timeout, vault }, signal, limit = 8 * MiB) {
  if (vault) throw Error('Usa el Llavero desde la app de CuyMan para Mac.')
  const target = new URL(url)
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) {
    throw new Error('Usa HTTP o HTTPS y coloca las credenciales en Autorización.')
  }
  if (!methods.includes(method) || !Array.isArray(headers) || !(typeof body === 'string' || Buffer.isBuffer(body))) {
    throw new Error('Solicitud inválida.')
  }
  const fields = Object.create(null)
  for (const [key, value] of headers) {
    if (typeof key !== 'string' || typeof value !== 'string') throw new Error('Cabecera inválida.')
    http.validateHeaderName(key)
    http.validateHeaderValue(key, value)
    const name = key.toLowerCase()
    if (['host', 'connection', 'content-length', 'transfer-encoding', 'upgrade', 'expect', 'trailer', 'x-cuyman'].includes(name)) {
      throw new Error('CuyMan gestiona automáticamente la cabecera ' + key)
    }
    ;(fields[name] ??= []).push(value)
  }
  if (body && ['GET', 'HEAD'].includes(method)) throw new Error('Este método no admite cuerpo.')
  if (body) fields['content-length'] = Buffer.byteLength(body)
  const duration = Number.isInteger(timeout) && timeout >= 1 && timeout <= 120 ? timeout : 30
  const deadline = AbortSignal.timeout(duration * 1000)
  const start = performance.now()
  const client = target.protocol === 'https:' ? https : http
  try {
    const response = await new Promise((resolve, reject) => {
      const upstream = client.request(target, {
        method, headers: fields, signal: AbortSignal.any([signal, deadline]), agent: false
      }, resolve)
      upstream.on('error', reject)
      upstream.end(body || undefined)
    })
    const bytes = await readBody(response, limit)
    const pairs = []
    for (let i = 0; i < response.rawHeaders.length; i += 2) pairs.push(response.rawHeaders.slice(i, i + 2))
    return {
      status: response.statusCode, reason: response.statusMessage, headers: pairs,
      ms: Math.max(1, Math.round(performance.now() - start)), size: bytes.length,
      data: bytes.toString('base64')
    }
  } catch (error) {
    if (deadline.aborted) throw new Error('Tiempo de espera agotado (' + duration + ' s).')
    throw error
  }
}
