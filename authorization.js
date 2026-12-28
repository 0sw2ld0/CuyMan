// Autorizaciones que se calculan al enviar. OAuth 1.0, Hawk y EdgeGrid están en signatures.js, y NTLM en ntlm.js.
import {execFile} from 'node:child_process'
import {constants, createHash, createHmac, randomBytes, randomUUID, sign as signData} from 'node:crypto'
import {withToken} from './public/auth.js'
import {privateKey, signEdgeGrid, signHawk, signOauth1, strict} from './signatures.js'
import {t} from './public/i18n.js'

const MiB = 1024 * 1024
const hash = (algorithm, data) => createHash(algorithm).update(data).digest('hex')
const hmac = (key, data) => createHmac('sha256', key).update(data).digest()
const withHeaders = (request, ...rows) => ({...request, headers: [...request.headers, ...rows]})

// —— Digest (RFC 7616) ——
const digests = {'SHA-512-256': 'sha512-256', 'SHA-256': 'sha256', MD5: 'md5'}
function challenges(headers) {
  return headers
    .filter(([key]) => key.toLowerCase() === 'www-authenticate')
    .flatMap(([, value]) => value.split(/(?:^|,)\s*(?=(?:Digest|Basic|Bearer|Negotiate|NTLM)\b)/i))
    .filter(text => /^Digest\s/i.test(text))
    .map(text => {
      const rows = text.slice(7).matchAll(/([\w-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,]+))/g)
      return Object.fromEntries(
        [...rows].map(([, key, quoted, plain]) => [key.toLowerCase(), quoted?.replace(/\\(.)/g, '$1') ?? plain])
      )
    })
}

// Repite la solicitud con la respuesta al reto del servidor, o devuelve undefined si no hay uno compatible.
export function answerDigest(request, {user, secret}, headers, cnonce = randomBytes(16).toString('hex')) {
  const usable = challenges(headers).flatMap(challenge => {
    const algorithm = challenge.algorithm ?? 'MD5'
    const name = Object.keys(digests).find(k => k.toLowerCase() === algorithm.toLowerCase().replace(/-sess$/, ''))
    return name && challenge.nonce ? [{...challenge, algorithm, name}] : []
  })
  const order = Object.keys(digests)
  const [challenge] = usable.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name))
  if (!challenge) return
  const {realm = '', nonce, opaque, algorithm, name} = challenge
  const H = data => hash(digests[name], data)
  const {pathname, search} = new URL(request.url)
  const uri = pathname + search
  const offered = challenge.qop?.split(',').map(v => v.trim().toLowerCase())
  const qop = offered && (offered.includes('auth') ? 'auth' : offered.includes('auth-int') ? 'auth-int' : undefined)
  if (offered && !qop) return
  let a1 = H(`${user}:${realm}:${secret}`)
  if (/-sess$/i.test(algorithm)) a1 = H(`${a1}:${nonce}:${cnonce}`)
  const a2 = H(`${request.method}:${uri}` + (qop === 'auth-int' ? ':' + H(request.body) : ''))
  const nc = '00000001'
  const response = H(qop ? [a1, nonce, nc, cnonce, qop, a2].join(':') : [a1, nonce, a2].join(':'))
  const quote = text => '"' + text.replace(/["\\]/g, '\\$&') + '"'
  const ascii = /^[\x20-\x7e]*$/.test(user)
  const fields = [
    ascii ? 'username=' + quote(user) : "username*=UTF-8''" + strict(user),
    'realm=' + quote(realm),
    'nonce=' + quote(nonce),
    'uri=' + quote(uri),
    'response=' + quote(response),
    'algorithm=' + algorithm,
    ...(opaque === undefined ? [] : ['opaque=' + quote(opaque)]),
    ...(qop ? ['qop=' + qop, 'nc=' + nc, 'cnonce=' + quote(cnonce)] : [])
  ]
  return withHeaders(request, ['Authorization', 'Digest ' + fields.join(', ')])
}

// —— AWS Signature v4 ——
const unescape = text => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}
export function signAws(request, {user, secret, region, service, sessionToken}, now = new Date()) {
  const url = new URL(request.url)
  const date = now.toISOString().replace(/[-:]|\.\d{3}/g, '')
  const s3 = /^s3/.test(service)
  const body = hash('sha256', request.body || '')
  const added = [
    ['X-Amz-Date', date],
    ...(s3 ? [['X-Amz-Content-Sha256', body]] : []),
    ...(sessionToken ? [['X-Amz-Security-Token', sessionToken]] : [])
  ]
  const signed = [['host', url.host], ...request.headers, ...added]
    .map(([key, value]) => [key.toLowerCase(), value.trim().replace(/\s+/g, ' ')])
    .filter(([key]) => key === 'host' || key === 'content-type' || key.startsWith('x-amz-'))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const names = signed.map(([key]) => key).join(';')
  // S3 firma la ruta tal como es; los demás servicios codifican otra vez la que reciben.
  const path = url.pathname.split('/').map(part => strict(s3 ? unescape(part) : part))
  const query = url.search
    .slice(1)
    .split('&')
    .filter(Boolean)
    .map(row => {
      const [key, ...value] = row.replaceAll('+', ' ').split('=')
      return [key, value.join('=')].map(text => strict(unescape(text)))
    })
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0))
    .map(row => row.join('='))
  const canonical = [
    request.method,
    path.join('/'),
    query.join('&'),
    ...signed.map(row => row.join(':')),
    '',
    names,
    body
  ].join('\n')
  const scope = [date.slice(0, 8), region, service, 'aws4_request']
  const key = scope.reduce(hmac, 'AWS4' + secret)
  const text = ['AWS4-HMAC-SHA256', date, scope.join('/'), hash('sha256', canonical)].join('\n')
  const signature = hmac(key, text).toString('hex')
  const credential = [user, ...scope].join('/')
  return withHeaders(request, ...added, [
    'Authorization',
    `AWS4-HMAC-SHA256 Credential=${credential}, SignedHeaders=${names}, Signature=${signature}`
  ])
}

