import http from 'node:http'
import https from 'node:https'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'
import { createDemo } from './demo.js'
import { runScripts } from './scripts.js'
import { installExtension, packagePath } from './vscode.js'
import { methods } from './public/model.js'

const MiB = 1024 * 1024
const assets = new Map(Object.entries({
  'index.html': 'text/html', 'app.js': 'text/javascript', 'model.js': 'text/javascript',
  'icons.js': 'text/javascript', 'style.css': 'text/css', 'icon.png': 'image/png',
  'transport.js': 'text/javascript'
}))

async function readBody(stream, limit) {
  if (Number(stream.headers['content-length']) > limit) throw new Error('Se excedió el límite de ' + limit / MiB + ' MiB.')
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > limit) throw new Error('Se excedió el límite de ' + limit / MiB + ' MiB.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

// Una sola petición. No reenviar credenciales ni cuerpos a una redirección.
export async function send({ method, url, headers, body, timeout }, signal) {
  const target = new URL(url)
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) {
    throw new Error('Usa HTTP o HTTPS y coloca las credenciales en Autorización.')
  }
  if (!methods.includes(method) || !Array.isArray(headers) || !(typeof body === 'string' || Buffer.isBuffer(body))) {
    throw new Error('Solicitud inválida.')
  }
  const fields = Object.create(null)
  for (const [key, value] of headers) {
    if (typeof key !== 'string' || typeof value !== 'string') throw new Error('Cabecera inválida.')
    http.validateHeaderName(key)
    http.validateHeaderValue(key, value)
    const name = key.toLowerCase()
    if (['host', 'connection', 'content-length', 'transfer-encoding', 'upgrade', 'expect', 'trailer'].includes(name)) {
      throw new Error('CuyMan gestiona automáticamente la cabecera ' + key)
    }
    ;(fields[name] ??= []).push(value)
  }
  if (body && ['GET', 'HEAD'].includes(method)) throw new Error('Este método no admite cuerpo.')
  if (body) fields['content-length'] = Buffer.byteLength(body)
  const duration = Number.isInteger(timeout) && timeout >= 1 && timeout <= 120 ? timeout : 30
  const deadline = AbortSignal.timeout(duration * 1000)
  const start = performance.now()
  const client = target.protocol === 'https:' ? https : http
  try {
    const response = await new Promise((resolve, reject) => {
      const upstream = client.request(target, {
        method, headers: fields, signal: AbortSignal.any([signal, deadline]), agent: false
      }, resolve)
      upstream.on('error', reject)
      upstream.end(body || undefined)
    })
    const bytes = await readBody(response, 8 * MiB)
    const pairs = []
    for (let i = 0; i < response.rawHeaders.length; i += 2) pairs.push(response.rawHeaders.slice(i, i + 2))
    return {
      status: response.statusCode, reason: response.statusMessage, headers: pairs,
      ms: Math.max(1, Math.round(performance.now() - start)), size: bytes.length,
      data: bytes.toString('base64')
    }
  } catch (error) {
    if (deadline.aborted) throw new Error('Tiempo de espera agotado (' + duration + ' s).')
    throw error
  }
}

export function createServer({ embedKey } = {}) {
  const token = randomBytes(32).toString('hex')
  const demo = createDemo()
  return http.createServer(async (req, res) => {
    const origin = 'http://127.0.0.1:' + req.socket.localPort
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
    const reply = (status, value) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(value))
    }
    try {
      if (req.headers.host !== origin.slice(7) || (req.headers.origin && req.headers.origin !== origin)) {
        return reply(403, { error: 'Origen inválido' })
      }
      const url = new URL(req.url, origin)
      if (['/send','/scripts','/install-vscode'].includes(url.pathname) && req.method === 'POST') {
        const binary = url.pathname === '/send' && req.headers['content-type'] === 'application/octet-stream'
        if (req.headers.origin !== origin || req.headers['x-cuyman'] !== token || (!binary && req.headers['content-type'] !== 'application/json')) {
          return reply(403, { error: 'Sesión inválida. Recarga CuyMan.' })
        }
        if (url.pathname === '/install-vscode') {
          if (embedKey) return reply(403, { error: 'Ya estás en VS Code.' })
          return reply(200, await installExtension())
        }
        const script = url.pathname === '/scripts'
        const buffer = await readBody(req, (binary ? 28 : script ? 16 : 2) * MiB)
        const length = binary ? Number(req.headers['x-cuyman-metadata']) : buffer.length
        if (binary && (!Number.isInteger(length) || length < 1 || length > 2 * MiB || length >= buffer.length)) {
          return reply(400, { error: 'Formulario incompleto.' })
        }
        const input = JSON.parse(buffer.toString('utf8',0,length))
        if (binary) input.body = buffer.subarray(length)
        const controller = new AbortController()
        res.on('close', () => controller.abort())
        if (script) return reply(200, await runScripts(input, controller.signal))
        return reply(200, await send(input, controller.signal))
      }
      if (url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/eco' && /^multipart\/form-data;/i.test(req.headers['content-type'])) {
          const data = await new Response(await readBody(req, 28 * MiB), { headers: { 'content-type': req.headers['content-type'] } }).formData()
          const campos = [], archivos = []
          for (const [clave, v] of data) {
            if (typeof v === 'string') campos.push({ clave, valor:v })
            else archivos.push({ clave, nombre:v.name, bytes:v.size, tipo:v.type })
          }
          return reply(200, { metodo:req.method, campos, archivos, cabeceras:req.headers })
        }
        return demo(req, url, (await readBody(req, 2 * MiB)).toString(), reply)
      }
      if (!embedKey && url.pathname === '/CuyMan.vsix' && req.method === 'GET') {
        const vsix = await readFile(packagePath)
        res.writeHead(200, { 'Content-Type':'application/octet-stream', 'Content-Disposition':'attachment; filename="CuyMan.vsix"' })
        return res.end(vsix)
      }
      if (embedKey && url.pathname === '/' && url.searchParams.get('editor') === embedKey) {
        res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors vscode-webview: vscode-file:; object-src 'none'; base-uri 'none'; form-action 'none'")
        res.setHeader('Cross-Origin-Resource-Policy','cross-origin')
      }
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
      if (req.method !== 'GET' || !assets.has(file)) return reply(404, { error: 'Ruta desconocida' })
      let content = await readFile(new URL('./public/' + file, import.meta.url), file.endsWith('.png') ? null : 'utf8')
      if (file === 'index.html') content = content.replace('__TOKEN__', token)
      res.writeHead(200, { 'Content-Type': assets.get(file) + (file.endsWith('.png') ? '' : '; charset=utf-8') })
      res.end(content)
    } catch (error) {
      if (!res.destroyed) reply(400, { error: error.message })
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.CUYMAN_PORT || 4177)
  const server = createServer()
  server.on('error', e => {
    console.error(e.code === 'EADDRINUSE' ? 'Puerto ocupado. Si CuyMan ya está abierto, usa su ventana de Terminal. Puedes elegir otro puerto con CUYMAN_PORT.' : e.message)
    process.exitCode = 1
  })
  server.listen(port, '127.0.0.1', () => {
    const url = 'http://127.0.0.1:' + server.address().port
    console.log('CuyMan · ' + url + '\nPulsa Ctrl+C para cerrar.')
    if (process.argv.includes('--open') && process.platform === 'darwin') spawn('open', [url])
  })
}
