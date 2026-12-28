// Red: proxy, autoridades de certificación, certificados de cliente y servidores sin verificar.
// Cada proceso indica de dónde sale su configuración con setNetwork: la app y los flujos la leen de
// ~/.cuyman/network.json, la CLI y MCP de sus opciones, y los scripts la reciben de su proceso.
import {execFile} from 'node:child_process'
import {randomUUID, X509Certificate} from 'node:crypto'
import {mkdirSync, readFileSync, renameSync, statSync, writeFileSync} from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import net, {BlockList, isIP, isIPv4} from 'node:net'
import {homedir} from 'node:os'
import {dirname, isAbsolute, join, resolve} from 'node:path'
import tls from 'node:tls'
import {promisify} from 'node:util'
import {t} from './public/i18n.js'

const empty = () => ({
  proxy: {mode: 'none', url: '', user: '', password: '', bypass: ''},
  ca: '',
  systemCa: false,
  insecure: [],
  clients: []
})
let provider = empty
export const setNetwork = read => {
  provider = read
}
export const currentNetwork = () => provider()
export const defaultFile = () => join(homedir(), '.cuyman', 'network.json')

const bare = name => name.toLowerCase().replace(/^\[|\]$/g, '')
const portOf = url => url.port || (url.protocol === 'https:' ? '443' : '80')
const loopback = name => name === 'localhost' || name.endsWith('.localhost') || name === '::1' || /^127\./.test(name)
export const hostKey = url => url.hostname.toLowerCase() + ':' + portOf(url)

// Acepta «api.local», «api.local:8443», «*.empresa.com» o una URL completa. Sin puerto vale para cualquiera.
export function readHost(text) {
  const [, authority = ''] = /^(?:https?:\/\/)?([^/?#]+)/i.exec(String(text).trim()) ?? []
  const [, port = ''] = /:(\d+)$/.exec(authority) ?? []
  let url
  try {
    url = new URL('https://' + authority)
  } catch {}
  if (
    !url?.hostname ||
    url.username ||
    url.password ||
    (url.hostname.includes('*') && !/^\*\.[^*]+$/.test(url.hostname))
  )
    throw Error(t('Servidor no válido: {host}. Usa un nombre como api.empresa.com o api.local:8443.', {host: text}))
  return url.hostname + (port && ':' + port)
}
function hostMatches(rule, url) {
  const [, name, port] = /^(.*?)(?::(\d+))?$/.exec(rule)
  if (port && port !== portOf(url)) return false
  const target = url.hostname.toLowerCase()
  return name === '*' || (name.startsWith('*.') ? target.endsWith(name.slice(1)) : target === name)
}

// Formato de NO_PROXY y de las excepciones de macOS: dominios, *.dominio, IP, subredes y host:puerto.
function bypasses(list, url) {
  const name = bare(url.hostname)
  return list
    .split(/[\s,;]+/)
    .filter(Boolean)
    .some(entry => {
      entry = entry.toLowerCase()
      if (entry === '*' || (entry === '<local>' && !name.includes('.'))) return true
      const subnet = /^([\d.]+)\/(\d+)$/.exec(entry)
      if (subnet) {
        if (!isIPv4(name)) return false
        const base = [...subnet[1].split('.').filter(Boolean), '0', '0', '0'].slice(0, 4).join('.')
        const block = new BlockList()
        try {
          block.addSubnet(base, Number(subnet[2]))
        } catch {
          return false
        }
        return block.check(name)
      }
      const [, rule, port] = /^\*?\.?(.*?)(?::(\d+))?$/.exec(isIP(entry) ? entry : entry.replace(/^\[|\]/g, '')) ?? []
      if (isIP(entry)) return name === entry
      return (!port || port === portOf(url)) && !!rule && (name === rule || name.endsWith('.' + rule))
    })
}

export function readProxy(text) {
  let url
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text.trim()) ? text.trim() : 'http://' + text.trim())
  } catch {}
  if (!url?.hostname || !['http:', 'https:'].includes(url.protocol) || url.pathname !== '/' || url.search || url.hash)
    throw Error(t('Escribe el proxy como http://proxy.empresa.com:8080.'))
  const {username, password} = url
  url.username = url.password = ''
  return {url: url.href.replace(/\/$/, ''), user: decodeURIComponent(username), password: decodeURIComponent(password)}
}

