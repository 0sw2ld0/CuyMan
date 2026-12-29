import http from 'node:http'
import {setTimeout as wait} from 'node:timers/promises'
import {methods} from './public/model.js'
import {t} from './public/i18n.js'

function validRoutes(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 100) throw Error(t('Configura entre 1 y 100 rutas.'))
  const keys = new Set()
  return rows
    .map(r => {
      if (
        !methods.includes(r.method) ||
        typeof r.path !== 'string' ||
        !/^\/[^?#\s\\]*$/.test(r.path) ||
        r.path.startsWith('//')
      )
        throw Error(t('Usa una ruta que empiece por / y sin parámetros de consulta.'))
      if (
        !Number.isInteger(r.status) ||
        r.status < 200 ||
        r.status > 599 ||
        !Number.isInteger(r.delay) ||
        r.delay < 0 ||
        r.delay > 60000
      )
        throw Error(t('Usa un estado 200–599 y una demora de 0 a 60000 ms.'))
      if (typeof r.body !== 'string' || Buffer.byteLength(r.body) > 1024 * 1024)
        throw Error(t('Límite de respuesta por ruta de 1 MiB.'))
      const {initialFailures = 0, failureStatus = 503} = r
      if (
        !Number.isInteger(initialFailures) ||
        initialFailures < 0 ||
        initialFailures > 1000 ||
        !Number.isInteger(failureStatus) ||
        failureStatus < 400 ||
        failureStatus > 599
      ) {
        throw Error(t('Indica de 0 a 1000 fallos iniciales y un código de error entre 400 y 599.'))
      }
      if (r.type !== undefined && (typeof r.type !== 'string' || !/^[\w.+-]{1,60}\/[\w.+-]{1,60}$/.test(r.type)))
        throw Error(t('Tipo de contenido inválido.'))
      const path = new URL(r.path, 'http://localhost').pathname
      const key = r.method + ' ' + path
      if (keys.has(key)) throw Error(t('Ruta duplicada') + ' · ' + key)
      keys.add(key)
      if (r.json) {
        try {
          JSON.parse(r.body)
        } catch {
          throw Error(t('JSON inválido en {route}', {route: key}))
        }
      }
      return {...r, path, initialFailures, failureStatus, called: 0, parts: path.split('/')}
    })
    .sort((a, b) => a.parts.filter(p => p.startsWith(':')).length - b.parts.filter(p => p.startsWith(':')).length)
}

// Servidor aparte, sin acceso a las operaciones de CuyMan ni a sus cookies.
export function mockServer() {
  let server,
    origin = '',
    routes = [],
    hits = [],
    busy = false
  function close() {
    const old = server
    origin = ''
    server = null
    routes = []
    hits = []
    old?.close()
    old?.closeAllConnections()
  }
  async function respond(req, res) {
    req.resume()
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    if (req.headers.host !== origin.slice(7)) {
      res.writeHead(403).end()
      return
    }
    const path = req.url.split('?')[0],
      parts = path.split('/')
    const route = routes.find(
      r =>
        req.method === r.method &&
        r.parts.length === parts.length &&
        r.parts.every((p, i) => p === parts[i] || (p.startsWith(':') && parts[i]))
    )
    const transient = route && ++route.called <= route.initialFailures
    const status = transient ? route.failureStatus : (route?.status ?? 404)
    const body = transient
      ? route.json
        ? JSON.stringify({error: t('Fallo simulado'), intento: route.called})
        : t('Fallo simulado')
      : (route?.body ?? JSON.stringify({error: t('Ruta simulada no definida')}))
    hits.unshift({method: req.method, path: route?.path ?? t('Sin ruta'), status, time: Date.now()})
    hits.length = Math.min(hits.length, 20)
    if (route?.delay) {
      const controller = new AbortController()
      res.once('close', () => controller.abort())
      try {
        await wait(route.delay, undefined, {signal: controller.signal})
      } catch {
        return
      }
    }
    res.writeHead(status, {
      'Content-Type': (route && !route.json ? (route.type ?? 'text/plain') : 'application/json') + '; charset=utf-8'
    })
    res.end(body)
  }
  async function handle({action, rows, port = 0}) {
    if (busy) throw Error(t('El servidor está iniciando.'))
    if (action === 'start') {
      const next = validRoutes(rows)
      if (!Number.isInteger(port) || port < 0 || port > 65535 || (port && port < 1024))
        throw Error(t('Elige un puerto de 1024 a 65535 o 0 para uno libre.'))
      if (!server) {
        busy = true
        const local = http.createServer((req, res) => respond(req, res).catch(() => res.destroy()))
        try {
          await new Promise((ok, fail) => {
            local.once('error', fail)
            local.listen(port, '127.0.0.1', ok)
          })
          server = local
          origin = 'http://127.0.0.1:' + local.address().port
        } catch {
          close()
          throw Error(t('No se pudo abrir el puerto. Prueba con otro.'))
        } finally {
          busy = false
        }
      }
      routes = next
      hits = []
    } else if (action === 'stop') close()
    else if (action !== 'status') throw Error(t('Acción de simulación inválida.'))
    return {origin, hits, rows: routes.map(({parts, called, ...row}) => row)}
  }
  return {handle, close}
}
