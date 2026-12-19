import {request, pair, uid, methods} from './model.js'
import {t} from './i18n.js'

const suffix = /\.(?:java|kt|[cm]?[jt]sx?|py)$/i
export const sourceFile = name =>
  suffix.test(name) && !/(?:^|\/)(?:node_modules|vendor|dist|build|target|venv|__pycache__|\.[^/]+)\//.test(name)
function stripComments(text, python) {
  // Mantener literales y líneas para que la vista previa se pueda cotejar con el archivo.
  const quoted = python
    ? /"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[^\n]*/g
    : /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g
  return text.replace(quoted, m =>
    m.startsWith(python ? '#' : '/') || (python && /^("""|''')/.test(m)) ? m.replace(/[^\n]/g, ' ') : m
  )
}
function literal(args) {
  return args.match(/(?:^|(?:path|value|prefix)\s*=\s*)\s*["'`]([^"'`\n]*)["'`]/)?.[1]
}
function combine(...parts) {
  return (
    '/' +
    parts
      .filter(Boolean)
      .map(p => p.replace(/^\/+|\/+$/g, ''))
      .filter(Boolean)
      .join('/')
      .replace(/\{(\w+)(?::[^}]+)?\}/g, ':$1')
  )
}
export function discover(files) {
  const routes = [],
    seen = new Set(),
    warnings = []
  let size = 0
  if (files.length > 1000) throw Error(t('Elige hasta 1000 archivos de código.'))
  for (const {name, text} of files) {
    if (!sourceFile(name)) continue
    size += text.length
    if (size > 10_000_000 || text.length > 512000) throw Error(t('Máximo 512 KB por archivo y 10 MB en total.'))
    const python = name.endsWith('.py'),
      src = stripComments(text, python)
    const starts = [0]
    for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1)
    const location = index => {
      let lo = 0,
        hi = starts.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (starts[mid] <= index) lo = mid + 1
        else hi = mid
      }
      return name + ':' + lo
    }
    function add(index, framework, method, ...parts) {
      if (warnings.length >= 1000) throw Error(t('Demasiadas rutas para revisar. Selecciona una carpeta más pequeña.'))
      method = method.toUpperCase()
      const path = combine(...parts)
      if (
        !methods.includes(method) ||
        parts.includes(undefined) ||
        /[\s?#$*\\]|\/\//.test(path) ||
        path.split('/').includes('..')
      ) {
        warnings.push(t('Revisa la ruta dinámica en {location}', {location: location(index)}))
        return
      }
      const key = method + ' ' + path
      if (seen.has(key)) {
        warnings.push(t('Ruta repetida {route} en {location}', {route: key, location: location(index)}))
        return
      }
      if (routes.length >= 1000) throw Error(t('Demasiadas rutas. Selecciona una carpeta más pequeña.'))
      seen.add(key)
      routes.push({method, path, framework, source: location(index)})
    }
    if (/\.(java|kt)$/i.test(name)) {
      let prefix = ''
      for (const m of src.matchAll(/@(Request|Get|Post|Put|Patch|Delete)Mapping\b(?:\s*\(([^)]*)\))?/g)) {
        const args = m[2]?.trim() ?? ''
        const path = literal(args) ?? (args && !/^(?:method|produces|consumes)\s*=/.test(args) ? undefined : '')
        const method = m[1] === 'Request' ? args.match(/RequestMethod\.(\w+)/)?.[1] : m[1]
        if (!method) prefix = path
        else add(m.index, 'Spring Boot', method, prefix, path)
      }
    } else if (python) {
      const prefix = new Map()
      for (const m of src.matchAll(/\b(\w+)\s*=\s*(?:\w+\.)?APIRouter\s*\(([^)]*)\)/g)) {
        prefix.set(m[1], /\bprefix\s*=/.test(m[2]) ? literal(m[2]) : '')
      }
      for (const m of src.matchAll(/^[ \t]*@(\w+)\.(get|post|put|patch|delete|options|head)\s*\(([^)]*)\)/gm)) {
        add(m.index, 'FastAPI', m[2], prefix.has(m[1]) ? prefix.get(m[1]) : '', literal(m[3]))
      }
    } else {
      let prefix = ''
      for (const m of src.matchAll(/@(Controller|Get|Post|Put|Patch|Delete|Head|Options)\s*\(([^)]*)\)/g)) {
        const path = m[2].trim() ? literal(m[2]) : ''
        if (m[1] === 'Controller') prefix = path
        else add(m.index, 'NestJS', m[1], prefix, path)
      }
      const mounts = new Map()
      for (const m of src.matchAll(/\b\w+\.use\(\s*["']([^"']*)["']\s*,\s*(\w+)\s*\)/g)) mounts.set(m[2], m[1])
      const routers = new Set(['router', 'app', 'server', ...mounts.keys()])
      for (const m of src.matchAll(/\b(\w+)\s*=\s*(?:express\.)?(?:Router|express)\s*\(/g)) routers.add(m[1])
      for (const m of src.matchAll(
        /\b(\w+)\s*\.\s*(get|post|put|patch|delete|options|head)\s*\(\s*(["'`])([^"'`\n]*)\3\s*,/g
      )) {
        if (routers.has(m[1])) add(m.index, 'Express', m[2], mounts.get(m[1]) ?? '', m[4])
      }
    }
  }
  return {routes, warnings}
}

export function generateCollection(routes, baseUrl, name = t('Servicios detectados')) {
  const base = new URL(baseUrl)
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash)
    throw Error(t('Usa una URL base HTTP o HTTPS sin credenciales ni parámetros.'))
  if (!routes.length) throw Error(t('Selecciona al menos una ruta.'))
  const vars = [pair('servicioUrl', base.href.replace(/\/$/, ''))]
  const items = routes.map(({method, path, source, framework}) => {
    const r = request(method + ' ' + path, method, '{{servicioUrl}}' + path)
    r.description = framework + ' · ' + source
    r.folders = [framework]
    const keys = new Set([...path.matchAll(/\/:(\w+)(?=\/|$)/g)].map(m => m[1]))
    r.pathVars = [...keys].map(k => pair(k, '{{ruta_' + k + '}}'))
    for (const v of keys) if (!vars.some(p => p.key === 'ruta_' + v)) vars.push(pair('ruta_' + v, '1'))
    return r
  })
  return {id: uid(), name, vars, items, imported: true}
}