const run = promisify(execFile)
let macProxy
async function readMacProxy() {
  if (macProxy && Date.now() - macProxy.at < 10000) return macProxy.values
  const {stdout} = await run('/usr/sbin/scutil', ['--proxy'], {timeout: 5000})
  const values = Object.fromEntries([...stdout.matchAll(/^\s*(\w+) : ([^<\n]+)$/gm)].map(m => [m[1], m[2].trim()]))
  const exceptions = /ExceptionsList : <array> \{([^}]*)\}/.exec(stdout)?.[1] ?? ''
  values.bypass = [...exceptions.matchAll(/\d+ : (.+)/g)].map(m => m[1].trim()).join(',')
  if (values.ExcludeSimpleHostnames === '1') values.bypass += ',<local>'
  macProxy = {at: Date.now(), values}
  return values
}
async function systemProxy(url, {env = process.env, platform = process.platform, readMac = readMacProxy} = {}) {
  const variable = name => env[name] || env[name.toUpperCase()]
  const secure = url.protocol === 'https:'
  const fromEnv = variable(secure ? 'https_proxy' : 'http_proxy') || variable('all_proxy')
  if (fromEnv) return bypasses(variable('no_proxy') ?? '', url) ? undefined : readProxy(fromEnv)
  if (platform !== 'darwin') return
  const mac = await readMac()
  const kind = secure ? 'HTTPS' : 'HTTP'
  if (bypasses(mac.bypass, url)) return
  if (mac[kind + 'Enable'] === '1' && mac[kind + 'Proxy'])
    return readProxy(mac[kind + 'Proxy'] + ':' + (mac[kind + 'Port'] || (secure ? 443 : 80)))
  if (mac.ProxyAutoConfigEnable === '1' || mac.ProxyAutoDiscoveryEnable === '1')
    throw Error(t('macOS usa un proxy automático (PAC), que CuyMan no interpreta. Escribe el proxy en Red.'))
}
export async function proxyFor(url, {proxy}, options) {
  if (proxy.mode === 'none' || loopback(bare(url.hostname))) return
  if (proxy.mode === 'system') return systemProxy(url, options)
  return bypasses(proxy.bypass, url) ? undefined : proxy
}

const locate = path => (path.startsWith('~/') ? join(homedir(), path.slice(2)) : path)
function readFile(path) {
  try {
    const file = locate(path)
    if (!isAbsolute(file)) throw Error('relative')
    const info = statSync(file)
    if (!info.isFile() || info.size > 1024 * 1024) throw Error('size')
    return readFileSync(file)
  } catch {
    throw Error(t('No se puede leer {file}. Escribe la ruta completa del archivo.', {file: path}))
  }
}
const contexts = new Map()
function secureContext({ca, systemCa}, client) {
  const files = {ca: ca && readFile(ca).toString()}
  if (client) {
    files.passphrase = client.passphrase
    if (/\.(p12|pfx)$/i.test(client.cert)) files.pfx = readFile(client.cert).toString('base64')
    else {
      files.cert = readFile(client.cert).toString()
      files.key = readFile(client.key || client.cert).toString()
    }
  }
  const key = JSON.stringify([files, systemCa])
  let context = contexts.get(key)
  if (context) return context
  const roots = files.ca || systemCa ? (tls.getCACertificates?.('default') ?? tls.rootCertificates) : undefined
  const system = systemCa ? (tls.getCACertificates?.('system') ?? []) : []
  try {
    if (files.ca) new X509Certificate(files.ca)
  } catch {
    throw Error(t('{file} no contiene un certificado PEM.', {file: ca}))
  }
  try {
    context = tls.createSecureContext({
      ca: roots && [...roots, ...system, ...(files.ca ? [files.ca] : [])],
      cert: files.cert,
      key: files.key,
      pfx: files.pfx && Buffer.from(files.pfx, 'base64'),
      passphrase: files.passphrase || undefined
    })
  } catch {
    throw Error(
      t('No se pudo abrir el certificado de cliente de {host}. Revisa los archivos y la frase de paso.', {
        host: client?.host ?? ''
      })
    )
  }
  if (contexts.size > 20) contexts.clear()
  contexts.set(key, context)
  return context
}
function tlsOptions(url, config) {
  const name = bare(url.hostname)
  const client = config.clients.find(c => hostMatches(c.host, url))
  const insecure = config.insecure === true || config.insecure.some(rule => hostMatches(rule, url))
  return {
    servername: isIP(name) ? '' : name,
    ...(insecure ? {rejectUnauthorized: false} : {}),
    ...(config.ca || config.systemCa || client ? {secureContext: secureContext(config, client)} : {})
  }
}

