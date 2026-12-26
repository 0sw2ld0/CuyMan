import {appendQuery, applyAuth, cleanAuth, exportAuth, hasLiteral, importAuth, newAuth} from './auth.js'
import {dynamicValue, fillDynamic} from './dynamic.js'
import {folderKeys, outline} from './tree.js'
import {t} from './i18n.js'

export const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']
// Una solicitud con este método abre un WebSocket. Solo la app sabe hacerlo.
export const socketMethod = 'WS'
export const isSocket = r => r.method === socketMethod
export const uid = () => crypto.randomUUID()
export const pair = (key = '', value = '', enabled = true) => ({key, value, enabled})
export const asyncExamples = {
  prerequest: `const respuesta = await pm.sendRequest("{{baseUrl}}/uuid")
pm.expect(respuesta.code).to.equal(200)
const id = respuesta.json().uuid
pm.variables.set("idPrueba", id)
pm.request.headers.upsert({ key: "X-Id-Prueba", value: id })`,
  test: `pm.test("${t('Consulta secundaria')}", function (done) {
  pm.sendRequest("{{baseUrl}}/usuarios/1", (error, respuesta) => {
    if (error) return done(error)
    pm.expect(respuesta.code).to.equal(200)
    done()
  })
})`
}
export function request(name = t('Nueva solicitud'), method = 'GET', url = '', data) {
  return {
    id: uid(),
    name,
    method,
    url,
    disabled: [],
    headers: [],
    parts: [],
    events: [],
    format: data ? 'JSON' : 'Ninguno',
    body: data ? JSON.stringify(data, null, 2) : '',
    auth: newAuth()
  }
}
export function initial(origin) {
  const users = [
    request(t('Listar usuarios'), 'GET', '{{baseUrl}}/usuarios?pagina=1&limite=3'),
    request(t('Obtener usuario'), 'GET', '{{baseUrl}}/usuarios/1'),
    request(t('Crear usuario'), 'POST', '{{baseUrl}}/usuarios', {
      nombre: 'Daniela Silva',
      email: 'daniela@example.com',
      ciudad: 'Tacna',
      activo: true
    }),
    request(t('Actualizar usuario'), 'PUT', '{{baseUrl}}/usuarios/1', {
      nombre: 'Valentina Torres',
      email: 'valentina@example.com',
      ciudad: 'Cusco',
      activo: true
    }),
    request(t('Eliminar usuario'), 'DELETE', '{{baseUrl}}/usuarios/6')
  ]
  users[0].headers = [pair('Accept', 'application/json')]
  const tests = [
    {
      ...request(t('Subir archivos'), 'POST', '{{baseUrl}}/eco'),
      format: 'form-data',
      parts: [part('titulo', 'text', 'Ejemplo'), part('archivo', 'file')],
      events: [
        {listen: 'prerequest', code: 'pm.request.headers.upsert({ key: "X-Prueba", value: "CuyMan" })'},
        {
          listen: 'test',
          code: `pm.test("${t('Estado 200')}", () => pm.response.to.have.status(200))
pm.test("${t('Archivo recibido')}", () => {
  pm.expect(pm.response.json().archivos).to.have.length.above(0)
})`
        }
      ]
    },
    {
      ...request(t('Peticiones asíncronas'), 'GET', '{{baseUrl}}/eco'),
      events: [
        {listen: 'prerequest', code: asyncExamples.prerequest},
        {
          listen: 'test',
          code: `pm.test("${t('El eco recibió el UUID')}", () => {
  pm.expect(pm.response.json().cabeceras["x-id-prueba"]).to.equal(pm.variables.get("idPrueba"))
})
${asyncExamples.test}`
        }
      ]
    },
    request(t('Generar UUID'), 'GET', '{{baseUrl}}/uuid'),
    request(t('Inspeccionar envío'), 'POST', '{{baseUrl}}/eco', {mensaje: 'Hola, CuyMan'}),
    request(t('Probar error 404'), 'GET', '{{baseUrl}}/usuarios/999'),
    request(t('Eventos en vivo'), 'GET', '{{baseUrl}}/eventos?cantidad=5&cada=600'),
    {
      ...request(t('Eco por WebSocket'), socketMethod, '{{baseUrl}}/eco', {mensaje: 'Hola, {{$randomFirstName}}'}),
      headers: []
    }
  ]
  const env = {id: uid(), name: 'Local', vars: [pair('baseUrl', origin + '/api')]}
  return {
    collections: [
      {id: uid(), name: t('API de usuarios'), items: users},
      {id: uid(), name: t('Pruebas HTTP'), items: tests}
    ],
    envs: [env],
    envId: env.id,
    timeout: 30
  }
}

