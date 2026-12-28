// Tipos de autorización: qué campos tiene cada uno, cómo se llaman en Postman y cómo se heredan.
import {folderKeys} from './tree.js'
import {t} from './i18n.js'

// `secret` marca lo que no se guarda si está escrito tal cual. `required` lleva `when` si depende de otro campo.
const user = {id: 'user', postman: 'username'}
const password = {id: 'secret', postman: 'password', secret: true}
const prefix = {id: 'prefix', postman: 'headerPrefix', initial: 'Bearer'}
const yesNo = {initial: 'false', options: ['false', 'true'], boolean: true}
const pem = ({type, algorithm, method}) =>
  (type === 'jwt' && !/^HS/.test(algorithm)) || (type === 'oauth1' && /^RSA/.test(method))
const interactive = auth => auth.grant === 'authorization_code'
export const authTypes = {
  apikey: {
    name: 'API Key',
    fields: [
      {id: 'key', postman: 'key', required: true},
      {id: 'secret', postman: 'value', secret: true, required: true},
      {id: 'place', postman: 'in', initial: 'header', options: ['header', 'query']}
    ]
  },
  bearer: {name: 'Bearer Token', fields: [{id: 'secret', postman: 'token', secret: true, required: true}]},
  basic: {name: 'Basic Auth', fields: [user, {...password, required: true}]},
  digest: {name: 'Digest Auth', fields: [{...user, required: true}, password]},
  oauth2: {
    name: 'OAuth 2.0',
    fields: [
      {
        id: 'grant',
        postman: 'grant_type',
        initial: 'client_credentials',
        options: ['client_credentials', 'authorization_code', 'password']
      },
      {id: 'authUrl', postman: 'authUrl', when: interactive, required: true},
      {id: 'tokenUrl', postman: 'accessTokenUrl', required: true},
      {id: 'clientId', postman: 'clientId', required: true},
      {id: 'secret', postman: 'clientSecret', secret: true},
      {...user, when: auth => auth.grant === 'password', required: true},
      {id: 'password', postman: 'password', secret: true, when: auth => auth.grant === 'password', required: true},
      {id: 'scope', postman: 'scope'},
      {id: 'audience', postman: 'audience', advanced: true},
      {
        id: 'clientAuth',
        postman: 'client_authentication',
        initial: 'header',
        options: ['header', 'body'],
        advanced: true
      },
      {
        id: 'callbackHost',
        initial: '127.0.0.1',
        options: ['127.0.0.1', 'localhost'],
        when: interactive,
        advanced: true
      },
      {...prefix, advanced: true},
      {id: 'place', postman: 'addTokenTo', initial: 'header', options: ['header', 'query'], advanced: true}
    ]
  },
  jwt: {
    name: 'JWT Bearer',
    fields: [
      {
        id: 'algorithm',
        postman: 'algorithm',
        initial: 'HS256',
        options: ['HS', 'RS', 'PS', 'ES']
          .flatMap(kind => ['256', '384', '512'].map(size => kind + size))
          .concat('EdDSA')
      },
      {id: 'secret', postman: 'secret', secret: true, required: true},
      {
        id: 'secretBase64',
        postman: 'isSecretBase64Encoded',
        ...yesNo,
        when: auth => /^HS/.test(auth.algorithm)
      },
      {id: 'payload', postman: 'payload', initial: '{}', json: true, required: true},
      {id: 'header', postman: 'header', initial: '{}', json: true, advanced: true},
      {...prefix, advanced: true},
      {id: 'place', postman: 'addTokenTo', initial: 'header', options: ['header', 'query'], advanced: true},
      {
        id: 'key',
        postman: 'queryParamKey',
        initial: 'token',
        when: auth => auth.place === 'query',
        advanced: true
      }
    ]
  },
  awsv4: {
    name: 'AWS Signature',
    fields: [
      {id: 'user', postman: 'accessKey', required: true},
      {id: 'secret', postman: 'secretKey', secret: true, required: true},
      {id: 'region', postman: 'region', initial: 'us-east-1', required: true},
      {id: 'service', postman: 'service', initial: 'execute-api', required: true},
      {id: 'sessionToken', postman: 'sessionToken', secret: true}
    ]
  },
  oauth1: {
    name: 'OAuth 1.0',
    fields: [
      {
        id: 'method',
        postman: 'signatureMethod',
        initial: 'HMAC-SHA1',
        options: ['HMAC', 'RSA']
          .flatMap(kind => ['SHA1', 'SHA256', 'SHA512'].map(size => kind + '-' + size))
          .concat('PLAINTEXT')
      },
      {id: 'user', postman: 'consumerKey', required: true},
      {id: 'secret', postman: 'consumerSecret', secret: true, required: true},
      {id: 'token', postman: 'token'},
      {id: 'tokenSecret', postman: 'tokenSecret', secret: true, when: auth => !pem(auth)},
      {id: 'place', postman: 'addParamsToHeader', initial: 'header', options: ['header', 'query'], advanced: true},
      {id: 'realm', postman: 'realm', when: auth => auth.place !== 'query', advanced: true},
      {id: 'callback', postman: 'callback', advanced: true},
      {id: 'verifier', postman: 'verifier', advanced: true},
      {id: 'bodyHash', postman: 'includeBodyHash', ...yesNo, advanced: true}
    ]
  },
  ntlm: {
    name: 'NTLM',
    fields: [
      {...user, required: true},
      password,
      {id: 'domain', postman: 'domain'},
      {id: 'workstation', postman: 'workstation', advanced: true}
    ]
  },
  hawk: {
    name: 'Hawk',
    fields: [
      {id: 'user', postman: 'authId', required: true},
      {id: 'secret', postman: 'authKey', secret: true, required: true},
      {id: 'algorithm', postman: 'algorithm', initial: 'sha256', options: ['sha256', 'sha1']},
      {id: 'ext', postman: 'extraData', advanced: true},
      {id: 'app', postman: 'app', advanced: true},
      {id: 'delegation', postman: 'delegation', advanced: true},
      {id: 'payloadHash', postman: 'includePayloadHash', ...yesNo, advanced: true}
    ]
  },
  asap: {
    name: 'ASAP',
    fields: [
      {
        id: 'algorithm',
        postman: 'alg',
        initial: 'RS256',
        options: ['RS', 'PS', 'ES'].flatMap(kind => ['256', '384', '512'].map(size => kind + size))
      },
      {id: 'issuer', postman: 'iss', required: true},
      {id: 'audience', postman: 'aud', required: true},
      {id: 'kid', postman: 'kid', required: true},
      {id: 'secret', postman: 'privateKey', secret: true, required: true},
      {id: 'subject', postman: 'sub', advanced: true},
      {id: 'expires', postman: 'exp', initial: '3600', required: true, advanced: true},
      {id: 'claims', postman: 'claims', initial: '{}', json: true, advanced: true}
    ]
  },
  edgegrid: {
    name: 'Akamai EdgeGrid',
    fields: [
      {id: 'accessToken', postman: 'accessToken', required: true},
      {id: 'user', postman: 'clientToken', required: true},
      {id: 'secret', postman: 'clientSecret', secret: true, required: true},
      {id: 'headersToSign', postman: 'headersToSign', advanced: true},
      {id: 'maxBody', postman: 'maxBodySize', initial: '131072', required: true, advanced: true}
    ]
  }
}
// El servidor calcula estas credenciales al enviar. Las demás se añaden al preparar la solicitud.
const signed = ['digest', 'oauth2', 'jwt', 'awsv4', 'oauth1', 'ntlm', 'hawk', 'asap', 'edgegrid']
// Responden a un reto del servidor, así que repiten la petición.
export const challenged = ['digest', 'ntlm']
// La firma incluye la URL exacta. No sirve si el protocolo la cambia al conectar.
export const signsUrl = ['awsv4', 'oauth1', 'hawk', 'edgegrid']
// Dónde va el token que se calcula al enviar, o undefined si el tipo no usa uno.
export function tokenPlace({type, place = 'header', prefix = '', key = 'access_token'} = {}) {
  if (type === 'asap') return {place: 'header', prefix: 'Bearer'}
  if (['oauth2', 'jwt'].includes(type)) return {place, prefix, key}
}