const untrusted = new Set([
  'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'
])
function certificateMessage(code, host) {
  if (code === 'CERT_HAS_EXPIRED') return t('El certificado de {host} ha caducado.', {host})
  if (code === 'ERR_TLS_CERT_ALTNAME_INVALID') return t('El certificado de {host} pertenece a otro servidor.', {host})
  if (code === 'DEPTH_ZERO_SELF_SIGNED_CERT')
    return t('El certificado de {host} es autofirmado y no es de confianza.', {host})
  return t('El certificado de {host} no viene de una autoridad de confianza.', {host})
}
export function explain(error, url) {
  if (!untrusted.has(error.code)) return error
  const host = hostKey(url)
  return Object.assign(new Error(certificateMessage(error.code, host)), {code: error.code, certificate: host})
}

function viaProxy(proxy, options) {
  const url = new URL(proxy.url)
  const secure = url.protocol === 'https:'
  const credentials = proxy.user || proxy.password ? Buffer.from(proxy.user + ':' + proxy.password) : undefined
  return (secure ? https : http).request({
    host: bare(url.hostname),
    port: portOf(url),
    agent: false,
    ...options,
    headers: {
      ...options.headers,
      ...(credentials ? {'proxy-authorization': 'Basic ' + credentials.toString('base64')} : {})
    }
  })
}
const proxyError = (proxy, error) =>
  t('No se pudo conectar con el proxy {proxy}. {error}', {proxy: proxy.url, error: error.message ?? error})

function tunnel(proxy, target, signal) {
  const address = bare(target.hostname)
  const path = (isIP(address) === 6 ? '[' + address + ']' : address) + ':' + portOf(target)
  return new Promise((resolve, reject) => {
    const request = viaProxy(proxy, {method: 'CONNECT', path, headers: {host: path}, signal})
    request.once('connect', (response, socket) => {
      if (response.statusCode === 200) return resolve(socket)
      socket.destroy()
      reject(Error(proxyError(proxy, response.statusCode + ' ' + response.statusMessage)))
    })
    request.once('response', response => {
      response.destroy()
      reject(Error(proxyError(proxy, response.statusCode + ' ' + response.statusMessage)))
    })
    request.once('error', error => reject(signal?.aborted ? error : Error(proxyError(proxy, error))))
    request.end()
  })
}

// Abre la petición por la ruta que corresponde. Quien llama escribe el cuerpo y la termina.
export async function openRequest(target, {method, headers, signal}, config = currentNetwork()) {
  const secure = target.protocol === 'https:'
  const options = {method, headers, signal}
  const proxy = await proxyFor(target, config)
  signal?.throwIfAborted()
  if (!secure) {
    if (!proxy) return http.request(target, {...options, agent: false})
    const path = target.href.slice(0, target.href.length - target.hash.length)
    return viaProxy(proxy, {...options, path, headers: {...headers, host: target.host}})
  }
  const security = tlsOptions(target, config)
  if (!proxy) return https.request(target, {...options, ...security, agent: false})
  const socket = await tunnel(proxy, target, signal)
  return https.request(target, {
    ...options,
    createConnection: () => tls.connect({...security, socket, host: bare(target.hostname)})
  })
}

