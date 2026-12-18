export const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']
export const uid = () => crypto.randomUUID()
export const pair = (key = '', value = '', enabled = true) => ({ key, value, enabled })
export const asyncExamples = {
  prerequest: `const respuesta = await pm.sendRequest("{{baseUrl}}/uuid")
pm.expect(respuesta.code).to.equal(200)
const id = respuesta.json().uuid
pm.variables.set("idPrueba", id)
pm.request.headers.upsert({ key: "X-Id-Prueba", value: id })`,
  test: `pm.test("Consulta secundaria", function (done) {
  pm.sendRequest("{{baseUrl}}/usuarios/1", (error, respuesta) => {
    if (error) return done(error)
    pm.expect(respuesta.code).to.equal(200)
    done()
  })
})`
}
export function request(name = 'Nueva solicitud', method = 'GET', url = '', data) {
  return {
    id: uid(), name, method, url, disabled: [], headers: [], parts: [], events: [],
    format: data ? 'JSON' : 'Ninguno', body: data ? JSON.stringify(data, null, 2) : '',
    auth: { type: 'none', user: '', secret: '' }
  }
}
export function initial(origin) {
  const users = [
    request('Listar usuarios', 'GET', '{{baseUrl}}/usuarios?pagina=1&limite=3'),
    request('Obtener usuario', 'GET', '{{baseUrl}}/usuarios/1'),
    request('Crear usuario', 'POST', '{{baseUrl}}/usuarios', { nombre: 'Daniela Silva', email: 'daniela@example.com', ciudad: 'Tacna', activo: true }),
    request('Actualizar usuario', 'PUT', '{{baseUrl}}/usuarios/1', { nombre: 'Valentina Torres', email: 'valentina@example.com', ciudad: 'Cusco', activo: true }),
    request('Eliminar usuario', 'DELETE', '{{baseUrl}}/usuarios/6')
  ]
  users[0].headers = [pair('Accept', 'application/json')]
  const tests = [
    { ...request('Subir archivos', 'POST', '{{baseUrl}}/eco'), format: 'form-data',
      parts: [part('titulo', 'text', 'Ejemplo'), part('archivo', 'file')],
      events: [{listen:'prerequest', code:'pm.request.headers.upsert({ key: "X-Prueba", value: "CuyMan" })'},
        {listen:'test', code:'pm.test("Estado 200", () => pm.response.to.have.status(200))\npm.test("Archivo recibido", () => {\n  pm.expect(pm.response.json().archivos).to.have.length.above(0)\n})'}] },
    { ...request('Peticiones asíncronas', 'GET', '{{baseUrl}}/eco'),
      events: [
        { listen:'prerequest', code:asyncExamples.prerequest },
        { listen:'test', code:`pm.test("El eco recibió el UUID", () => {
  pm.expect(pm.response.json().cabeceras["x-id-prueba"]).to.equal(pm.variables.get("idPrueba"))
})
${asyncExamples.test}` }
      ] },
    request('Generar UUID', 'GET', '{{baseUrl}}/uuid'),
    request('Inspeccionar envío', 'POST', '{{baseUrl}}/eco', { mensaje: 'Hola, CuyMan' }),
    request('Probar error 404', 'GET', '{{baseUrl}}/usuarios/999')
  ]
  const env = { id: uid(), name: 'Local', vars: [pair('baseUrl', origin + '/api')] }
  return {
    collections: [{ id: uid(), name: 'API de usuarios', items: users }, { id: uid(), name: 'Pruebas HTTP', items: tests }],
    envs: [env], envId: env.id, timeout: 30
  }
}

function decode(text) {
  try { return decodeURIComponent(text.replaceAll('+', ' ')) } catch { return text }
}
const encode = value => encodeURIComponent(value).replace(/%7B/gi, '{').replace(/%7D/gi, '}')
export function params(req) {
  const query = req.url.split('#')[0].split('?').slice(1).join('?')
  const rows = query ? query.split('&').map(raw => {
    const [key, ...rest] = raw.split('=')
    return { ...pair(decode(key), decode(rest.join('='))), raw }
  }) : []
  for (const row of req.disabled) rows.splice(row.position, 0, { ...row })
  return rows
}