export const authName = type => authTypes[type]?.name ?? (type === 'inherit' ? t('Heredar') : t('Sin autorización'))
export const visibleFields = auth => (authTypes[auth.type]?.fields ?? []).filter(f => !f.when || f.when(auth))

// Mantiene siempre `user` y `secret`, que comparten todos los tipos.
export const newAuth = (type = 'none') => ({
  type,
  user: '',
  secret: '',
  ...Object.fromEntries((authTypes[type]?.fields ?? []).map(({id, initial = ''}) => [id, initial]))
})

export const isReference = text => /^{{[^{}]+}}$/.test(text ?? '')
export const vaultName = text => text?.match(/^{{vault:([\w.-]{1,64})}}$/)?.[1]

// Las credenciales escritas tal cual solo viven en memoria.
export function cleanAuth(auth) {
  if (!auth) return auth
  const copy = {...auth}
  for (const {id} of (authTypes[auth.type]?.fields ?? []).filter(f => f.secret))
    if (!isReference(copy[id])) copy[id] = ''
  return copy
}
export const hasLiteral = auth => {
  const clean = cleanAuth(auth)
  return Object.keys(auth).some(id => auth[id] !== clean[id])
}

// Autorización que se usa de verdad: la propia, la de la carpeta más cercana o la de la colección.
export function authSource(r, c) {
  const own = r.auth ?? newAuth()
  if (own.type !== 'inherit') return {auth: own}
  const keys = folderKeys(r)
  for (let i = keys.length - 1; i >= 0; i--) {
    const auth = c?.folderAuth?.[keys[i]]
    if (auth && auth.type !== 'inherit') return {auth, folder: keys[i], name: r.folders[i]}
  }
  return {auth: c?.auth ?? newAuth(), collection: !!c, name: c?.name}
}
export const withAuth = (r, c) => (r.auth?.type === 'inherit' ? {...r, auth: authSource(r, c).auth} : r)