// Una sola conexión para varias peticiones seguidas, porque NTLM autentica la conexión. Con proxy usa un túnel
// también sin cifrar: así ningún intermediario reparte las peticiones entre conexiones distintas.
export function singleConnection() {
  const agent = new http.Agent({keepAlive: true, maxSockets: 1})
  let socket
  let used = false
  // Si el servidor la cierra, el agente pide otra. Una conexión nueva no serviría, así que falla.
  agent.createConnection = (options, done) => {
    if (used) return void done(Error(t('El servidor cerró la conexión antes de terminar la autorización.')))
    used = true
    return socket
  }
  return {
    async request(target, {headers, ...options}) {
      socket ??= await openStream(target, options.signal)
      // VS Code sustituye http.request por una versión que cierra la conexión tras cada petición.
      return new http.ClientRequest({
        ...options,
        agent,
        path: target.pathname + target.search,
        headers: {...headers, host: target.host}
      })
    },
    close() {
      agent.destroy()
      socket?.destroy()
    }
  }
}

// Lo que necesita un WebSocket para usar la misma ruta. Con proxy pide un túnel también sin cifrar.
export async function connectionOptions(target, signal, config = currentNetwork()) {
  const security = target.protocol === 'https:' ? tlsOptions(target, config) : undefined
  const proxy = await proxyFor(target, config)
  signal?.throwIfAborted()
  if (!proxy) return {...security}
  const socket = await tunnel(proxy, target, signal)
  return {
    createConnection: () => (security ? tls.connect({...security, socket, host: bare(target.hostname)}) : socket)
  }
}

// Conexión directa para protocolos que no son HTTP, cifrada si la dirección es https.
export async function openStream(target, signal, {alpn} = {}, config = currentNetwork()) {
  const name = bare(target.hostname)
  const secure = target.protocol === 'https:'
  const security = secure ? tlsOptions(target, config) : undefined
  const proxy = await proxyFor(target, config)
  signal?.throwIfAborted()
  const ready = (socket, event) =>
    new Promise((resolve, reject) => {
      const abort = () => {
        socket.destroy()
        reject(signal.reason)
      }
      const done = settle => value => {
        signal?.removeEventListener('abort', abort)
        socket.off('error', failed)
        settle(value)
      }
      const failed = done(reject)
      signal?.addEventListener('abort', abort, {once: true})
      socket.on('error', failed)
      socket.once(
        event,
        done(() => resolve(socket))
      )
    })
  const port = Number(portOf(target))
  let socket = proxy ? await tunnel(proxy, target, signal) : await ready(net.connect({host: name, port}), 'connect')
  if (secure) socket = await ready(tls.connect({...security, ALPNProtocols: alpn, socket, host: name}), 'secureConnect')
  socket.on('error', () => {}) // Quien la usa se entera por «close».
  socket.setNoDelay(true)
  return socket
}

