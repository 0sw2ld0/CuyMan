import {t} from './i18n.js'

export const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']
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
    auth: {type: 'none', user: '', secret: ''}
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
    request(t('Probar error 404'), 'GET', '{{baseUrl}}/usuarios/999')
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
// Esta función pura también se evalúa dentro de QuickJS. Datos de prueba, nunca secretos.
export const dynamicNames = ['$timestamp', '$isoTimestamp', '$randomInt', '$randomBoolean', '$guid', '$randomUUID']
export function dynamicValue(key) {
  switch (key) {
    case '$timestamp':
      return String(Math.floor(Date.now() / 1000))
    case '$isoTimestamp':
      return new Date().toISOString()
    case '$randomInt':
      return String(Math.floor(Math.random() * 1001))
    case '$randomBoolean':
      return String(Math.random() < 0.5)
    case '$guid':
    case '$randomUUID':
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const n = Math.floor(Math.random() * 16)
        return (c === 'x' ? n : (n & 3) | 8).toString(16)
      })
  }
}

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

export function prepare(req, env, timeout) {
  const vars = new Map(env?.vars.filter(r => r.enabled && r.key).map(r => [r.key, r.value]))
  const expand = text =>
    text.replace(/{{\s*([^{}]+?)\s*}}/g, (_, key) => {
      const generated = dynamicValue(key)
      if (generated !== undefined) return generated
      if (!vars.has(key)) throw new Error(t('Falta la variable «{key}» en el entorno.', {key}))
      return vars.get(key)
    })
  const url = resolvePath(req, expand)
  if (!/^https?:\/\//i.test(url)) throw new Error(t('Escribe una URL con http:// o https://.'))
  const target = new URL(url)
  if (target.username || target.password) throw new Error(t('Coloca las credenciales en Autorización.'))
  const headers = req.headers
    .filter(h => h.enabled && (h.key || h.value))
    .map(h => [expand(h.key.trim()), expand(h.value)])
  const has = name => headers.some(([k]) => k.toLowerCase() === name)
  const {type, user, secret} = req.auth
  const alias = secret?.match(/^{{vault:([\w.-]{1,64})}}$/)?.[1]
  const vault = type !== 'none' && alias ? {name: alias, type, user: type === 'basic' ? expand(user) : ''} : undefined
  if (vault && has('authorization')) throw Error(t('La cabecera Authorization ya existe.'))
  if (type !== 'none' && !vault) {
    if (has('authorization')) throw new Error(t('La cabecera Authorization ya existe.'))
    if (!expand(secret)) throw new Error(t('Completa las credenciales de autorización.'))
    const basic = () =>
      btoa(
        Array.from(new TextEncoder().encode(expand(user) + ':' + expand(secret)), n => String.fromCharCode(n)).join('')
      )
    headers.push(['Authorization', type === 'basic' ? 'Basic ' + basic() : 'Bearer ' + expand(secret)])
  }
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
      ...(vault ? {vault} : {}),
      headers: headers.filter(([k]) => k.toLowerCase() !== 'content-type')
    }
  }
  if (!['GET', 'HEAD'].includes(req.method) && ['urlencoded', 'graphql'].includes(req.format)) {
    const form = req.format === 'urlencoded'
    const body = form
      ? new URLSearchParams(
          (req.encoded ?? []).filter(p => p.enabled).map(p => [expand(p.key), expand(p.value)])
        ).toString()
      : graphqlBody({
          query: expand(req.body),
          variables: expand(req.graphVars ?? ''),
          operationName: expand(req.operationName ?? '')
        })
    if (!has('content-type'))
      headers.push(['Content-Type', form ? 'application/x-www-form-urlencoded' : 'application/json'])
    return {url, method: req.method, headers, body, timeout, ...(vault ? {vault} : {})}
  }
  const body = req.format === 'Ninguno' || ['GET', 'HEAD'].includes(req.method) ? '' : expand(req.body)
  if (body && req.format === 'JSON') {
    try {
      JSON.parse(body)
    } catch (e) {
      throw new Error(t('JSON inválido. {error}', {error: e.message}), {cause: e})
    }
  }
  if (body && !has('content-type'))
    headers.push(['Content-Type', req.format === 'JSON' ? 'application/json' : 'text/plain; charset=utf-8'])
  return {url, method: req.method, headers, body, timeout, ...(vault ? {vault} : {})}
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
  const implied = input.redirects && input.method === 'POST' && (input.body || input.parts)
  const verb = input.method === 'HEAD' ? '-I' : implied ? '' : '-X ' + input.method
  const args = [['curl', input.redirects ? '-L' : '', verb, quote(input.url)].filter(Boolean).join(' ')]
  for (const [key, value] of input.headers) args.push('-H ' + quote(key + ': ' + value))
  if (input.body) args.push('--data-raw ' + quote(input.body))
  for (const p of input.parts ?? []) {
    if (p.type === 'text') args.push('--form-string ' + quote(p.key + '=' + p.value))
    else
      for (const file of p.files) {
        if (!/^[\w.[\]-]+$/.test(p.key)) throw new Error(t('Clave de archivo incompatible con cURL.'))
        args.push('-F ' + quote(p.key + '=@"' + file.name.replace(/["\\]/g, '\\$&') + '"'))
      }
  }
  return args.join(' ' + String.fromCharCode(92, 10) + '  ')
}

// Las credenciales directas solo viven en la pestaña abierta.
export function storable(req) {
  const copy = structuredClone(req)
  for (const row of copy.parts ?? []) row.files = []
  if (!/^{{[^{}]+}}$/.test(copy.auth.secret)) copy.auth.secret = ''
  return copy
}

const schema = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
const asText = v => (v == null ? '' : String(v))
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

function importAuth(auth) {
  if (!['bearer', 'basic'].includes(auth?.type)) return {type: 'none', user: '', secret: ''}
  const fields = auth[auth.type] || []
  const get = k => asText(Array.isArray(fields) ? fields.find(v => v.key === k)?.value : fields[k])
  return {type: auth.type, user: get('username'), secret: get(auth.type === 'basic' ? 'password' : 'token')}
}

function exportAuth({type, user, secret}) {
  const attr = (key, value) => ({key, value, type: 'string'})
  if (type === 'basic') return {type, basic: [attr('username', user), attr('password', secret)]}
  if (type === 'bearer') return {type, bearer: [attr('token', secret)]}
  return {type: 'noauth'}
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
    /^(?:(https?):\/\/)?(\[[^\]]+\]|[^/:?#]+)(?::(\d+))?(?:\/([^?#]*))?(?:\?[^#]*)?(?:#(.*))?$/i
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
  for (const [i, name] of (req.folders ?? []).entries()) {
    const path = req.folderKeys?.[i] ?? JSON.stringify(req.folders.slice(0, i + 1))
    groups.push({label: t('Carpeta · {name}', {name}), events: c?.folderEvents?.[path] ?? []})
  }
  groups.push({label: t('Solicitud'), events: req.events ?? []})
  return groups
}
export function importCollection(doc) {
  if (!(doc?.info?.name && Array.isArray(doc.item)))
    throw new Error(t('Selecciona una colección Postman v2 o un entorno.'))
  const items = []
  const warnings = new Set()
  const folderEvents = {},
    folderMeta = {}
  let folderIndex = 0
  function visit(entries, folders, parentAuth, behavior, keys = []) {
    for (const entry of entries) {
      const name = asText(entry.name) || t('Sin nombre')
      if (Array.isArray(entry.item)) {
        // Las carpetas homónimas no deben compartir scripts por accidente.
        const key = 'folder-' + ++folderIndex
        folderEvents[key] = readEvents(entry.event)
        folderMeta[key] = description(entry)
        const inherited = {...behavior, ...entry.protocolProfileBehavior}
        visit(entry.item, [...folders, name], entry.auth ?? parentAuth, inherited, [...keys, key])
        continue
      }
      const src = typeof entry.request === 'string' ? {method: 'GET', url: entry.request} : entry.request
      const link = readUrl(src?.url)
      const method = asText(src?.method || 'GET').toUpperCase()
      if (!methods.includes(method) || !link) throw new Error(t('Método o URL incompatible en «{name}».', {name}))
      const settings = readSettings(behavior, entry.protocolProfileBehavior)
      const r = Object.assign(request(name, method, link), description(src), settings)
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
        const basename = path => asText(path).split(/[\\/]/).pop()
        r.parts = (src.body.formdata ?? []).map(p => ({
          ...part(asText(p.key), p.type === 'file' ? 'file' : 'text', asText(p.value)),
          src: Array.isArray(p.src) ? p.src.map(basename) : basename(p.src) || null,
          enabled: !p.disabled,
          contentType: asText(p.contentType)
        }))
      } else if (src.body?.mode) warnings.add(t('Cuerpo') + ' ' + src.body.mode)
      const auth = src.auth ?? parentAuth
      if (auth?.type && !['basic', 'bearer', 'noauth'].includes(auth.type))
        warnings.add(t('Autorización') + ' ' + auth.type)
      r.auth = importAuth(auth)
      const saved = storable(r)
      if (r.auth.secret !== saved.auth.secret) warnings.add(t('Contraseñas o tokens literales en Autorización'))
      items.push(saved)
    }
  }
  visit(doc.item, [], doc.auth, doc.protocolProfileBehavior)
  return {
    collection: {
      id: uid(),
      name: asText(doc.info.name),
      items,
      vars: importPairs(doc.variable),
      events: readEvents(doc.event),
      folderEvents,
      folderMeta,
      ...description(doc.info),
      imported: true
    },
    warnings: [...warnings]
  }
}

export function exportCollection(c) {
  const item = [],
    groups = new Map()
  for (const source of c.items) {
    const r = storable(source)
    let folder = item
    for (const [i, name] of (r.folders ?? []).entries()) {
      const key = r.folderKeys?.[i] ?? JSON.stringify(r.folders.slice(0, i + 1))
      let group = groups.get(key)
      if (!group) {
        group = {name, item: [], ...description(c.folderMeta?.[key]), ...withEvents(c.folderEvents?.[key])}
        groups.set(key, group)
        folder.push(group)
      }
      folder = group.item
    }
    const req = {
      method: r.method,
      header: exportPairs(r.headers),
      url: exportUrl(r),
      auth: exportAuth(r.auth),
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
    folder.push({
      ...(r.postmanId ? {id: r.postmanId} : {}),
      name: r.name,
      request: req,
      response: [],
      ...withSettings(r.settings),
      ...withEvents(r.events)
    })
  }
  return {
    info: {_postman_id: c.id, name: c.name, schema, ...description(c)},
    item,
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
    _postman_exported_using: 'CuyMan/0.29.0'
  }
}
