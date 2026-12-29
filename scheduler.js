import http from 'node:http'
import {chmodSync, existsSync, mkdirSync, unlinkSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {readBody} from './http.js'
import {defaultFile, networkStore, setNetwork} from './network.js'
import {workflows, restoreCanvas} from './workflows.js'
import {language, setLanguage, t} from './public/i18n.js'

export const label = 'com.cuycoders.cuyman.cron'
export const plist = join(homedir(), 'Library', 'LaunchAgents', label + '.plist')
export const dataDir = join(homedir(), '.cuyman')
export const ports = [4177, 4178]
const socketPath = dir => join(dir, 'cron.sock')

export async function readFlowCommand(req) {
  // Los JSON corregidos pueden ocupar hasta el tamaño de un lote de fallidos.
  const bytes = await readBody(req, 25 * 1024 * 1024)
  const command = JSON.parse(bytes)
  if (bytes.length > 2 * 1024 * 1024 && !['retry', 'previewFrom', 'runFrom'].includes(command.action))
    throw new Error(t('Se excedió el límite de {size} MiB.', {size: 2}))
  return command
}

// El agente de launchd se actualiza por separado. Versiones anteriores solo validan
// coordenadas de 0 a 8000, pero conservan los campos de presentación adicionales.
function legacyCommand(command) {
  if (!Array.isArray(command.flow?.nodes)) return command
  const nodes = command.flow.nodes.map(n => {
    const coords = [n?.x, n?.y]
    if (!coords.every(Number.isFinite) || coords.every(v => v >= 0 && v <= 8000)) return n
    return {...n, x: 0, y: 0, canvasPosition: coords}
  })
  return {...command, flow: {...command.flow, nodes}}
}

export function connectScheduler(port, dir = dataDir) {
  let freeCanvas = false
  return {
    close() {}, // Cerrar una interfaz no debe detener los trabajos de launchd.
    async handle(command) {
      const auto = command.flow?.nodes?.some(n => n.type === 'parallel' && (n.retries || n.retryOverrides))
      if (
        auto ||
        command.action === 'retryBranches' ||
        command.flow?.nodes?.some(n => n.type === 'parallel' && n.concurrency !== undefined)
      ) {
        // El agente de 0.20 acepta el flujo pero ignora el límite de concurrencia.
        const status = await this.handle({action: 'status'})
        if ((auto && !status.branchAutoRetry) || !Array.isArray(status.branchRetries))
          throw Error(t('Actualiza el agente de cron con cuyman background install para limitar y reintentar ramas.'))
      }
      // Un agente anterior ignoraría la solicitud vinculada y enviaría solo su URL.
      if (command.flow?.nodes?.some(n => n?.request) && !(await this.handle({action: 'status'})).savedRequests)
        throw Error(
          t('Actualiza el agente de cron con cuyman background install para usar solicitudes de tus colecciones.')
        )
      return new Promise((resolve, reject) => {
        const req = http.request(
          {socketPath: socketPath(dir), method: 'POST', path: '/' + port, agent: false},
          async res => {
            try {
              const data = JSON.parse(await readBody(res, 64 * 1024 * 1024))
              if (
                data.error &&
                !data.parallelBranches &&
                command.flow?.nodes?.some(n => n.type === 'parallel' && n.branches)
              ) {
                throw Error(t('Actualiza el agente de cron con cuyman background install para usar las ramas nuevas.'))
              }
              if (
                ['Tipo de paso desconocido.', t('Tipo de paso desconocido.')].includes(data.error) &&
                command.flow?.nodes?.some(n => ['condition', 'parallel', 'join'].includes(n.type))
              ) {
                throw Error(t('Actualiza el agente de cron con cuyman background install para ejecutar estos nodos.'))
              }
              if (command.action === 'clearHistory' && ['Acción inválida.', t('Acción inválida.')].includes(data.error))
                throw Error(t('Actualiza el agente de cron con cuyman background install para borrar el historial.'))
              if (data.error) throw new Error(data.error)
              freeCanvas = data.freeCanvas === true
              data.flows?.forEach(restoreCanvas)
              resolve(data)
            } catch (error) {
              reject(error)
            }
          }
        )
        req.setTimeout(10000, () => req.destroy(new Error(t('Sin respuesta del agente.'))))
        req.on('error', () => reject(new Error(t('Agente sin conexión. Revisa cuyman background status.'))))
        // El agente es otro proceso: recibe el idioma para sus errores, su historial y sus avisos.
        req.end(JSON.stringify({...(freeCanvas ? command : legacyCommand(command)), language: language()}))
      })
    }
  }
}

export function schedulerFor(port, options) {
  // Si launchd administra este puerto, nunca iniciar un segundo cron local.
  if (!options && process.platform === 'darwin' && ports.includes(port) && existsSync(plist))
    return connectScheduler(port)
  return workflows({port, ...options})
}

export function startAgent(dir = dataDir) {
  mkdirSync(dir, {recursive: true, mode: 0o700})
  const socket = socketPath(dir)
  const schedulers = new Map()
  const server = http.createServer(async (req, res) => {
    try {
      const port = Number(req.url.slice(1))
      if (req.method !== 'POST' || !ports.includes(port)) throw new Error(t('Canal desconocido.'))
      const command = await readFlowCommand(req)
      if (command.language) setLanguage(command.language)
      if (Array.isArray(command.flow?.nodes)) restoreCanvas(command.flow)
      res.end(
        JSON.stringify({
          ...schedulers.get(port).handle(command),
          background: true,
          freeCanvas: true,
          branchAutoRetry: true,
          savedRequests: true
        })
      )
    } catch (error) {
      res.end(JSON.stringify({error: error.message, parallelBranches: true}))
    }
  })
  // launchd mantiene una sola instancia y puede dejar el socket tras una caída.
  if (existsSync(socket)) unlinkSync(socket)
  server.listen(socket, () => {
    chmodSync(socket, 0o600)
    for (const port of ports) schedulers.set(port, workflows({dir, port}))
  })
  server.stop = () => {
    for (const scheduler of schedulers.values()) scheduler.close()
    server.close()
    server.closeAllConnections()
  }
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077)
  setNetwork(networkStore(defaultFile()).read)
  const agent = startAgent()
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => agent.stop())
}