// —— JWT ——
const curves = {ES256: 'prime256v1', ES384: 'secp384r1', ES512: 'secp521r1'}
function readObject(text, name) {
  let value
  try {
    value = JSON.parse(text || '{}')
  } catch {}
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error(t('JWT · {name} debe ser un objeto JSON.', {name}))
  return value
}
export function signJwt({algorithm, secret, secretBase64, payload, header}) {
  const head = {alg: algorithm, typ: 'JWT', ...readObject(header, t('la cabecera'))}
  const data = [head, readObject(payload, t('el contenido'))]
    .map(value => Buffer.from(JSON.stringify(value)).toString('base64url'))
    .join('.')
  const digest = 'sha' + algorithm.slice(2)
  if (algorithm.startsWith('HS')) {
    const key = secretBase64 === 'true' ? Buffer.from(secret, 'base64') : secret
    return data + '.' + createHmac(digest, key).update(data).digest('base64url')
  }
  let signature
  try {
    const key = privateKey(secret)
    if (curves[algorithm] && key.asymmetricKeyDetails.namedCurve !== curves[algorithm]) throw Error('curva')
    const options = {
      key,
      dsaEncoding: 'ieee-p1363',
      ...(algorithm.startsWith('PS')
        ? {padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_DIGEST}
        : {})
    }
    signature = signData(algorithm === 'EdDSA' ? null : digest, Buffer.from(data), options)
  } catch (cause) {
    throw new Error(
      t('No se pudo firmar el JWT. Revisa que la clave privada PEM corresponda a {algorithm}.', {algorithm}),
      {
        cause
      }
    )
  }
  return data + '.' + signature.toString('base64url')
}

// ASAP es un JWT con campos fijos. Los datos adicionales tienen prioridad, como en Postman.
export function signAsap({algorithm, kid, issuer, subject, audience, expires, secret, claims}, now = Date.now()) {
  const iat = Math.floor(now / 1000)
  const lifetime = Number(expires)
  if (!Number.isSafeInteger(lifetime) || lifetime < 1)
    throw Error(t('ASAP · la duración debe ser un número de segundos.'))
  const extra = readObject(claims, t('los datos adicionales'))
  const iss = extra.iss ?? issuer
  const payload = {iss, sub: subject || iss, aud: audience, iat, exp: iat + lifetime, jti: randomUUID(), ...extra}
  return signJwt({algorithm, secret, header: JSON.stringify({kid}), payload: JSON.stringify(payload)})
}

// —— OAuth 2.0 ——
// Los tokens viven en la memoria de este proceso y nunca llegan a la interfaz.
const tokens = new Map()
const requesting = new Map()
const identity = ({grant, tokenUrl, authUrl, clientId, secret, user, password, scope, audience}) =>
  hash('sha256', JSON.stringify([grant, tokenUrl, authUrl, clientId, secret, user, password, scope, audience]))

