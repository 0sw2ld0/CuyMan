import {loadEndpoint} from './load-runner.js'
import {agentTools} from './agent-tools.js'
import {oauthLogin} from './authorization.js'
import http from 'node:http'
import {debuggerSession} from './debug.js'
import {mockServer} from './mock.js'
import {openApi} from './openapi.js'
import {shareFlow} from './flow-share.js'
import {checkUpdates} from './updates.js'
import {randomBytes} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {spawn} from 'node:child_process'
import {createDemo, demoEvents} from './demo.js'
import {liveConnections} from './live.js'
import {echoSocket} from './live-ws.js'
import {previewStore} from './preview.js'
import {runScripts} from './scripts.js'
import {schedulerFor, readFlowCommand} from './scheduler.js'
import {flowState, requestStep} from './flow-request.js'
import {validateFlow} from './workflows.js'
import {extensionManager, packagePath} from './vscode.js'
import {cookieJar} from './cookies.js'
import {readBody, send} from './http.js'
import {defaultFile, networkStore, setNetwork} from './network.js'
import {html} from './public/html.js'
import {language, setLanguage, t} from './public/i18n.js'
export {send} from './http.js'
export {defaultFile as networkFile} from './network.js'

const MiB = 1024 * 1024
const assets = new Map(
  Object.entries({
    'testing.js': 'text/javascript',
    'testing.css': 'text/css',
    'load-plan.js': 'text/javascript',
    'generate-tests.js': 'text/javascript',
    'agents.js': 'text/javascript',
    'discovery.js': 'text/javascript',
    'context.js': 'text/javascript',
    'agents.css': 'text/css',
    'tools.js': 'text/javascript',
    'network.js': 'text/javascript',
    'auth.js': 'text/javascript',
    'auth-editor.js': 'text/javascript',
    'tree.js': 'text/javascript',
    'codegen.js': 'text/javascript',
    'dynamic.js': 'text/javascript',
    'response-view.js': 'text/javascript',
    'autocomplete.js': 'text/javascript',
    'flow-requests.js': 'text/javascript',
    'flow-doctor.js': 'text/javascript',
    'mock-capture.js': 'text/javascript',
    'redact-request.js': 'text/javascript',
    'workspace.js': 'text/javascript',
    'workspace-dialog.js': 'text/javascript',
    'flow-call.js': 'text/javascript',
    'variable-values.js': 'text/javascript',
    'graphql.js': 'text/javascript',
    'graphql-explorer.js': 'text/javascript',
    'live.js': 'text/javascript',
    'live-view.js': 'text/javascript',
    'socket.js': 'text/javascript',
    'session.js': 'text/javascript',
    'live-editor.js': 'text/javascript',
    'app-tree.js': 'text/javascript',
    'run-steps.js': 'text/javascript',
    'run-data.js': 'text/javascript',
    'run-report.js': 'text/javascript',
    'markdown-report.js': 'text/javascript',
    'masker.js': 'text/javascript',
    'collection-runner.js': 'text/javascript',
    'tools.css': 'text/css',
    'diff.js': 'text/javascript',
    'index.html': 'text/html',
    'app.js': 'text/javascript',
    'app-editor.js': 'text/javascript',
    'app-response.js': 'text/javascript',
    'app-library.js': 'text/javascript',
    'app-updates.js': 'text/javascript',
    'app-actions.js': 'text/javascript',
    'model.js': 'text/javascript',
    'icons.js': 'text/javascript',
    'html.js': 'text/javascript',
    'style.css': 'text/css',
    'icon.png': 'image/png',
    'transport.js': 'text/javascript',
    'runner.js': 'text/javascript',
    'flow-guides.js': 'text/javascript',
    'flows.js': 'text/javascript',
    'flows.css': 'text/css',
    'flow-vars.js': 'text/javascript',
    'flow-format.js': 'text/javascript',
    'i18n.js': 'text/javascript',
    'en-app.js': 'text/javascript',
    'en-flows.js': 'text/javascript',
    'en-tools.js': 'text/javascript',
    'en-server.js': 'text/javascript',
    'flow-json.js': 'text/javascript',
    'flow-labels.js': 'text/javascript',
    'flow-inspector.js': 'text/javascript',
    'flow-sharing.js': 'text/javascript',
    'flow-history.js': 'text/javascript',
    'flow-steps.js': 'text/javascript',
    'flow-canvas.js': 'text/javascript',
    'flow-view.js': 'text/javascript',
    'flow-edit.js': 'text/javascript',
    'curl-import.js': 'text/javascript',
    'retry-editor.js': 'text/javascript',
    'retry-bulk.js': 'text/javascript'
  })
)

