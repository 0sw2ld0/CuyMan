import {AsyncLocalStorage} from 'node:async_hooks'
import {randomUUID} from 'node:crypto'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {constants as fs} from 'node:fs'
import {mkdir, open, rename, writeFile} from 'node:fs/promises'
import {methods} from './public/model.js'
import {t} from './public/i18n.js'

const session = new AsyncLocalStorage()
const dir = home => join(home, '.cuyman', 'agents')
const clientId = /^[\w.-]{1,48}$/
async function file(home, name, flags) {
  const root = dir(home)
  return open(join(root, name), flags | fs.O_NOFOLLOW | fs.O_NONBLOCK, 0o600)
}
async function read(home, name, tail = false) {
  let handle
  try {
    handle = await file(home, name, fs.O_RDONLY)
    const stat = await handle.stat()
    if (!stat.isFile() || (!tail && stat.size > 512 * 1024)) throw Error(t('Archivo de permisos inválido.'))
    if (!tail) return await handle.readFile('utf8')
    const buffer = Buffer.alloc(Math.min(64000, stat.size))
    await handle.read(buffer, 0, buffer.length, stat.size - buffer.length)
    return buffer.toString()
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  } finally {
    await handle?.close()
  }
}
function canonical(raw) {
  const url = new URL(raw)
  if (
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    url.href.includes('?') ||
    url.href.includes('#') ||
    (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)))
  ) {
    throw Error(t('Usa HTTPS o HTTP local con una ruta exacta sin credenciales, parámetros ni fragmento.'))
  }
  return url.href
}
function scope({method, url, environment = '', agent = 'default', token = ''}) {
  if (
    !methods.includes(method) ||
    !clientId.test(agent) ||
    typeof agent !== 'string' ||
    typeof environment !== 'string' ||
    environment.length > 160 ||
    (environment && !/^[^/\\\0\n]+\.postman_environment\.json$/.test(environment)) ||
    typeof token !== 'string' ||
    (token && !/^[A-Z][A-Z0-9_]{0,47}$/.test(token)) ||
    typeof url !== 'string' ||
    url.length > 1024
  )
    throw Error(t('Revisa el agente, entorno, método y alias del token.'))
  return {method, url: canonical(url), environment, agent, token}
}
async function policy(home) {
  const raw = await read(home, 'policy.json')
  if (raw === undefined) return null
  const rules = JSON.parse(raw)
  if (!Array.isArray(rules) || rules.some(r => !Number.isSafeInteger(r.expires) || !r.id || scope(r).url !== r.url))
    throw Error(t('Política MCP ilegible. Acceso bloqueado.'))
  return rules
}
async function log(home, entry) {
  await mkdir(dir(home), {recursive: true, mode: 0o700})
  const handle = await file(home, 'audit.jsonl', fs.O_WRONLY | fs.O_CREAT | fs.O_APPEND)
  try {
    await handle.writeFile(JSON.stringify({at: Date.now(), ...entry}) + '\n')
  } finally {
    await handle.close()
  }
}

let writing = Promise.resolve()
export function manageAccess(cmd, home = homedir()) {
  const task = writing.then(async () => {
    const current = await policy(home)
    let rules = (current ?? []).filter(r => r.expires > Date.now())
    if (cmd.action === 'status') {
      const text = await read(home, 'audit.jsonl', true)
      const audit = (text ?? '')
        .trim()
        .split('\n')
        .slice(-60)
        .flatMap(line => {
          try {
            return [JSON.parse(line)]
          } catch {
            return []
          }
        })
        .reverse()
      return {enabled: current !== null, rules, audit}
    }
    let id = ''
    if (cmd.action === 'grant') {
      const rule = scope(cmd)
      if (!Number.isInteger(cmd.minutes) || cmd.minutes < 1 || cmd.minutes > 1440)
        throw Error(t('Usa entre 1 y 1440 minutos.'))
      if (rules.some(r => ['method', 'url', 'agent', 'environment'].every(k => r[k] === rule[k])))
        throw Error(t('Revoca el permiso anterior para cambiarlo.'))
      if (rules.length >= 200) throw Error(t('Límite de 200 permisos activos.'))
      id = randomUUID()
      rules.push({...rule, id, expires: Date.now() + cmd.minutes * 60000})
    } else if (cmd.action === 'revoke' && rules.some(r => r.id === cmd.id)) {
      id = cmd.id
      rules = rules.filter(r => r.id !== id)
    } else if (cmd.action === 'lock') rules = []
    else throw Error(t('Acción de permisos inválida.'))
    await mkdir(dir(home), {recursive: true, mode: 0o700})
    const tmp = join(dir(home), randomUUID())
    await writeFile(tmp, JSON.stringify(rules), {mode: 0o600, flag: 'wx'})
    await rename(tmp, join(dir(home), 'policy.json'))
    await log(home, {action: cmd.action, id})
    return {ok: true}
  })
  writing = task.catch(() => {})
  return task
}

// Solo el proceso MCP elige su identidad. No se acepta como argumento de una herramienta.
export async function agentSession(
  {agent = 'default', environment = '', tool, executable = false, required = false, home = homedir()},
  run
) {
  if (!clientId.test(agent)) throw Error(t('Nombre de agente inválido.'))
  const guarded = required || (await policy(home)) !== null
  if (guarded && executable) {
    await log(home, {agent, tool, action: 'blocked-code'})
    throw Error(t('MCP protegido bloquea scripts y Bash. Usa scripts=false o un flujo HTTP.'))
  }
  return session.run({home, agent, environment, tool, guarded}, run)
}

// Punto común justo antes de cada envío real, también en ramas, renovaciones y reintentos.
export async function agentSend(payload, send) {
  const ctx = session.getStore()
  // El segundo argumento indica que no hay política: solo entonces se añaden cookies guardadas.
  if (!ctx) return send(payload, true)
  const {home, agent, environment, tool} = ctx
  const rules = await policy(home)
  if (!ctx.guarded && !rules) return send(payload, true)
  const {method} = payload
  let url
  try {
    url = canonical(payload.url)
  } catch {}
  const rule = rules?.find(
    r =>
      r.method === method &&
      r.url === url &&
      r.agent === agent &&
      r.environment === environment &&
      r.expires > Date.now()
  )
  const entry = {agent, tool, method, id: rule?.id, origin: url ? new URL(url).origin : undefined}
  const deny = async () => {
    await log(home, {...entry, action: 'denied'})
    throw Error(t('MCP bloqueado. Revisa el permiso, el entorno, la URL exacta y la vigencia.'))
  }
  if (!rule || payload.headers.some(([k]) => !['accept', 'content-type', 'accept-language'].includes(k.toLowerCase())))
    return deny()
  const token = rule.token && process.env['CUYMAN_AGENT_TOKEN_' + rule.token]
  if (rule.token && (!token || !/^[\x21-\x7e]+$/.test(token))) return deny()
  const headers = token ? [...payload.headers, ['Authorization', 'Bearer ' + token]] : payload.headers
  await log(home, {...entry, action: 'allowed'})
  if (Date.now() >= rule.expires) return deny()
  let response
  try {
    response = await send({...payload, headers})
  } catch {
    await log(home, {...entry, action: 'failed'})
    throw Error(t('Falló el envío MCP protegido.'))
  }
  await log(home, {...entry, action: 'response', status: response.status, ms: response.ms})
  // Un servicio de eco puede reflejar una credencial incluso transformada.
  if (token) return {...response, headers: [], reason: '', data: '', size: 0}
  return response
}