export function appendQuery(url, key, value) {
  const [base, ...hash] = url.split('#')
  const pair = encodeURIComponent(key) + '=' + encodeURIComponent(value)
  return base + (base.includes('?') ? '&' : '?') + pair + (hash.length ? '#' + hash.join('#') : '')
}
export const withToken = ({url, headers, ...rest}, {place, prefix, key}, token) =>
  place === 'query'
    ? {...rest, headers, url: appendQuery(url, key, token)}
    : {...rest, url, headers: [...headers, ['Authorization', [prefix, token].filter(Boolean).join(' ')]]}

// Resuelve las variables de cada campo y comprueba que no falte ninguno.
export function readAuth(auth, expand) {
  const out = {type: auth.type}
  for (const {id, required} of visibleFields(auth)) {
    out[id] = vaultName(auth[id]) ? auth[id] : expand(auth[id] ?? '')
    if (required && !out[id]) throw Error(t('Completa las credenciales de autorización.'))
  }
  return out
}

const basicToken = (name, secret) =>
  btoa(Array.from(new TextEncoder().encode(name + ':' + secret), n => String.fromCharCode(n)).join(''))

// Qué añade la autorización a una solicitud: cabeceras y URL, un dato firmado por el servidor o el Llavero.
export function applyAuth(auth, expand, {url, headers}) {
  if (auth.type === 'none') return {url, headers}
  // Quien llama debe resolver antes la herencia con withAuth.
  if (!authTypes[auth.type]) throw Error('Autorización sin resolver: ' + auth.type)
  const values = readAuth(auth, expand)
  const {type, secret, key, place} = values
  const name = place === 'query' ? undefined : type === 'apikey' ? key : 'Authorization'
  if (name && headers.some(([k]) => k.toLowerCase() === name.toLowerCase()))
    throw Error(t('La cabecera {name} ya existe.', {name}))
  const vault = vaultName(secret)
  if (
    [values.password, values.sessionToken, values.tokenSecret].some(vaultName) ||
    (vault && (type === 'oauth2' || place === 'query'))
  )
    throw Error(t('El Llavero no funciona con OAuth 2.0 ni con claves en la URL. Usa una variable.'))
  if (vault) {
    if (['basic', 'bearer'].includes(type))
      return {url, headers, vault: {name: vault, type, user: type === 'basic' ? values.user : ''}}
    return {url, headers, vault: {name: vault, auth: values}, ...(type === 'apikey' ? {credentials: [key]} : {})}
  }
  if (signed.includes(type)) return {url, headers, auth: values}
  if (type === 'apikey')
    return place === 'query'
      ? {url: appendQuery(url, key, secret), headers}
      : {url, headers: [...headers, [key, secret]], credentials: [key]}
  const token = type === 'basic' ? 'Basic ' + basicToken(values.user, secret) : 'Bearer ' + secret
  return {url, headers: [...headers, ['Authorization', token]]}
}

