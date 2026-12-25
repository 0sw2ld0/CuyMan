// Cookies recibidas durante la sesión, según RFC 6265. Viven en memoria: son credenciales y no se escriben en disco.
import {isIP} from 'node:net'

const limits = {size: 4096, domain: 100, total: 1000}
// Sin la lista completa de sufijos públicos se rechazan los casos habituales, como .com, .com.pe o .github.io.
const secondLevel = /^(?:ac|co|com|edu|go|gob|gov|mil|ne|net|nom|or|org)\.[a-z]{2}$/
const shared = new Set(
  (
    'appspot.com azurewebsites.net cloudfront.net firebaseapp.com fly.dev github.io gitlab.io herokuapp.com ' +
    'netlify.app ngrok.app ngrok.io ngrok-free.app onrender.com pages.dev run.app vercel.app web.app workers.dev'
  ).split(' ')
)
const isShared = domain => !domain.includes('.') || secondLevel.test(domain) || shared.has(domain)
const host = url => url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
const loopback = name => name === 'localhost' || name.endsWith('.localhost') || name === '::1' || /^127\./.test(name)
const isSafe = url => url.protocol === 'https:' || loopback(host(url))
const within = (name, domain) => name === domain || (!isIP(name) && name.endsWith('.' + domain))

function defaultPath({pathname}) {
  const end = pathname.lastIndexOf('/')
  return end > 0 ? pathname.slice(0, end) : '/'
}
function pathMatches(path, base) {
  return path === base || (path.startsWith(base) && (base.endsWith('/') || path[base.length] === '/'))
}
function readDomain(value, name) {
  let domain
  try {
    domain = new URL('http://' + value.replace(/^\./, '')).hostname
  } catch {
    return
  }
  if (domain === name) return {domain, hostOnly: isIP(name) > 0 || isShared(domain)}
  if (isIP(name) || isShared(domain) || !within(name, domain)) return
  return {domain, hostOnly: false}
}

// Devuelve undefined si la cookie no es válida para ese destino.
export function parseCookie(text, url, now = Date.now()) {
  // eslint-disable-next-line no-control-regex -- Una cookie con caracteres de control no se puede reenviar.
  if (typeof text !== 'string' || /[\x00-\x08\x0a-\x1f\x7f]/.test(text)) return
  const [first, ...rest] = text.split(';')
  const cut = first.indexOf('=')
  const name = first.slice(0, cut).trim(),
    value = first.slice(cut + 1).trim()
  if (cut < 1 || !name || name.length + value.length > limits.size) return
  const attrs = new Map(
    rest.map(part => {
      const i = part.indexOf('=')
      return i < 0 ? [part.trim().toLowerCase(), ''] : [part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim()]
    })
  )
  const scope = attrs.get('domain') ? readDomain(attrs.get('domain'), host(url)) : {domain: host(url), hostOnly: true}
  if (!scope) return
  const secure = attrs.has('secure')
  if (secure && !isSafe(url)) return
  const path = attrs.get('path')?.startsWith('/') ? attrs.get('path') : defaultPath(url)
  if (/^__secure-/i.test(name) && !secure) return
  if (/^__host-/i.test(name) && (!secure || attrs.get('domain') || path !== '/')) return
  let expires
  if (/^-?\d+$/.test(attrs.get('max-age') ?? '')) expires = now + Number(attrs.get('max-age')) * 1000
  else if (attrs.get('expires')) {
    const date = Date.parse(attrs.get('expires').replace(/(\d)-([a-z]{3})-(\d)/i, '$1 $2 $3'))
    if (!Number.isNaN(date)) expires = date
  }
  return {name, value, ...scope, path, secure, httpOnly: attrs.has('httponly'), expires, created: now}
}

export function cookieJar(initial = []) {
  let list = initial.map(c => ({...c}))
  const same = (a, b) => a.name === b.name && a.domain === b.domain && a.path === b.path
  const alive = () => (list = list.filter(c => c.expires === undefined || c.expires > Date.now()))

  const jar = {
    set(text, address) {
      const cookie = parseCookie(text, new URL(address))
      if (!cookie) return false
      const old = list.find(c => same(c, cookie))
      if (old) cookie.created = old.created
      list = list.filter(c => c !== old)
      if (cookie.expires === undefined || cookie.expires > Date.now()) list.push(cookie)
      const siblings = list.filter(c => c.domain === cookie.domain)
      if (siblings.length > limits.domain) list.splice(list.indexOf(siblings[0]), 1)
      if (list.length > limits.total) list.shift()
      return true
    },
    // Cookies para un destino, con las rutas más concretas primero.
    match(address) {
      const url = new URL(address),
        name = host(url)
      return alive()
        .filter(
          c =>
            (c.hostOnly ? c.domain === name : within(name, c.domain)) &&
            pathMatches(url.pathname, c.path) &&
            (!c.secure || isSafe(url))
        )
        .sort((a, b) => b.path.length - a.path.length || a.created - b.created)
    },
    all: () => alive().map(c => ({...c})),
    remove({domain, name, path}) {
      const before = list.length
      list = list.filter(
        c =>
          !(c.domain === domain && (name === undefined || c.name === name) && (path === undefined || c.path === path))
      )
      return before - list.length
    },
    clear() {
      list = []
    },
    clone: () => cookieJar(alive())
  }
  return jar
}

// Las cookies escritas a mano en la solicitud tienen prioridad sobre las guardadas con el mismo nombre.
export function cookieHeader(own = [], saved) {
  const names = new Set(own.flatMap(v => v.split(';').map(part => part.split('=')[0].trim())))
  const rest = saved.filter(c => !names.has(c.name)).map(c => c.name + '=' + c.value)
  return [...own, ...rest].join('; ') || undefined
}