export function updateQuery(req, rows) {
  const [base, ...hash] = req.url.split('#')
  req.disabled = []
  const query = []
  rows.filter(r => r.key || r.value).forEach((row, position) => {
    if (!row.enabled) req.disabled.push({ ...row, position })
    else query.push(row.raw ?? (encode(row.key) + '=' + encode(row.value)))
  })
  req.url = base.split('?')[0] + (query.length ? '?' + query.join('&') : '') + (hash.length ? '#' + hash.join('#') : '')
}

export function part(key = '', type = 'text', value = '') {
  return { ...pair(key, value), type, src: null, files: [] }
}
export function prepare(req, env, timeout) {
  const vars = new Map(env?.vars.filter(r => r.enabled && r.key).map(r => [r.key, r.value]))
  const expand = text => text.replace(/{{\s*([^{}]+?)\s*}}/g, (_, key) => {
    if (!vars.has(key)) throw new Error('Falta la variable «' + key + '» en el entorno.')
    return vars.get(key)
  })
  const url = expand(req.url.trim())
  if (!/^https?:\/\//i.test(url)) throw new Error('Escribe una URL con http:// o https://.')
  const target = new URL(url)
  if (target.username || target.password) throw new Error('Coloca las credenciales en Autorización.')
  const headers = req.headers.filter(h => h.enabled && (h.key || h.value)).map(h => [expand(h.key.trim()), expand(h.value)])
  const has = name => headers.some(([k]) => k.toLowerCase() === name)
  const { type, user, secret } = req.auth
  const alias=secret?.match(/^{{vault:([\w.-]{1,64})}}$/)?.[1]
  const vault=type!=='none' && alias?{name:alias,type,user:type==='basic'?expand(user):''}:undefined
  if (vault && has('authorization')) throw Error('La cabecera Authorization ya existe.')
  if (type !== 'none' && !vault) {
    if (has('authorization')) throw new Error('La cabecera Authorization ya existe.')
    if (!expand(secret)) throw new Error('Completa las credenciales de autorización.')
    const basic = () => btoa(Array.from(new TextEncoder().encode(expand(user) + ':' + expand(secret)), n => String.fromCharCode(n)).join(''))
    headers.push(['Authorization', type === 'basic' ? 'Basic ' + basic() : 'Bearer ' + expand(secret)])
  }
  if (req.format === 'form-data' && !['GET', 'HEAD'].includes(req.method)) {
    const parts = req.parts.filter(p => p.enabled && (p.key || p.value || p.type === 'file')).map(p => {
      const key = expand(p.key.trim())
      if (!key) throw new Error('Completa la clave de cada campo del formulario.')
      if (p.type === 'file' && !p.files?.length) throw new Error('Selecciona un archivo para «' + key + '».')
      return { ...p, key, value: expand(p.value) }
    })
    if (!parts.length) throw new Error('Añade un campo al formulario.')
    return { url, method: req.method, body: '', timeout, parts, ...(vault?{vault}:{}),
      headers: headers.filter(([k]) => k.toLowerCase() !== 'content-type') }
  }
  const body = req.format === 'Ninguno' || ['GET', 'HEAD'].includes(req.method) ? '' : expand(req.body)
  if (body && req.format === 'JSON') {
    try { JSON.parse(body) } catch (e) { throw new Error('JSON inválido. ' + e.message) }
  }
  if (body && !has('content-type')) headers.push(['Content-Type', req.format === 'JSON' ? 'application/json' : 'text/plain; charset=utf-8'])
  return { url, method: req.method, headers, body, timeout, ...(vault?{vault}:{}) }
}

export function curl(input) {
  if (input.vault) throw Error('Las credenciales del Llavero no se exportan a cURL.')
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'"
  const args = ['curl ' + (input.method === 'HEAD' ? '-I' : '-X ' + input.method) + ' ' + quote(input.url)]
  for (const [key, value] of input.headers) args.push('-H ' + quote(key + ': ' + value))
  if (input.body) args.push('--data-raw ' + quote(input.body))
  for (const p of input.parts ?? []) {
    if (p.type === 'text') args.push('--form-string ' + quote(p.key + '=' + p.value))
    else for (const file of p.files) {
      if (!/^[\w.[\]-]+$/.test(p.key)) throw new Error('Clave de archivo incompatible con cURL.')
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
const asText = v => v == null ? '' : String(v)
const importPairs = arr => (arr || []).map(h => pair(asText(h.key), asText(h.value), !h.disabled && h.enabled !== false))
const exportPairs = rows => rows.map(({ key, value, enabled }) => ({ key, value, disabled: !enabled }))

function importAuth(auth) {
  if (!['bearer', 'basic'].includes(auth?.type)) return { type: 'none', user: '', secret: '' }
  const fields = auth[auth.type] || []
  const get = k => asText(Array.isArray(fields) ? fields.find(v => v.key === k)?.value : fields[k])
  return { type: auth.type, user: get('username'), secret: get(auth.type === 'basic' ? 'password' : 'token') }
}

function exportAuth({ type, user, secret }) {
  const attr = (key, value) => ({ key, value, type: 'string' })
  if (type === 'basic') return { type, basic: [attr('username', user), attr('password', secret)] }
  if (type === 'bearer') return { type, bearer: [attr('token', secret)] }
  return { type: 'noauth' }
}

function readUrl(url) {
  if (typeof url === 'string') return url
  if (url?.raw) return asText(url.raw)
  if (!url?.host) return ''
  const host = Array.isArray(url.host) ? url.host.join('.') : url.host
  const path = Array.isArray(url.path) ? url.path.join('/') : url.path
  return (url.protocol ? url.protocol + '://' : '') + host + (url.port ? ':' + url.port : '') +
    (path ? '/' + path : '') + (url.hash ? '#' + url.hash : '')
}

function exportUrl(r) {
  const match = r.url.match(/^(?:(https?):\/\/)?(\[[^\]]+\]|[^/:?#]+)(?::(\d+))?(?:\/([^?#]*))?(?:\?[^#]*)?(?:#(.*))?$/i)
  if (!match) return r.url
  const [, protocol, host, port, path, hash] = match
  return { raw: r.url, protocol, host: [host], port, path: path?.split('/'), query: exportPairs(params(r)), hash }
}

function readEvents(list = []) {
  return list.filter(e => ['prerequest','test'].includes(e.listen) && e.script?.exec != null).map(e => ({
    listen: e.listen, disabled: !!e.disabled,
    code: Array.isArray(e.script.exec) ? e.script.exec.join('\n') : asText(e.script.exec)
  }))
}
function withEvents(events) {
  if (!events?.length) return {}
  return { event: events.map(e => ({ listen: e.listen, disabled: !!e.disabled,
    script: { type: 'text/javascript', exec: e.code.split('\n') } })) }
}
export function scriptGroups(req, c) {
  const groups = [{ label: 'Colección', events: c?.events ?? [] }]
  for (const [i,name] of (req.folders ?? []).entries()) {
    const path = JSON.stringify(req.folders.slice(0,i+1))
    groups.push({ label: 'Carpeta · ' + name, events: c?.folderEvents?.[path] ?? [] })
  }
  groups.push({ label: 'Solicitud', events: req.events ?? [] })
  return groups
}
export function importCollection(doc) {
  if (!(doc?.info?.name && Array.isArray(doc.item))) throw new Error('Selecciona una colección Postman v2 o un entorno.')
  const items = []
  const warnings = new Set()
  const folderEvents = {}
  function visit(entries, folders, parentAuth) {
    for (const entry of entries) {
      const name = asText(entry.name) || 'Sin nombre'
      if (Array.isArray(entry.item)) {
        folderEvents[JSON.stringify([...folders,name])] = readEvents(entry.event)
        visit(entry.item, [...folders, name], entry.auth ?? parentAuth)
        continue
      }
      const src = typeof entry.request === 'string' ? { method: 'GET', url: entry.request } : entry.request
      const link = readUrl(src?.url)
      if (!methods.includes(src?.method) || !link) throw new Error('Método o URL incompatible en «' + name + '».')
      const r = request(name, src.method, link)
      r.folders = folders
      r.events = readEvents(entry.event)
      r.imported = true
      r.headers = importPairs(src.header)
      if (Array.isArray(src.url.query) && src.url.query.length) {
        const rows = importPairs(src.url.query)
        const active = params(r)
        const enabled = rows.filter(row => row.enabled)
        if (enabled.length === active.length && enabled.every((row, i) => row.key === active[i].key && row.value === active[i].value)) {
          enabled.forEach((row, i) => { row.raw = active[i].raw })
        }
        updateQuery(r, rows)
      }
      if (src.body?.mode === 'raw') {
        r.body = asText(src.body.raw)
        r.format = src.body.options?.raw?.language === 'json' ? 'JSON' : 'Texto'
      } else if (src.body?.mode === 'formdata') {
        r.format = 'form-data'
        const basename = path => asText(path).split(/[\\/]/).pop()
        r.parts = (src.body.formdata ?? []).map(p => ({
          ...part(asText(p.key), p.type === 'file' ? 'file' : 'text', asText(p.value)),
          src: Array.isArray(p.src) ? p.src.map(basename) : basename(p.src) || null,
          enabled: !p.disabled, contentType: asText(p.contentType)
        }))
      } else if (src.body?.mode) warnings.add('Cuerpo ' + src.body.mode)
      const auth = src.auth ?? parentAuth
      if (auth?.type && !['basic', 'bearer', 'noauth'].includes(auth.type)) warnings.add('Autorización ' + auth.type)
      r.auth = importAuth(auth)
      const saved = storable(r)
      if (r.auth.secret !== saved.auth.secret) warnings.add('Contraseñas o tokens literales en Autorización')
      items.push(saved)
    }
  }
  visit(doc.item, [], doc.auth)
  return { collection: { id: uid(), name: asText(doc.info.name), items, vars: importPairs(doc.variable),
    events: readEvents(doc.event), folderEvents, imported: true }, warnings: [...warnings] }
}

export function exportCollection(c) {
  const item = []
  for (const source of c.items) {
    const r = storable(source)
    let folder = item
    for (const [i,name] of (r.folders ?? []).entries()) {
      let group = folder.find(f => f.item && f.name === name)
      const events = c.folderEvents?.[JSON.stringify(r.folders.slice(0,i+1))]
      if (!group) { group = { name, item: [], ...withEvents(events) }; folder.push(group) }
      folder = group.item
    }
    const req = { method: r.method, header: exportPairs(r.headers), url: exportUrl(r), auth: exportAuth(r.auth) }
    if (r.format === 'form-data') {
      req.body = { mode: 'formdata', formdata: r.parts.map(p => ({
        key: p.key, type: p.type, disabled: !p.enabled, contentType: p.contentType || undefined,
        ...(p.type === 'file' ? { src: p.src } : { value: p.value })
      })) }
    } else if (r.format !== 'Ninguno') {
      req.body = { mode: 'raw', raw: r.body, options: { raw: { language: r.format === 'JSON' ? 'json' : 'text' } } }
    }
    folder.push({ name: r.name, request: req, response: [], ...withEvents(r.events) })
  }
  return { info: { _postman_id: c.id, name: c.name, schema }, item, variable: exportPairs(c.vars ?? []), ...withEvents(c.events) }
}

export function importEnv(doc) {
  if (!doc?.name || !Array.isArray(doc.values)) throw new Error('Entorno inválido.')
  const vars = importPairs(doc.values)
  doc.values.forEach((v, index) => { if (v.type === 'secret') vars[index].type = 'secret' })
  return { id: uid(), name: asText(doc.name), vars }
}
export function exportEnv(env) {
  return { id: env.id, name: env.name, values: env.vars.map(row => ({ type: 'default', ...row })),
    _postman_variable_scope: 'environment', _postman_exported_at: new Date().toISOString(), _postman_exported_using: 'CuyMan/0.20.0' }
}
