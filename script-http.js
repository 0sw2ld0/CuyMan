import {graphqlBody} from './public/model.js'
import {send} from './http.js'
import {isMainThread} from 'node:worker_threads'
import {setLanguage, t} from './public/i18n.js'

const MiB = 1024 * 1024
// Este módulo corre en el worker de scripts, que recibe el idioma de la interfaz por su entorno.
if (!isMainThread && process.env.CUYMAN_LANGUAGE) setLanguage(process.env.CUYMAN_LANGUAGE)
const pairs = rows =>
  Array.isArray(rows)
    ? rows.filter(row => !row.disabled && row.enabled !== false).map(row => [String(row.key), String(row.value ?? '')])
    : Object.entries(rows ?? {}).map(([key, value]) => [key, String(value)])

function urlOf(url) {
  if (typeof url === 'string') return url
  if (url?.raw) return String(url.raw)
  if (!url?.host) throw new Error(t('Falta la URL de pm.sendRequest.'))
  const host = Array.isArray(url.host) ? url.host.join('.') : url.host
  const path = Array.isArray(url.path) ? url.path.join('/') : url.path
  const query = new URLSearchParams(pairs(url.query)).toString()
  return (
    (url.protocol || 'https') +
    '://' +
    host +
    (url.port ? ':' + url.port : '') +
    (path ? '/' + path : '') +
    (query ? '?' + query : '')
  )
}

function requestBody(body, headers) {
  if (body == null || body.disabled) return ''
  if (typeof body === 'string') return body
  function contentType(value) {
    if (!headers.some(([key]) => key.toLowerCase() === 'content-type')) headers.push(['Content-Type', value])
  }
  if (body.mode === 'graphql') {
    contentType('application/json')
    return graphqlBody(body.graphql ?? {})
  }
  if (body.mode === 'urlencoded') {
    contentType('application/x-www-form-urlencoded')
    return new URLSearchParams(pairs(body.urlencoded)).toString()
  }
  if (body.mode === 'raw' || (!body.mode && typeof body.raw === 'string')) {
    if (body.options?.raw?.language === 'json') contentType('application/json')
    return String(body.raw ?? '')
  }
  throw new Error(t('pm.sendRequest admite cuerpos de texto, raw, GraphQL o urlencoded.'))
}

// Los mensajes vienen del intérprete. Nunca se heredan credenciales de la solicitud principal.
export async function scriptRequest(config, {timeout, signal, jar, redirects}) {
  if (typeof config === 'string') config = {url: config}
  const method = String(config?.method ?? 'GET').toUpperCase()
  const url = urlOf(config?.url)
  if (!/^https?:\/\//i.test(url) || /{{[^{}]+}}/.test(url))
    throw new Error(t('Usa una URL HTTP o HTTPS con variables resueltas.'))
  if (config.auth && config.auth.type !== 'noauth')
    throw new Error(t('Usa la cabecera Authorization en pm.sendRequest.'))
  const headers = pairs(config.header ?? config.headers)
  const body = requestBody(config.body, headers)
  if (Buffer.byteLength(body) > 2 * MiB) throw new Error(t('El cuerpo de pm.sendRequest supera 2 MiB.'))
  const result = await send({method, url, headers, body, timeout, redirects}, signal, 2 * MiB, {jar})
  return {
    status: result.status,
    reason: result.reason,
    ms: result.ms,
    size: result.size,
    text: Buffer.from(result.data, 'base64').toString('utf8'),
    headers: result.headers.map(([key, value]) => ({key, value}))
  }
}