const asText = v => (v == null ? '' : String(v))
// Nombres de Postman que no coinciden con los de CuyMan.
const fromPostman = {
  grant: {password_credentials: 'password', authorization_code_with_pkce: 'authorization_code'},
  place: {queryParams: 'query', queryParam: 'query', true: 'header', false: 'query'}
}
const toPostman = {
  oauth2: {
    grant: {password: 'password_credentials', authorization_code: 'authorization_code_with_pkce'},
    place: {query: 'queryParams'}
  },
  jwt: {place: {query: 'queryParam'}},
  oauth1: {place: {header: true, query: false}}
}

// Devuelve undefined si Postman usa un tipo que CuyMan no tiene.
export function importAuth(source) {
  const type = source?.type ?? 'noauth'
  if (type === 'noauth') return newAuth()
  const fields = source[type] ?? []
  const get = key => asText(Array.isArray(fields) ? fields.find(v => v.key === key)?.value : fields[key])
  if (type === 'oauth2') {
    // Un token pegado a mano, sin dirección para renovarlo, equivale a Bearer.
    if (!get('accessTokenUrl') && get('accessToken')) return {...newAuth('bearer'), secret: get('accessToken')}
    if (get('grant_type') === 'implicit') return
  }
  if (!authTypes[type]) return
  const auth = newAuth(type)
  for (const {id, postman, options} of authTypes[type].fields) {
    const value = fromPostman[id]?.[get(postman)] ?? get(postman)
    if (value && (!options || options.includes(value))) auth[id] = value
  }
  if (pem(auth)) auth.secret = get('privateKey') || auth.secret
  return auth
}

// Una autorización heredada no se escribe: así la entiende Postman.
export function exportAuth(source) {
  if (source.type === 'inherit') return {}
  if (!authTypes[source.type]) return {auth: {type: 'noauth'}}
  const auth = cleanAuth(source)
  const {type} = auth
  const rows = visibleFields(auth)
    .filter(f => f.postman)
    .map(({id, postman, boolean}) => {
      const key = id === 'secret' && pem(auth) ? 'privateKey' : postman
      const saved = toPostman[type]?.[id]?.[auth[id]] ?? auth[id] ?? ''
      const value = boolean ? saved === 'true' : saved
      return {key, value, type: typeof value}
    })
  return {auth: {type, [type]: rows}}
}