const valid = ({expires, lifetime}) => !expires || Date.now() < expires - Math.min(30000, lifetime / 10)

async function requestToken(auth, fields, {send, signal, timeout}) {
  const {tokenUrl, clientId, secret, clientAuth, scope, audience} = auth
  if (!/^https?:\/\//i.test(tokenUrl)) throw Error(t('OAuth 2.0 · escribe la URL del token con http:// o https://.'))
  const form = new URLSearchParams(Object.entries({...fields, scope, audience}).filter(([, value]) => value))
  const headers = [
    ['Content-Type', 'application/x-www-form-urlencoded'],
    ['Accept', 'application/json']
  ]
  if (secret && clientAuth !== 'body') {
    const encode = text => new URLSearchParams({x: text}).toString().slice(2)
    const credentials = Buffer.from(encode(clientId) + ':' + encode(secret)).toString('base64')
    headers.push(['Authorization', 'Basic ' + credentials])
  } else {
    form.set('client_id', clientId)
    if (secret) form.set('client_secret', secret)
  }
  const response = await send({method: 'POST', url: tokenUrl, headers, body: form.toString(), timeout}, signal, MiB)
  const text = Buffer.from(response.data, 'base64').toString('utf8')
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = Object.fromEntries(new URLSearchParams(text)) // Algunos servidores antiguos responden así.
  }
  if (response.status >= 400 || typeof data?.access_token !== 'string' || !data.access_token) {
    const detail = [data?.error, data?.error_description].filter(v => typeof v === 'string').join(' · ')
    const error = Error(
      t('OAuth 2.0 · el servidor respondió {status} sin entregar un token. {detail}', {
        status: response.status,
        detail: detail.slice(0, 500)
      }).trim()
    )
    throw Object.assign(error, {rejected: true})
  }
  const lifetime = Number(data.expires_in) * 1000 || 0
  return {
    access: data.access_token,
    refresh: typeof data.refresh_token === 'string' ? data.refresh_token : fields.refresh_token,
    scope: typeof data.scope === 'string' ? data.scope : scope,
    lifetime,
    expires: lifetime ? Date.now() + lifetime : undefined
  }
}

async function newToken(auth, saved, context) {
  if (saved?.refresh) {
    try {
      return await requestToken(auth, {grant_type: 'refresh_token', refresh_token: saved.refresh}, context)
    } catch (error) {
      // Sin conexión se conserva la sesión para el siguiente intento.
      if (!error.rejected) throw error
      tokens.delete(identity(auth))
    }
  }
  const {grant, user, password} = auth
  if (grant === 'authorization_code')
    throw Error(
      t(
        'OAuth 2.0 necesita que inicies sesión. En la app pulsa «Obtener token» en Autorización. La terminal y MCP solo admiten credenciales de cliente o contraseña.'
      )
    )
  const fields = grant === 'password' ? {username: user, password} : {}
  return requestToken(auth, {grant_type: grant, ...fields}, context)
}

// Varias solicitudes a la vez comparten la misma petición de token.
export async function accessToken(auth, context, {renew = false} = {}) {
  const id = identity(auth)
  const saved = tokens.get(id)
  if (saved && !renew && valid(saved)) return saved
  if (!requesting.has(id)) {
    const task = newToken(auth, saved, context)
      .then(token => {
        tokens.set(id, token)
        return token
      })
      .finally(() => requesting.delete(id))
    requesting.set(id, task)
  }
  return requesting.get(id)
}

// Añade a la solicitud lo que pide su autorización. Digest y NTLM esperan primero el reto del servidor.
export async function authorize(request, auth, context) {
  switch (auth.type) {
    case 'apikey': // Solo llega aquí con una clave del Llavero.
      return withHeaders(request, [auth.key, auth.secret])
    case 'awsv4':
      return signAws(request, auth)
    case 'jwt':
      return withToken(request, auth, signJwt(auth))
    case 'oauth2':
      return withToken(request, {...auth, key: 'access_token'}, (await accessToken(auth, context)).access)
    case 'asap':
      return withToken(request, {prefix: 'Bearer'}, signAsap(auth))
    case 'oauth1':
      return signOauth1(request, auth)
    case 'hawk':
      return signHawk(request, auth)
    case 'edgegrid':
      return signEdgeGrid(request, auth)
    case 'digest':
    case 'ntlm':
      return request
    default:
      throw Error(t('Solicitud inválida.'))
  }
}

