import {responseCases} from './response-contract.js'
import {parse} from 'yaml'
import {newAuth} from './public/auth.js'
import {uid, request, methods, pair, part, updateQuery} from './public/model.js'
import {t} from './public/i18n.js'

// Solo se recorren referencias al documento recibido. Nunca se descargan esquemas.
export function openApi(text) {
  let doc
  try {
    doc = JSON.parse(text)
  } catch {
    doc = parse(text, {schema: 'core', maxAliasCount: 0, prettyErrors: false})
  }
  const v2 = doc?.swagger === '2.0' || doc?.swagger === 2
  if ((!v2 && !/^3\.\d+\.\d+/.test(doc?.openapi)) || !doc.paths || typeof doc.paths !== 'object')
    throw Error(t('Elige un archivo Swagger 2.0 u OpenAPI 3.x con paths.'))
  const warnings = new Set(),
    items = [],
    variables = new Map()
  let budget = 30000,
    bytes = 0
  function ref(x, depth = 0) {
    if (--budget < 0) throw Error(t('Esquema demasiado complejo.'))
    if (!x?.$ref) return x ?? {}
    if (depth > 12 || typeof x.$ref !== 'string' || !x.$ref.startsWith('#/')) {
      warnings.add(t('Se omitieron referencias externas o cíclicas.'))
      return {}
    }
    let node = doc
    for (const token of x.$ref.slice(2).split('/')) {
      const key = decodeURIComponent(token).replaceAll('~1', '/').replaceAll('~0', '~')
      if (!node || !Object.hasOwn(node, key)) {
        warnings.add(t('Hay referencias sin resolver.'))
        return {}
      }
      node = node[key]
    }
    return ref(node, depth + 1)
  }
  function sample(input, depth = 0) {
    if (depth > 6) return null
    const s = ref(input)
    const value = s.example ?? s.default ?? s.enum?.[0]
    if (value !== undefined) return value
    if (s.oneOf || s.anyOf) return sample((s.oneOf ?? s.anyOf)[0], depth + 1)
    if (s.allOf) return Object.fromEntries(s.allOf.flatMap(x => Object.entries(sample(x, depth + 1) ?? {})))
    if (s.type === 'array') return [sample(s.items, depth + 1)]
    if (s.properties || s.type === 'object')
      return Object.fromEntries(
        Object.entries(s.properties ?? {})
          .filter(([, v]) => !ref(v).readOnly)
          .map(([k, v]) => [k, sample(v, depth + 1)])
      )
    return {integer: 0, number: 0, boolean: false}[s.type] ?? ''
  }
  function variable(key, value = '') {
    if (typeof key !== 'string' || /[{}\r\n]/.test(key)) throw Error(t('Nombre de parámetro no válido.'))
    if (!variables.has(key)) variables.set(key, pair(key, String(value)))
    return '{{' + key + '}}'
  }
  function base(server) {
    const href = String(server?.url ?? '').replace(/\{([^{}]+)\}/g, (_, k) => server.variables?.[k]?.default ?? '')
    return href.replace(/\/+$/, '')
  }
  // Elige el primer flujo que CuyMan sabe usar. El identificador y el secreto quedan como variables.
  function oauth({flows, flow, tokenUrl, authorizationUrl}, scopes) {
    const names = {
      clientCredentials: 'client_credentials',
      application: 'client_credentials',
      authorizationCode: 'authorization_code',
      accessCode: 'authorization_code',
      password: 'password'
    }
    const options = flows ?? {[flow]: {tokenUrl, authorizationUrl}}
    const chosen = Object.keys(names).find(name => options[name]?.tokenUrl)
    if (!chosen) return newAuth()
    const grant = names[chosen]
    return {
      ...newAuth('oauth2'),
      grant,
      tokenUrl: String(options[chosen].tokenUrl),
      authUrl: String(options[chosen].authorizationUrl ?? ''),
      clientId: variable('clientId'),
      secret: variable('clientSecret'),
      scope: Array.isArray(scopes) ? scopes.join(' ') : '',
      ...(grant === 'password' ? {user: variable('usuario'), password: variable('clave')} : {})
    }
  }
  const global = v2
    ? (doc.host ? (doc.schemes?.[0] ?? 'https') + '://' + doc.host : '') + (doc.basePath ?? '')
    : base(doc.servers?.[0])
  const baseVars = new Map()
  for (const [path, entry] of Object.entries(doc.paths)) {
    if (!path.startsWith('/')) continue
    const route = ref(entry)
    for (const [verb, op] of Object.entries(route)) {
      const method = verb.toUpperCase()
      if (!methods.includes(method)) {
        if (verb === 'trace') warnings.add(t('TRACE no está disponible.'))
        continue
      }
      const prefix = (base(op.servers?.[0] ?? route.servers?.[0]) || global).replace(/\/+$/, '')
      if (!baseVars.has(prefix))
        baseVars.set(prefix, baseVars.size ? 'openapiBaseUrl' + (baseVars.size + 1) : 'openapiBaseUrl')
      if (!/^https?:\/\//i.test(prefix)) warnings.add(t('Completa la URL base en las variables de la colección.'))
      const params = new Map()
      for (const raw of [...(route.parameters ?? []), ...(op.parameters ?? [])]) {
        const p = ref(raw)
        if (typeof p.name === 'string' && p.name && p.in) params.set(p.in + ':' + p.name, p)
      }
      const url =
        variable(baseVars.get(prefix), prefix) +
        path.replace(/\{([^{}]+)\}/g, (_, k) => {
          const p = params.get('path:' + k)
          const v = p?.example ?? sample(p?.schema ?? p)
          return v === '' ? variable(k) : encodeURIComponent(String(v))
        })
      const r = request(String(op.summary || op.operationId || method + ' ' + path), method, url)
      r.folders = op.tags?.length ? [String(op.tags[0])] : []
      const cases = responseCases({...op, produces: op.produces ?? doc.produces}, ref, warnings)
      if (cases.length) r.responseCases = method === 'HEAD' ? cases.map(({status}) => ({status, json: false})) : cases
      const query = []
      let body
      for (const p of params.values()) {
        const v = p.example ?? sample(p.schema ?? p)
        const value = typeof v === 'object' ? JSON.stringify(v) : String(v)
        const row = pair(String(p.name), value || (p.required ? variable(p.name) : ''), !!p.required)
        if (p.in === 'query') query.push(row)
        if (p.in === 'header') r.headers.push(row)
        if (p.in === 'body') body = v
        if (p.in === 'formData') r.parts.push(part(p.name, p.type === 'file' ? 'file' : 'text', value))
        if (p.in === 'cookie') warnings.add(t('Configura las cookies manualmente.'))
      }
      updateQuery(r, query)
      const content = ref(op.requestBody).content ?? {}
      const mime = Object.keys(content).find(k => /json/i.test(k)) ?? Object.keys(content)[0]
      if (mime) {
        const media = content[mime]
        const schema = ref(media.schema)
        if (mime === 'multipart/form-data') {
          for (const [k, v] of Object.entries(schema.properties ?? {}))
            r.parts.push(part(k, ref(v).format === 'binary' ? 'file' : 'text', String(sample(v))))
        } else {
          body = media.example ?? ref(Object.values(media.examples ?? {})[0]).value ?? sample(schema)
          r.headers.push(pair('Content-Type', mime))
        }
      }
      if (!['GET', 'HEAD'].includes(method)) {
        if (r.parts.length) r.format = 'form-data'
        else if (body !== undefined) {
          r.format = mime && !/json/i.test(mime) ? 'Texto' : 'JSON'
          r.body =
            mime === 'application/x-www-form-urlencoded'
              ? new URLSearchParams(body).toString()
              : r.format === 'Texto'
                ? String(body)
                : JSON.stringify(body, null, 2)
        }
      }
      const security = op.security ?? doc.security
      if (security?.length) {
        const key = Object.keys(security[0])[0]
        const auth = ref((v2 ? doc.securityDefinitions : doc.components?.securitySchemes)?.[key])
        const scheme = String(auth.scheme ?? auth.type).toLowerCase()
        if (['bearer', 'basic', 'digest', 'ntlm', 'hawk'].includes(scheme)) r.auth = newAuth(scheme)
        else if (auth.type === 'apiKey' && ['header', 'query'].includes(auth.in) && typeof auth.name === 'string')
          r.auth = {...newAuth('apikey'), key: auth.name, secret: variable(key), place: auth.in}
        else if (auth.type === 'oauth2') r.auth = oauth(auth, security[0][key])
        warnings.add(t('Revisa la autorización antes de enviar.'))
      }
      bytes += JSON.stringify(r).length
      if (bytes > 5 * 1024 * 1024 || items.length >= 1000)
        throw Error(t('La colección generada supera 5 MiB o 1000 operaciones.'))
      items.push(r)
    }
  }
  if (!items.length) throw Error(t('No se encontraron operaciones HTTP compatibles.'))
  return {
    bases: [...baseVars.values()],
    collection: {
      id: uid(),
      name: String(doc.info?.title || t('API importada')),
      items,
      vars: [...variables.values()],
      events: [],
      imported: true
    },
    warnings: [...warnings]
  }
}