const string = (value, max = 1024) => {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string' || value.length > max || /[\0\r\n]/.test(value))
    throw Error(t('Configuración de Red no válida.'))
  return value.trim()
}
// Los secretos que no llegan se conservan si el proxy o el certificado siguen siendo los mismos.
export function normalize(input, previous = empty()) {
  const {proxy = {}, ca, systemCa, insecure = [], clients = []} = input ?? {}
  if (!Array.isArray(insecure) || !Array.isArray(clients) || insecure.length > 200 || clients.length > 50)
    throw Error(t('Configuración de Red no válida.'))
  const mode = proxy.mode ?? 'none'
  if (!['none', 'system', 'manual'].includes(mode)) throw Error(t('Configuración de Red no válida.'))
  const typed = string(proxy.url)
  if (mode === 'manual' && !typed) throw Error(t('Escribe el proxy como http://proxy.empresa.com:8080.'))
  const address = typed ? readProxy(typed) : {url: '', user: '', password: ''}
  const user = string(proxy.user) || address.user
  const same = address.url === previous.proxy.url && user === previous.proxy.user
  const password = proxy.password ?? (address.password || (same ? previous.proxy.password : ''))
  const next = {
    proxy: {mode, url: address.url, user, password: string(password), bypass: string(proxy.bypass, 4096)},
    ca: string(ca),
    systemCa: systemCa === true,
    insecure: [...new Set(insecure.map(host => readHost(string(host))))],
    clients: clients.map(client => {
      const host = readHost(string(client.host)),
        cert = string(client.cert),
        key = string(client.key)
      if (!cert) throw Error(t('Indica el archivo del certificado de {host}.', {host}))
      const old = previous.clients.find(c => c.host === host && c.cert === cert)
      return {host, cert, key, passphrase: string(client.passphrase ?? old?.passphrase)}
    })
  }
  if (next.ca || next.systemCa) secureContext(next)
  for (const client of next.clients) secureContext({ca: ''}, client)
  return next
}

// Opciones de red de la terminal y del servidor MCP. No leen la configuración de la app.
export const networkFlags = {
  insecure: {type: 'boolean', short: 'k'},
  proxy: {type: 'string'},
  cacert: {type: 'string'},
  cert: {type: 'string'},
  key: {type: 'string'}
}
export function useFlags(values, env = process.env) {
  const {insecure, proxy, cacert, cert, key} = values
  if (key && !cert) throw Error('Usa --key junto con --cert.')
  const path = file => (file ? resolve(file) : '')
  const bypass = env.no_proxy ?? env.NO_PROXY ?? ''
  const config = normalize({
    proxy: proxy === 'system' ? {mode: 'system'} : proxy ? {mode: 'manual', url: proxy, bypass} : {},
    ca: path(cacert)
  })
  if (insecure) config.insecure = true
  if (cert) {
    const client = {host: '*', cert: path(cert), key: path(key), passphrase: env.CUYMAN_CERT_PASSPHRASE ?? ''}
    secureContext({ca: ''}, client)
    config.clients = [client]
  }
  setNetwork(() => config)
}

// Sin archivo, la configuración dura lo que dure el proceso. Así las pruebas no tocan la del usuario.
export function networkStore(file) {
  let config = empty(),
    stamp
  function read() {
    if (!file) return config
    let info
    try {
      info = statSync(file)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      stamp = undefined
      return (config = empty())
    }
    if (stamp === info.mtimeMs) return config
    try {
      const saved = JSON.parse(readFileSync(file, 'utf8'))
      config = {...empty(), ...saved, proxy: {...empty().proxy, ...saved.proxy}}
    } catch {
      // Enviar sin el proxy o los certificados previstos sería peor que detenerse.
      throw Error(t('No se puede leer la configuración de Red en {file}.', {file}))
    }
    stamp = info.mtimeMs
    return config
  }
  function write(next) {
    if (file) {
      mkdirSync(dirname(file), {recursive: true, mode: 0o700})
      const tmp = file + '.' + randomUUID()
      writeFileSync(tmp, JSON.stringify(next, null, 2), {mode: 0o600, flag: 'wx'})
      renameSync(tmp, file)
      stamp = undefined
    } else config = next
  }
  return {
    read,
    save(input) {
      let previous
      try {
        previous = read()
      } catch {}
      write(normalize(input, previous))
    },
    allow(host) {
      const config = read(),
        rule = readHost(host)
      if (!config.insecure.includes(rule)) write({...config, insecure: [...config.insecure, rule]})
    },
    // La interfaz sabe si hay contraseña o frase, pero no recibe su valor.
    view() {
      const {proxy, clients, ...rest} = read()
      const {password, ...address} = proxy
      return {
        ...rest,
        proxy: {...address, hasPassword: !!password},
        clients: clients.map(({passphrase, ...client}) => ({...client, hasPassphrase: !!passphrase})),
        canUseSystemCa: typeof tls.getCACertificates === 'function'
      }
    }
  }
}