const openers = {
  darwin: ['open'],
  win32: ['rundll32', 'url.dll,FileProtocolHandler']
}
// Abre el navegador del sistema, que sirve igual desde la web, la app de Mac y VS Code.
function openInBrowser(url) {
  const [command, ...args] = openers[process.platform] ?? ['xdg-open']
  execFile(command, [...args, url], () => {})
}

// Inicio de sesión con código de autorización y PKCE. Solo la app puede hacerlo. La interfaz pregunta con `wait`
// cada `waitMs`, porque la vista web de macOS corta las peticiones que tardan más de un minuto.
export function oauthLogin({send, open = openInBrowser, waitMs = 20000}) {
  const pending = new Map()
  const view = token => ({
    state: token ? (valid(token) || token.refresh ? 'ready' : 'expired') : 'none',
    expires: token?.expires,
    renewable: !!token?.refresh,
    scope: token?.scope
  })
  const context = signal => ({send, signal, timeout: 30})
  function start(auth, port) {
    let target
    try {
      target = new URL(auth.authUrl)
    } catch {}
    if (!['http:', 'https:'].includes(target?.protocol))
      throw Error(t('OAuth 2.0 · escribe la URL de autorización con http:// o https://.'))
    const state = randomBytes(24).toString('base64url')
    const verifier = randomBytes(48).toString('base64url')
    const redirect = `http://${auth.callbackHost === 'localhost' ? 'localhost' : '127.0.0.1'}:${port}/oauth/callback`
    const fields = {
      response_type: 'code',
      client_id: auth.clientId,
      redirect_uri: redirect,
      scope: auth.scope,
      audience: auth.audience,
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256'
    }
    for (const [key, value] of Object.entries(fields)) if (value) target.searchParams.set(key, value)
    const login = {auth, verifier, redirect}
    login.done = new Promise((resolve, reject) => Object.assign(login, {resolve, reject}))
    login.done.catch(() => {}) // Quien espera el resultado también recibe el error.
    setTimeout(() => cancel(state), 10 * 60000).unref()
    pending.set(state, login)
    open(target.href)
    return {login: state, url: target.href}
  }
  function cancel(state) {
    const login = pending.get(state)
    login?.reject(Error(t('Inicio de sesión cancelado.')))
    pending.delete(state)
  }
  // Página a la que vuelve el proveedor. El estado es de un solo uso.
  async function callback(params) {
    const state = params.get('state')
    const login = pending.get(state)
    if (!login) throw Error(t('Este inicio de sesión ya terminó o caducó. Vuelve a pulsar «Obtener token» en CuyMan.'))
    const {auth, verifier, redirect} = login
    if (login.used)
      throw Error(t('Este inicio de sesión ya terminó o caducó. Vuelve a pulsar «Obtener token» en CuyMan.'))
    login.used = true
    try {
      const code = params.get('code')
      if (!code) {
        const detail = [params.get('error'), params.get('error_description')].filter(Boolean).join(' · ')
        throw Error(t('OAuth 2.0 · el servidor no dio permiso. {detail}', {detail: detail.slice(0, 500)}).trim())
      }
      const fields = {grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier}
      const token = await requestToken(auth, fields, context(AbortSignal.timeout(30000)))
      tokens.set(identity(auth), token)
      login.resolve(view(token))
    } catch (error) {
      login.reject(error)
      throw error
    }
  }
  async function handle({action, auth, login: state}, {port, signal}) {
    if (action === 'wait') {
      const login = pending.get(state)
      if (!login) throw Error(t('Inicio de sesión cancelado.'))
      let timer
      const pause = new Promise(resolve => {
        timer = setTimeout(resolve, waitMs, {state: 'waiting'})
      })
      try {
        const result = await Promise.race([login.done, pause])
        if (result.state !== 'waiting') pending.delete(state)
        return result
      } catch (error) {
        pending.delete(state)
        throw error
      } finally {
        clearTimeout(timer)
      }
    }
    if (action === 'cancel') {
      cancel(state)
      return view()
    }
    if (auth?.type !== 'oauth2') throw Error(t('Solicitud inválida.'))
    if (action === 'status') return view(tokens.get(identity(auth)))
    if (action === 'forget') {
      tokens.delete(identity(auth))
      return view()
    }
    if (action !== 'get') throw Error(t('Acción desconocida.'))
    if (auth.grant === 'authorization_code') return start(auth, port)
    return view(await accessToken(auth, context(signal), {renew: true}))
  }
  return {handle, callback}
}