function decode(text) {
  try {
    return decodeURIComponent(text.replaceAll('+', ' '))
  } catch {
    return text
  }
}
const encode = value => encodeURIComponent(value).replace(/%7B/gi, '{').replace(/%7D/gi, '}')
export function params(req) {
  const query = req.url.split('#')[0].split('?').slice(1).join('?')
  const rows = query
    ? query.split('&').map(raw => {
        const [key, ...rest] = raw.split('=')
        return {...pair(decode(key), decode(rest.join('='))), raw}
      })
    : []
  for (const row of req.disabled) rows.splice(row.position, 0, {...row})
  return rows
}

export function updateQuery(req, rows) {
  const [base, ...hash] = req.url.split('#')
  req.disabled = []
  const query = []
  rows
    .filter(r => r.key || r.value)
    .forEach((row, position) => {
      if (!row.enabled) req.disabled.push({...row, position})
      else query.push(row.raw ?? encode(row.key) + '=' + encode(row.value))
    })
  req.url = base.split('?')[0] + (query.length ? '?' + query.join('&') : '') + (hash.length ? '#' + hash.join('#') : '')
}

export function part(key = '', type = 'text', value = '') {
  return {...pair(key, value), type, src: null, files: []}
}
// Archivo que se envía tal cual como cuerpo. Solo se guarda su nombre; el contenido se vuelve a elegir.
export const binaryFile = (src, files = []) => ({src: src || files[0]?.name || null, files})
export function resolvePath(req, expand) {
  const pathVars = new Map((req.pathVars ?? []).filter(v => v.enabled).map(v => [v.key, v.value]))
  const raw = req.url.trim()
  const head = raw.split(/[?#]/, 1)[0]
  const path = head.replace(/\/:([^/]+)(?=\/|$)/g, (segment, key) => {
    if (!pathVars.has(key)) return segment
    const value = expand(pathVars.get(key))
    if (value === '.' || value === '..') throw Error(t('Valor de ruta no válido para {key}', {key}))
    return '/' + encodeURIComponent(value)
  })
  return expand(path + raw.slice(head.length))
}

export function graphqlBody({query, variables, operationName}) {
  if (typeof query !== 'string' || !query.trim()) throw Error(t('Falta la consulta GraphQL.'))
  let data = variables
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data.trim() || '{}')
    } catch {
      throw Error(t('JSON inválido en las variables de GraphQL.'))
    }
  }
  if (data != null && (Array.isArray(data) || typeof data !== 'object'))
    throw Error(t('Usa un objeto de variables GraphQL.'))
  return JSON.stringify({query, variables: data ?? {}, operationName: operationName || undefined})
}

// Sustituye {{variables}}. Si una clave se repite vale la última, que es la del ámbito más cercano.
export function expander(rows = []) {
  const vars = new Map(rows.filter(r => r.enabled && r.key).map(r => [r.key, r.value]))
  return text =>
    text.replace(/{{\s*([^{}]+?)\s*}}/g, (_, key) => {
      const generated = dynamicValue(key)
      if (generated !== undefined) return generated
      if (!vars.has(key)) throw new Error(t('Falta la variable «{key}» en el entorno.', {key}))
      return vars.get(key)
    })
}

// Dirección, cabeceras y autorización con las variables resueltas.
function resolveTarget(req, expand, address) {
  const target = new URL(address)
  if (target.username || target.password) throw new Error(t('Coloca las credenciales en Autorización.'))
  const own = req.headers.filter(h => h.enabled && (h.key || h.value)).map(h => [expand(h.key.trim()), expand(h.value)])
  return applyAuth(req.auth, expand, {url: address, headers: own})
}