// Página a la que vuelve el navegador después de iniciar sesión en un proveedor de OAuth 2.0.
const loginPage = (title, message) =>
  '<!doctype html>' +
  html`<html lang="${language()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${title} · CuyMan</title><link rel="icon" href="/icon.png"><link rel="stylesheet" href="/style.css"></head>
    <body><div class="empty"><span class="avatar"><img src="/icon.png" alt=""></span><h2>${title}</h2><p>${message}</p></div></body></html>`

export function createServer({
  embedKey,
  openUrl,
  agentHome,
  workflowOptions,
  networkFile,
  vault,
  syncVSCode = false,
  extensions = extensionManager()
} = {}) {
  const debug = debuggerSession(),
    mock = mockServer()
  const handleLoad = loadEndpoint()
  const network = networkStore(networkFile)
  setNetwork(network.read)
  // Cookies de la sesión de la app. Se pierden al cerrarla.
  const cookies = cookieJar()
  const login = oauthLogin({send, open: openUrl})
  const previews = previewStore()
  const connections = liveConnections()
  const echo = echoSocket()
  function handleNetwork({action, config, host}) {
    if (action === 'save') network.save(config)
    else if (action === 'allow') network.allow(host)
    else if (action !== 'status') throw Error(t('Acción desconocida.'))
    return network.view()
  }
  function handleCookies({action, cookie}) {
    if (action === 'remove') cookies.remove(cookie)
    else if (action === 'clear') cookies.clear()
    else if (action !== 'list') throw Error(t('Acción desconocida.'))
    return {cookies: cookies.all()}
  }
  let extensionUpdate
  const token = randomBytes(32).toString('hex')
  const demo = createDemo()
  let scheduler
  const server = http.createServer(async (req, res) => {
    const origin = 'http://127.0.0.1:' + req.socket.localPort
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
    )
    const reply = (status, value) => {
      res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8'})
      res.end(JSON.stringify(value))
    }
    try {
      const url = new URL(req.url, origin)
      // El proveedor puede volver a localhost. Solo vale si lleva el estado secreto de un inicio en curso.
      if (
        req.method === 'GET' &&
        url.pathname === '/oauth/callback' &&
        ['127.0.0.1', 'localhost'].some(name => req.headers.host === name + ':' + req.socket.localPort)
      ) {
        let status = 200,
          title = t('Sesión iniciada'),
          message = t('Ya puedes cerrar esta pestaña y volver a CuyMan.')
        try {
          await login.callback(url.searchParams)
        } catch (error) {
          status = 400
          title = t('No se pudo iniciar sesión')
          message = error.message
        }
        res.writeHead(status, {'Content-Type': 'text/html; charset=utf-8'})
        return res.end(loginPage(title, message))
      }
      if (req.headers.host !== origin.slice(7) || (req.headers.origin && req.headers.origin !== origin)) {
        return reply(403, {error: t('Origen inválido')})
      }
      // La interfaz manda su idioma en cada llamada; los mensajes del servidor salen en ese idioma.
      if (req.headers['x-cuyman-language']) setLanguage(req.headers['x-cuyman-language'])
      if (
        [
          '/load',
          '/agents',
          '/mock',
          '/debug',
          '/openapi',
          '/send',
          '/network',
          '/cookies',
          '/oauth',
          '/preview',
          '/socket',
          '/scripts',
          '/install-vscode',
          '/vscode-status',
          '/flows',
          '/flow-step',
          '/updates'
        ].includes(url.pathname) &&
        req.method === 'POST'
      ) {
        const binary = url.pathname === '/send' && req.headers['content-type'] === 'application/octet-stream'
        if (
          req.headers.origin !== origin ||
          req.headers['x-cuyman'] !== token ||
          (!binary && req.headers['content-type'] !== 'application/json')
        ) {
          return reply(403, {error: t('Sesión inválida. Recarga CuyMan.')})
        }
        if (url.pathname === '/load') {
          if (req.headers['sec-fetch-site'] !== 'same-origin')
            return reply(403, {error: t('Abre la prueba desde CuyMan.')})
          const command = JSON.parse(await readBody(req, 2 * MiB))
          return await handleLoad(command, res)
        }
        if (url.pathname === '/agents') {
          if (req.headers['sec-fetch-site'] !== 'same-origin')
            return reply(403, {error: t('Abre Agentes desde CuyMan.')})
          const cmd = JSON.parse(await readBody(req, 8192))
          return reply(200, await agentTools(cmd, agentHome))
        }
        if (url.pathname === '/network' || url.pathname === '/cookies') {
          if (req.headers['sec-fetch-site'] !== 'same-origin')
            return reply(403, {error: t('Abre CuyMan para usar esta herramienta.')})
          const cmd = JSON.parse(await readBody(req, MiB))
          return reply(200, url.pathname === '/network' ? handleNetwork(cmd) : handleCookies(cmd))
        }
        if (url.pathname === '/oauth') {
          if (req.headers['sec-fetch-site'] !== 'same-origin')
            return reply(403, {error: t('Abre CuyMan para usar esta herramienta.')})
          const cmd = JSON.parse(await readBody(req, MiB))
          const controller = new AbortController()
          res.on('close', () => controller.abort())
          return reply(200, await login.handle(cmd, {port: req.socket.localPort, signal: controller.signal}))
        }
        if (url.pathname === '/preview') {
          if (req.headers['sec-fetch-site'] !== 'same-origin')
            return reply(403, {error: t('Abre CuyMan para usar esta herramienta.')})
          return reply(200, previews.add(JSON.parse(await readBody(req, 12 * MiB))))
        }
        if (url.pathname === '/socket') {
          if (req.headers['sec-fetch-site'] !== 'same-origin')
            return reply(403, {error: t('Abre CuyMan para usar esta herramienta.')})
          const {cookies: useCookies, ...cmd} = JSON.parse(await readBody(req, 12 * MiB))
          if (cmd.action === 'open') return await connections.connect(cmd, res, {jar: useCookies ? cookies : undefined})
          const controller = new AbortController()
          res.on('close', () => controller.abort())
          return reply(200, await connections.handle(cmd, controller.signal))
        }
        if (url.pathname === '/openapi') {
          const {text} = JSON.parse(await readBody(req, 12 * MiB))
          if (typeof text !== 'string' || Buffer.byteLength(text) > 5 * MiB)
            throw Error(t('El documento supera 5 MiB.'))
          return reply(200, openApi(text))
        }
        if (url.pathname === '/debug' || url.pathname === '/mock') {
          if (req.headers['sec-fetch-site'] !== 'same-origin')
            return reply(403, {error: t('Abre CuyMan para usar esta herramienta.')})
          const cmd = JSON.parse(await readBody(req, 5 * MiB))
          return reply(200, url.pathname === '/debug' ? debug.handle(cmd) : await mock.handle(cmd))
        }
        if (url.pathname === '/updates') return reply(200, await checkUpdates())
        if (url.pathname === '/flows') {
          if (req.headers['sec-fetch-site'] !== 'same-origin')
            return reply(403, {error: t('Abre Flujos desde CuyMan.')})
          const command = await readFlowCommand(req)
          if (['exportFlow', 'importFlow'].includes(command.action)) return reply(200, shareFlow(command))
          return reply(200, await scheduler.handle(command))
        }
        // Prueba una solicitud de colección del flujo, con sus scripts, sin ejecutar los demás pasos.
        if (url.pathname === '/flow-step') {
          if (req.headers['sec-fetch-site'] !== 'same-origin')
            return reply(403, {error: t('Abre Flujos desde CuyMan.')})
          const {flow, id, vars, changes} = JSON.parse(await readBody(req, 2 * MiB))
          validateFlow({...flow, enabled: false}, {partial: true})
          const step = flow.nodes.find(n => n.id === id)
          if (!step?.request) throw Error(t('Elige un paso del flujo.'))
          const controller = new AbortController()
          res.on('close', () => controller.abort())
          const state = flowState(flow, {changes, jar: cookies})
          const report = await requestStep(step, vars, state, {timeout: flow.timeout, signal: controller.signal})
          return reply(200, {...report, changes: state.changes})
        }
        if (url.pathname === '/vscode-status') {
          if (!extensionUpdate) return reply(200, {state: 'inactive'})
          const result = await extensionUpdate
          extensionUpdate = undefined
          return reply(200, result)
        }
        if (url.pathname === '/install-vscode') {
          if (embedKey) return reply(403, {error: t('Ya estás en VS Code.')})
          return reply(200, await extensions.install())
        }
        const script = url.pathname === '/scripts'
        const buffer = await readBody(req, (binary ? 28 : script ? 16 : 2) * MiB)
        const length = binary ? Number(req.headers['x-cuyman-metadata']) : buffer.length
        if (binary && (!Number.isInteger(length) || length < 1 || length > 2 * MiB || length >= buffer.length)) {
          return reply(400, {error: t('Formulario incompleto.')})
        }
        const input = JSON.parse(buffer.toString('utf8', 0, length))
        if (binary) input.body = buffer.subarray(length)
        const controller = new AbortController()
        res.on('close', () => controller.abort())
        // Al comparar entornos se usan las cookies de la sesión, pero no se cambian.
        const jar = input.cookies === 'copy' ? cookies.clone() : input.cookies === true ? cookies : undefined
        delete input.cookies
        const watch = input.live === true
        delete input.live
        if (script)
          return reply(200, await runScripts(input, controller.signal, {jar, redirects: input.redirects === true}))
        if (input.vault && vault) return reply(200, await vault.authorizedSend(input, controller.signal, {jar}))
        // Con el Llavero no: antes de mostrar una respuesta hay que ocultar en ella la credencial.
        const live = watch ? connections.channel(res) : undefined
        const result = await send(input, controller.signal, undefined, {jar, live})
        return live?.started ? live.end({end: result}) : reply(200, result)
      }
      if (url.pathname.startsWith('/api/')) {
        if (url.pathname === '/api/eco' && /^multipart\/form-data;/i.test(req.headers['content-type'])) {
          const data = await new Response(await readBody(req, 28 * MiB), {
            headers: {'content-type': req.headers['content-type']}
          }).formData()
          const campos = [],
            archivos = []
          for (const [clave, v] of data) {
            if (typeof v === 'string') campos.push({clave, valor: v})
            else archivos.push({clave, nombre: v.name, bytes: v.size, tipo: v.type})
          }
          return reply(200, {metodo: req.method, campos, archivos, cabeceras: req.headers})
        }
        if (url.pathname === '/api/eventos' && req.method === 'GET') return demoEvents(res, url.searchParams)
        return demo(req, url, (await readBody(req, 2 * MiB)).toString(), reply)
      }
      if (!embedKey && url.pathname === '/CuyMan.vsix' && req.method === 'GET') {
        const vsix = await readFile(packagePath)
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment; filename="CuyMan.vsix"'
        })
        return res.end(vsix)
      }
      if (embedKey && url.pathname === '/' && url.searchParams.get('editor') === embedKey) {
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'self'; frame-ancestors vscode-webview: vscode-file:; object-src 'none'; base-uri 'none'; form-action 'none'"
        )
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
      }
      if (req.method === 'GET' && url.pathname.startsWith('/preview/')) {
        const ancestors = "'self'" + (embedKey ? ' vscode-webview: vscode-file:' : '')
        if (previews.serve(url.pathname.slice(9), res, ancestors)) return
      }
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
      if (req.method !== 'GET' || !assets.has(file)) return reply(404, {error: t('Ruta desconocida')})
      let content = await readFile(new URL('./public/' + file, import.meta.url), file.endsWith('.png') ? null : 'utf8')
      if (file === 'index.html') content = content.replace('__TOKEN__', token)
      res.writeHead(200, {'Content-Type': assets.get(file) + (file.endsWith('.png') ? '' : '; charset=utf-8')})
      res.end(content)
    } catch (error) {
      // Con `certificate`, la interfaz ofrece permitir ese servidor.
      const {message, certificate} = error
      if (!res.headersSent && !res.destroyed) reply(400, {error: message, certificate})
    }
  })
  server.on('listening', () => {
    scheduler = schedulerFor(server.address().port, workflowOptions)
    if (syncVSCode && !embedKey) {
      extensionUpdate = extensions.sync().catch(() => ({state: 'failed'}))
    }
  })
  server.on('upgrade', echo.upgrade)
  server.stopFlows = () => {
    connections.stop()
    echo.close()
    debug.stop()
    mock.close()
    scheduler?.close()
  }
  server.on('close', server.stopFlows)
  return server
}

export function startServer(port = Number(process.env.CUYMAN_PORT || 4177), open = false) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Puerto inválido.')
  const server = createServer({networkFile: defaultFile()})
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => {
      server.stopFlows()
      server.close()
      server.closeAllConnections()
    })
  server.on('error', e => {
    console.error(
      e.code === 'EADDRINUSE'
        ? 'Puerto ocupado. Si CuyMan ya está abierto, usa su ventana de Terminal. Puedes elegir otro puerto con CUYMAN_PORT.'
        : e.message
    )
    process.exitCode = 1
  })
  server.listen(port, '127.0.0.1', () => {
    const url = 'http://127.0.0.1:' + server.address().port
    console.log('CuyMan · ' + url + '\nPulsa Ctrl+C para cerrar.')
    if (open && process.platform === 'darwin') spawn('open', [url])
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer(undefined, process.argv.includes('--open'))
}
