// Firmas que se calculan al enviar: OAuth 1.0, Hawk y Akamai EdgeGrid.
import {
  constants,
  createHash,
  createHmac,
  createPrivateKey,
  randomBytes,
  randomUUID,
  sign as signData
} from 'node:crypto'
import {appendQuery} from './public/auth.js'
import {t} from './public/i18n.js'

export const strict = text =>
  encodeURIComponent(text).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())
const hash = (algorithm, data) => createHash(algorithm).update(data).digest('base64')
const hmac = (algorithm, key, data) => createHmac(algorithm, key).update(data).digest('base64')
const seconds = () => Math.floor(Date.now() / 1000)
const field = ({headers}, name) => headers.find(([key]) => key.toLowerCase() === name)?.[1]
const mediaType = request => (field(request, 'content-type') ?? '').split(';')[0].trim().toLowerCase()
const withAuthorization = (request, value) => ({...request, headers: [...request.headers, ['Authorization', value]]})

// —— Claves privadas ——
// Una variable guarda la clave PEM en una sola línea. Se devuelven los saltos que necesita.
// Las claves de ASAP también se reparten como una dirección data: con el contenido en Base64.
export function privateKey(text) {
  const [, der] = /^data:application\/pkcs8;kid=[^;]+;base64,(.+)$/.exec(unquote(text)) ?? []
  if (der) return createPrivateKey({key: Buffer.from(der, 'base64'), format: 'der', type: 'pkcs8'})
  const [, label, content] =
    /-----BEGIN ([A-Z ]+)-----([\s\S]+)-----END \1-----/.exec(text.replaceAll('\\n', '\n')) ?? []
  if (!label) throw Error('PEM')
  const lines = content.replace(/\s+/g, '').match(/.{1,64}/g)
  return createPrivateKey([`-----BEGIN ${label}-----`, ...lines, `-----END ${label}-----`].join('\n'))
}
function unquote(text) {
  const plain = text.trim().replace(/^"(.*)"$/s, '$1')
  if (!plain.startsWith('data:')) return ''
  try {
    return decodeURIComponent(plain)
  } catch {
    return plain
  }
}

// —— OAuth 1.0 (RFC 5849) ——
export function signOauth1(request, auth, {nonce = randomBytes(16).toString('hex'), timestamp = seconds()} = {}) {
  const {user, secret, token, tokenSecret = '', method, callback, verifier, realm, bodyHash, place} = auth
  const url = new URL(request.url)
  const [kind, size] = method.split('-') // PLAINTEXT no lleva algoritmo.
  const digest = size?.toLowerCase()
  const form = mediaType(request) === 'application/x-www-form-urlencoded'
  const own = [
    ['oauth_consumer_key', user],
    ['oauth_token', token],
    ['oauth_signature_method', method],
    ['oauth_timestamp', String(timestamp)],
    ['oauth_nonce', nonce],
    ['oauth_version', '1.0'],
    ['oauth_callback', callback],
    ['oauth_verifier', verifier],
    // Un formulario ya entra en la firma, así que no lleva hash.
    ['oauth_body_hash', bodyHash === 'true' && digest && !form && request.body ? hash(digest, request.body) : '']
  ].filter(([, value]) => value)
  const rows = [...url.searchParams, ...(form ? new URLSearchParams(String(request.body)) : []), ...own]
    .map(row => row.map(strict))
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0))
    .map(row => row.join('='))
  const base = [request.method, url.origin + url.pathname, rows.join('&')].map(strict).join('&')
  const key = strict(secret) + '&' + strict(tokenSecret)
  let signature = key
  if (kind === 'HMAC') signature = hmac(digest, key, base)
  if (kind === 'RSA') {
    try {
      const pem = privateKey(secret)
      if (pem.asymmetricKeyType !== 'rsa') throw Error('RSA')
      const options = {key: pem, padding: constants.RSA_PKCS1_PADDING}
      signature = signData(digest, Buffer.from(base), options).toString('base64')
    } catch (cause) {
      throw new Error(t('OAuth 1.0 · la firma {method} necesita una clave privada RSA en PEM.', {method}), {cause})
    }
  }
  const signed = [...own, ['oauth_signature', signature]]
  if (place === 'query')
    return {...request, url: signed.reduce((address, [k, value]) => appendQuery(address, k, value), request.url)}
  const fields = [...(realm ? [`realm="${realm.replace(/["\\]/g, '\\$&')}"`] : [])]
  for (const [k, value] of signed) fields.push(`${k}="${strict(value)}"`)
  return withAuthorization(request, 'OAuth ' + fields.join(', '))
}

// —— Hawk ——
export function signHawk(request, auth, {nonce = randomBytes(6).toString('base64url'), timestamp = seconds()} = {}) {
  const {user, secret, algorithm, ext, app, delegation, payloadHash} = auth
  const {hostname, port, protocol, pathname, search} = new URL(request.url)
  const content =
    payloadHash === 'true'
      ? hash(
          algorithm,
          Buffer.concat([
            Buffer.from(`hawk.1.payload\n${mediaType(request)}\n`),
            Buffer.from(request.body),
            Buffer.from('\n')
          ])
        )
      : ''
  const lines = [
    'hawk.1.header',
    timestamp,
    nonce,
    request.method,
    pathname + search,
    hostname,
    port || (protocol === 'https:' ? 443 : 80),
    content,
    ext.replaceAll('\\', '\\\\').replaceAll('\n', '\\n'),
    ...(app ? [app, delegation] : []),
    ''
  ]
  const fields = {id: user, ts: timestamp, nonce, hash: content, ext, app, dlg: app && delegation}
  fields.mac = hmac(algorithm, secret, lines.join('\n'))
  const text = Object.entries(fields)
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}="${String(value).replace(/["\\]/g, '\\$&')}"`)
  return withAuthorization(request, 'Hawk ' + text.join(', '))
}

// —— Akamai EdgeGrid ——
export function signEdgeGrid(request, auth, {nonce = randomUUID(), timestamp} = {}) {
  const {user, secret, accessToken, headersToSign, maxBody} = auth
  timestamp ??= new Date()
    .toISOString()
    .replaceAll('-', '')
    .replace(/\.\d+Z$/, '+0000')
  const {protocol, host, pathname, search} = new URL(request.url)
  const limit = Number(maxBody)
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw Error(t('EdgeGrid · el máximo del cuerpo que se firma debe ser un número de bytes.'))
  const headers = headersToSign.split(',').flatMap(name => {
    const value = field(request, name.trim().toLowerCase())?.trim().replace(/\s+/g, ' ')
    return value ? [name.trim().toLowerCase() + ':' + value] : []
  })
  // Solo se firma el principio del cuerpo de un POST.
  const content =
    request.method === 'POST' && request.body.length ? hash('sha256', Buffer.from(request.body).subarray(0, limit)) : ''
  const start = `EG1-HMAC-SHA256 client_token=${user};access_token=${accessToken};timestamp=${timestamp};nonce=${nonce};`
  const data = [request.method, protocol.slice(0, -1), host, pathname + search, headers.join('\t'), content, start]
  const signature = hmac('sha256', hmac('sha256', secret, timestamp), data.join('\t'))
  return withAuthorization(request, start + 'signature=' + signature)
}