// La autorización heredada se resuelve antes, con withAuth(req, colección).
export function prepare(req, env, timeout) {
  if (isSocket(req)) throw new Error(t('Esta acción solo admite solicitudes HTTP.'))
  const expand = expander(env?.vars)
  const address = resolvePath(req, expand)
  if (/^wss?:\/\//i.test(address)) throw new Error(t('Elige el método WS para abrir una dirección ws:// o wss://.'))
  if (!/^https?:\/\//i.test(address)) throw new Error(t('Escribe una URL con http:// o https://.'))
  const {url, headers, ...access} = resolveTarget(req, expand, address)
  const has = name => headers.some(([k]) => k.toLowerCase() === name)
  if (req.format === 'form-data' && !['GET', 'HEAD'].includes(req.method)) {
    const parts = req.parts
      .filter(p => p.enabled && (p.key || p.value || p.type === 'file'))
      .map(p => {
        const key = expand(p.key.trim())
        if (!key) throw new Error(t('Completa la clave de cada campo del formulario.'))
        if (p.type === 'file' && !p.files?.length) throw new Error(t('Selecciona un archivo para «{key}».', {key}))
        return {...p, key, value: expand(p.value)}
      })
    if (!parts.length) throw new Error(t('Añade un campo al formulario.'))
    return {
      url,
      method: req.method,
      body: '',
      timeout,
      parts,
      ...access,
      headers: headers.filter(([k]) => k.toLowerCase() !== 'content-type')
    }
  }
  if (req.format === 'binary' && !['GET', 'HEAD'].includes(req.method)) {
    const file = req.file?.files?.[0]
    if (!file) throw new Error(t('Selecciona el archivo que se envía como cuerpo.'))
    if (!has('content-type')) headers.push(['Content-Type', file.type || 'application/octet-stream'])
    return {url, method: req.method, headers, body: '', file, timeout, ...access}
  }
  if (!['GET', 'HEAD'].includes(req.method) && ['urlencoded', 'graphql'].includes(req.format)) {
    const form = req.format === 'urlencoded'
    const body = form
      ? new URLSearchParams(
          (req.encoded ?? []).filter(p => p.enabled).map(p => [expand(p.key), expand(p.value)])
        ).toString()
      : graphqlBody({
          query: expand(req.body),
          variables: expand(fillDynamic(req.graphVars ?? '', true)),
          operationName: expand(req.operationName ?? '')
        })
    if (!has('content-type'))
      headers.push(['Content-Type', form ? 'application/x-www-form-urlencoded' : 'application/json'])
    return {url, method: req.method, headers, body, timeout, ...access}
  }
  const body =
    req.format === 'Ninguno' || ['GET', 'HEAD'].includes(req.method)
      ? ''
      : expand(fillDynamic(req.body, req.format === 'JSON'))
  if (body && req.format === 'JSON') {
    try {
      JSON.parse(body)
    } catch (e) {
      throw new Error(t('JSON inválido. {error}', {error: e.message}), {cause: e})
    }
  }
  if (body && !has('content-type'))
    headers.push(['Content-Type', req.format === 'JSON' ? 'application/json' : 'text/plain; charset=utf-8'])
  return {url, method: req.method, headers, body, timeout, ...access}
}

// Conexión WebSocket. Con una variable como {{baseUrl}}, http pasa a ws y https a wss.
export function prepareSocket(req, env, timeout) {
  const expand = expander(env?.vars)
  const address = resolvePath(req, expand).replace(/^http(?=s?:\/\/)/i, 'ws')
  if (!/^wss?:\/\//i.test(address)) throw new Error(t('Escribe una URL con ws:// o wss://.'))
  return {...resolveTarget(req, expand, address), timeout}
}
// Formato de los mensajes. Los demás tipos de cuerpo solo existen en HTTP.
export const messageFormats = ['JSON', 'Texto', 'binary']
export const messageFormat = req => (messageFormats.includes(req.format) ? req.format : 'Texto')
export function prepareMessage(req, env) {
  const format = messageFormat(req)
  if (format === 'binary') {
    const file = req.file?.files?.[0]
    if (!file) throw new Error(t('Selecciona el archivo que se envía como mensaje.'))
    return {file}
  }
  const text = expander(env?.vars)(fillDynamic(req.body, format === 'JSON'))
  if (!text) throw new Error(t('Escribe un mensaje.'))
  if (format === 'JSON') {
    try {
      JSON.parse(text)
    } catch (e) {
      throw new Error(t('JSON inválido. {error}', {error: e.message}), {cause: e})
    }
  }
  return {text}
}

// En la app ambas opciones están activas salvo que se desactiven en Preferencias.
export const sendDefaults = db => ({redirects: db.redirects !== false, cookies: db.cookies !== false})
// Lo que indique la solicitud o, si no indica nada, la preferencia general.
export function sendOptions(req, {redirects, cookies}) {
  return {redirects: req.settings?.redirects ?? redirects, cookies: req.settings?.cookies ?? cookies}
}

export function curl(input) {
  if (input.vault) throw Error(t('Las credenciales del Llavero no se exportan a cURL.'))
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'"
  // Con -X POST, cURL repetiría el POST en cada salto. Si hay cuerpo, ya elige POST por su cuenta.
  const implied = input.redirects && input.method === 'POST' && (input.body || input.parts || input.file)
  const verb = input.method === 'HEAD' ? '-I' : implied ? '' : '-X ' + input.method
  // Sin -g, cURL interpreta los corchetes y las llaves de la URL como rangos.
  const literal = /[[\]{}]/.test(input.url) ? '-g' : ''
  const {type, user, secret, region, service, sessionToken, place, prefix, key: param} = input.auth ?? {}
  // El token se calcula al enviar, así que el comando deja su sitio marcado.
  const token = ['oauth2', 'jwt'].includes(type) ? place : undefined
  const address =
    token === 'query'
      ? quote(appendQuery(input.url.split('#')[0], param ?? 'access_token', '')) + '"$TOKEN"'
      : quote(input.url)
  const args = [['curl', literal, input.redirects ? '-L' : '', verb, address].filter(Boolean).join(' ')]
  if (type === 'digest') args.push('--digest -u ' + quote(user + ':' + secret))
  if (type === 'awsv4') {
    args.push('--aws-sigv4 ' + quote(`aws:amz:${region}:${service}`) + ' -u ' + quote(user + ':' + secret))
    if (sessionToken) args.push('-H ' + quote('X-Amz-Security-Token: ' + sessionToken))
  }
  if (token && token !== 'query')
    args.push('-H ' + quote(['Authorization:', prefix, ''].filter(v => v !== undefined).join(' ')) + '"$TOKEN"')
  for (const [key, value] of input.headers) args.push('-H ' + quote(key + ': ' + value))
  if (input.body) args.push('--data-raw ' + quote(input.body))
  if (input.file) args.push('--data-binary ' + quote('@' + input.file.name))
  for (const p of input.parts ?? []) {
    if (p.type === 'text') args.push('--form-string ' + quote(p.key + '=' + p.value))
    else
      for (const file of p.files) {
        if (!/^[\w.[\]-]+$/.test(p.key)) throw new Error(t('Clave de archivo incompatible con cURL.'))
        const mime = p.contentType ? ';type=' + p.contentType : ''
        args.push('-F ' + quote(p.key + '=@"' + file.name.replace(/["\\]/g, '\\$&') + '"' + mime))
      }
  }
  return args.join(' ' + String.fromCharCode(92, 10) + '  ')
}

// Las credenciales directas solo viven en la pestaña abierta.
export function storable(req) {
  const copy = structuredClone(req)
  for (const row of [...(copy.parts ?? []), ...(copy.file ? [copy.file] : [])]) row.files = []
  copy.auth = cleanAuth(copy.auth)
  return copy
}

// Lo mismo para una colección con credenciales propias o en sus carpetas.
export function storableCollection(c) {
  if (!c.auth && !c.folderAuth) return c
  const folderAuth = Object.fromEntries(Object.entries(c.folderAuth ?? {}).map(([k, auth]) => [k, cleanAuth(auth)]))
  return {...c, auth: cleanAuth(c.auth), folderAuth}
}

const schema = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
const asText = v => (v == null ? '' : String(v))
const basename = path => asText(path).split(/[\\/]/).pop()
const description = source => {
  const d = source?.description
  if (typeof d === 'string') return {description: d}
  if (typeof d?.content === 'string') return {description: {content: d.content, type: asText(d.type) || 'text/plain'}}
  return {}
}
const importPairs = arr =>
  (arr || []).map(h => ({
    ...pair(asText(h.key ?? h.id), asText(h.value), !h.disabled && h.enabled !== false),
    ...description(h)
  }))
const exportPairs = rows =>
  rows.map(row => ({
    key: row.key,
    value: row.value,
    disabled: !row.enabled,
    ...description(row)
  }))
function readHeaders(header) {
  if (typeof header !== 'string') return importPairs(header)
  return header
    .split(/\r?\n/)
    .filter(line => line.trim())
    .map(line => {
      const i = line.indexOf(':')
      if (i < 1) throw Error(t('Cabecera de Postman inválida.'))
      return pair(line.slice(0, i).trim(), line.slice(i + 1).trim())
    })
}

function readUrl(url) {
  if (typeof url === 'string') return url
  if (url?.raw) return asText(url.raw)
  if (!url?.host) return ''
  const host = Array.isArray(url.host) ? url.host.join('.') : url.host
  const path = Array.isArray(url.path) ? url.path.join('/') : url.path
  return (
    (url.protocol ? url.protocol + '://' : '') +
    host +
    (url.port ? ':' + url.port : '') +
    (path ? '/' + path : '') +
    (url.hash ? '#' + url.hash : '')
  )
}

function exportUrl(r) {
  const match = r.url.match(
    /^(?:(https?|wss?):\/\/)?(\[[^\]]+\]|[^/:?#]+)(?::(\d+))?(?:\/([^?#]*))?(?:\?[^#]*)?(?:#(.*))?$/i
  )
  if (!match)
    return r.pathVars?.length ? {raw: r.url, variable: exportPairs(r.pathVars), query: exportPairs(params(r))} : r.url
  const [, protocol, host, port, path, hash] = match
  return {
    raw: r.url,
    protocol,
    host: [host],
    port,
    path: path?.split('/'),
    query: exportPairs(params(r)),
    hash,
    ...(r.pathVars?.length ? {variable: exportPairs(r.pathVars)} : {})
  }
}

// Ajustes de Postman con equivalente en CuyMan. Los más cercanos a la solicitud tienen prioridad.
function readSettings(...sources) {
  const {followRedirects, disableCookies} = Object.assign({}, ...sources)
  const settings = {}
  if (typeof followRedirects === 'boolean') settings.redirects = followRedirects
  if (typeof disableCookies === 'boolean') settings.cookies = !disableCookies
  return Object.keys(settings).length ? {settings} : {}
}
function withSettings({redirects, cookies} = {}) {
  if (redirects === undefined && cookies === undefined) return {}
  return {
    protocolProfileBehavior: {
      ...(redirects === undefined ? {} : {followRedirects: redirects}),
      ...(cookies === undefined ? {} : {disableCookies: !cookies})
    }
  }
}

function readEvents(list = []) {
  return list
    .filter(e => ['prerequest', 'test'].includes(e.listen) && e.script?.exec != null)
    .map(e => ({
      listen: e.listen,
      disabled: !!(e.disabled || e.script.disabled),
      code: Array.isArray(e.script.exec) ? e.script.exec.join('\n') : asText(e.script.exec)
    }))
}
function withEvents(events) {
  if (!events?.length) return {}
  return {
    event: events.map(e => ({
      listen: e.listen,
      disabled: !!e.disabled,
      script: {type: 'text/javascript', exec: e.code.split('\n')}
    }))
  }
}
export function scriptGroups(req, c) {
  const groups = [{label: t('Colección'), events: c?.events ?? []}]
  for (const [i, key] of folderKeys(req).entries())
    groups.push({label: t('Carpeta · {name}', {name: req.folders[i]}), events: c?.folderEvents?.[key] ?? []})
  groups.push({label: t('Solicitud'), events: req.events ?? []})
  return groups
}
export function importCollection(doc) {
  if (!(doc?.info?.name && Array.isArray(doc.item)))
    throw new Error(t('Selecciona una colección Postman v2 o un entorno.'))
  const items = []
  const warnings = new Set()
  const folderEvents = {},
    folderMeta = {},
    folderAuth = {}
  let folderIndex = 0
  // Sin autorización propia, Postman usa la de la carpeta o la colección.
  function readAuth(source) {
    if (!source) return newAuth('inherit')
    const auth = importAuth(source)
    if (!auth) warnings.add(t('Autorización') + ' ' + source.type)
    else if (hasLiteral(auth)) warnings.add(t('Contraseñas o tokens literales en Autorización'))
    return cleanAuth(auth ?? newAuth())
  }
  function visit(entries, folders, behavior, keys = []) {
    return entries.map(entry => {
      const name = asText(entry.name) || t('Sin nombre')
      if (Array.isArray(entry.item)) {
        // Las carpetas homónimas no deben compartir scripts por accidente.
        const key = 'folder-' + ++folderIndex
        folderEvents[key] = readEvents(entry.event)
        folderMeta[key] = description(entry)
        if (entry.auth) folderAuth[key] = readAuth(entry.auth)
        const inherited = {...behavior, ...entry.protocolProfileBehavior}
        return {key, name, items: visit(entry.item, [...folders, name], inherited, [...keys, key])}
      }
      const src = typeof entry.request === 'string' ? {method: 'GET', url: entry.request} : entry.request
      const link = readUrl(src?.url)
      const method = asText(src?.method || 'GET').toUpperCase()
      if (![...methods, socketMethod].includes(method) || !link)
        throw new Error(t('Método o URL incompatible en «{name}».', {name}))
      const settings = readSettings(behavior, entry.protocolProfileBehavior)
      const verb = /^wss?:/i.test(link) ? socketMethod : method
      const r = Object.assign(request(name, verb, link), description(src), settings)
      if (typeof entry.id === 'string' && entry.id) r.postmanId = entry.id
      r.folderKeys = keys
      r.folders = folders
      r.events = readEvents(entry.event)
      r.imported = true
      r.headers = readHeaders(src.header)
      if (src.url.variable?.length) r.pathVars = importPairs(src.url.variable)
      if (Array.isArray(src.url.query) && src.url.query.length) {
        const rows = importPairs(src.url.query)
        const active = params(r)
        const enabled = rows.filter(row => row.enabled)
        if (
          enabled.length === active.length &&
          enabled.every((row, i) => row.key === active[i].key && row.value === active[i].value)
        ) {
          enabled.forEach((row, i) => {
            row.raw = active[i].raw
          })
        }
        updateQuery(r, rows)
      }
      if (src.body?.disabled) {
        warnings.add(t('Cuerpo desactivado'))
      } else if (src.body?.mode === 'urlencoded') {
        r.format = 'urlencoded'
        r.encoded = importPairs(src.body.urlencoded)
      } else if (src.body?.mode === 'graphql') {
        const {query, variables, operationName} = src.body.graphql ?? {}
        r.format = 'graphql'
        r.body = asText(query)
        r.graphVars =
          typeof variables === 'object' && variables ? JSON.stringify(variables, null, 2) : asText(variables)
        r.operationName = asText(operationName)
      } else if (src.body?.mode === 'raw') {
        r.body = asText(src.body.raw)
        r.rawLanguage = asText(src.body.options?.raw?.language)
        r.format = r.rawLanguage === 'json' ? 'JSON' : 'Texto'
      } else if (src.body?.mode === 'formdata') {
        r.format = 'form-data'
        r.parts = (src.body.formdata ?? []).map(p => ({
          ...part(asText(p.key), p.type === 'file' ? 'file' : 'text', asText(p.value)),
          src: Array.isArray(p.src) ? p.src.map(basename) : basename(p.src) || null,
          enabled: !p.disabled,
          contentType: asText(p.contentType)
        }))
      } else if (src.body?.mode === 'file') {
        r.format = 'binary'
        r.file = binaryFile(basename(src.body.file?.src))
      } else if (src.body?.mode) warnings.add(t('Cuerpo') + ' ' + src.body.mode)
      r.auth = readAuth(src.auth)
      // Los ejemplos de respuesta se conservan con el formato de Postman.
      if (Array.isArray(entry.response) && entry.response.length) r.examples = entry.response.filter(isExample)
      items.push(r)
      return r.id
    })
  }
  const layout = visit(doc.item, [], doc.protocolProfileBehavior)
  return {
    collection: {
      id: uid(),
      name: asText(doc.info.name),
      items,
      layout,
      auth: doc.auth ? readAuth(doc.auth) : newAuth(),
      vars: importPairs(doc.variable),
      events: readEvents(doc.event),
      folderEvents,
      folderMeta,
      folderAuth,
      ...description(doc.info),
      imported: true
    },
    warnings: [...warnings]
  }
}

function exportRequest(source) {
  const r = storable(source)
  const req = {
    method: r.method,
    header: exportPairs(r.headers),
    url: exportUrl(r),
    ...exportAuth(r.auth),
    ...description(r)
  }
  if (r.format === 'urlencoded') {
    req.body = {mode: 'urlencoded', urlencoded: exportPairs(r.encoded ?? [])}
  } else if (r.format === 'graphql') {
    req.body = {
      mode: 'graphql',
      graphql: {query: r.body, variables: r.graphVars ?? '', operationName: r.operationName || undefined}
    }
  } else if (r.format === 'form-data') {
    req.body = {
      mode: 'formdata',
      formdata: r.parts.map(p => ({
        key: p.key,
        type: p.type,
        disabled: !p.enabled,
        contentType: p.contentType || undefined,
        ...(p.type === 'file' ? {src: p.src} : {value: p.value})
      }))
    }
  } else if (r.format === 'binary') {
    req.body = {mode: 'file', file: r.file?.src ? {src: r.file.src} : {}}
  } else if (r.format !== 'Ninguno') {
    req.body = {
      mode: 'raw',
      raw: r.body,
      options: {
        raw: {
          language: r.format === 'JSON' ? 'json' : r.rawLanguage && r.rawLanguage !== 'json' ? r.rawLanguage : 'text'
        }
      }
    }
  }
  return req
}

const isExample = example => typeof example === 'object' && example !== null && Number.isInteger(example.code)
// Ejemplo de respuesta con el formato de Postman. No guarda las cookies que envió el servidor.
export function responseExample(name, r, {status, reason, headers, text, json}) {
  return {
    name,
    originalRequest: exportRequest(r),
    status: reason,
    code: status,
    _postman_previewlanguage: json ? 'json' : 'text',
    header: headers.filter(([key]) => !/^set-cookie$/i.test(key)).map(([key, value]) => ({key, value})),
    cookie: [],
    body: text
  }
}

export function exportCollection(c) {
  const write = nodes =>
    nodes.map(({r, key, name, items}) =>
      r
        ? {
            ...(r.postmanId ? {id: r.postmanId} : {}),
            name: r.name,
            request: exportRequest(r),
            response: r.examples ?? [],
            ...withSettings(r.settings),
            ...withEvents(r.events)
          }
        : {
            name,
            item: write(items),
            ...description(c.folderMeta?.[key]),
            ...(c.folderAuth?.[key] ? exportAuth(c.folderAuth[key]) : {}),
            ...withEvents(c.folderEvents?.[key])
          }
    )
  return {
    info: {_postman_id: c.id, name: c.name, schema, ...description(c)},
    item: write(outline(c)),
    ...(c.auth && c.auth.type !== 'none' ? exportAuth(c.auth) : {}),
    variable: exportPairs(c.vars ?? []),
    ...withEvents(c.events)
  }
}

export function importEnv(doc) {
  if (!doc?.name || !Array.isArray(doc.values)) throw new Error(t('Entorno inválido.'))
  const vars = importPairs(doc.values)
  doc.values.forEach((v, index) => {
    if (v.type === 'secret') vars[index].type = 'secret'
  })
  return {id: uid(), name: asText(doc.name), vars}
}
export function exportEnv(env) {
  return {
    id: env.id,
    name: env.name,
    values: env.vars.map(row => ({type: 'default', ...row})),
    _postman_variable_scope: 'environment',
    _postman_exported_at: new Date().toISOString(),
    _postman_exported_using: 'CuyMan/0.31.0'
  }
}
