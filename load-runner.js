import {runPlan} from './load-session.js'
import {runFlowLoad, validateFlowLoad} from './flow-load.js'
export {summarize} from './load-session.js'
import {accessToken} from './authorization.js'
import {send, validateHttp} from './http.js'
import {authName, challenged} from './public/auth.js'
import {checkTarget, loadPlan} from './public/load-plan.js'
import {t} from './public/i18n.js'

export function validateLoad(payload, input) {
  checkTarget(payload)
  validateHttp(payload)
  if (challenged.includes(payload.auth?.type))
    throw Error(t('La carga no admite {name}, que repite cada petición.', {name: authName(payload.auth.type)}))
  if (!Number.isInteger(payload.timeout) || payload.timeout < 1 || payload.timeout > 120)
    throw Error(t('Solicitud inválida.'))
  if (Buffer.byteLength(JSON.stringify(payload)) > 256 * 1024) throw Error(t('La petición de carga supera 256 KiB.'))
  return loadPlan(input)
}

// El token de OAuth 2.0 se pide antes de medir, para no contarlo y para avisar pronto si falla.
async function readyToken({auth, timeout}, signal) {
  if (auth?.type !== 'oauth2') return
  try {
    await accessToken(auth, {send, signal, timeout})
  } catch (error) {
    throw Object.assign(error, {explained: true})
  }
}

export async function runLoad(payload, input, options) {
  const plan = validateLoad(payload, input)
  await readyToken(payload, options?.signal ?? new AbortController().signal)
  return runPlan(
    plan,
    async signal => {
      try {
        const response = await send(payload, signal, 2 * 1024 * 1024, {discard: true})
        return {status: response.status}
      } catch (error) {
        return {status: error.code === 'CUY_TIMEOUT' ? 'timeout' : error.code === 'CUY_SIZE' ? 'size' : 'network'}
      }
    },
    options
  )
}

// Una sola ejecución por servidor. El cierre de la conexión también cancela las solicitudes en curso.
export function loadEndpoint() {
  let current
  return async function handle(command, res) {
    const {id, action, payload, plan} = command
    if (action === 'stop') {
      const matched = current?.id === id && !!current
      if (matched) current.controller.abort()
      res.writeHead(matched ? 204 : 409)
      res.end()
      return
    }
    if (current) throw Error(t('Ya hay una prueba de carga en ejecución.'))
    if (action !== 'start' || typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || command.confirmed !== true) {
      throw Error(t('Confirma la prueba de carga antes de empezar.'))
    }
    const isFlow = command.flow !== undefined
    if (isFlow && payload !== undefined) throw Error(t('Elige un solo destino de carga.'))
    const target = isFlow ? command.flow : payload
    const run = isFlow ? runFlowLoad : runLoad
    const allowBash = command.allowBash === true
    if (isFlow) validateFlowLoad(target, plan, {allowBash})
    else validateLoad(target, plan)
    const controller = new AbortController()
    current = {controller, id}
    res.once('close', () => controller.abort())
    const write = report => {
      if (!res.destroyed) res.write(JSON.stringify(report) + '\n')
    }
    try {
      res.writeHead(200, {'Content-Type': 'application/x-ndjson; charset=utf-8'})
      write(await run(target, plan, {signal: controller.signal, onProgress: write, allowBash}))
    } catch (error) {
      controller.abort()
      write({error: error.explained ? error.message : t('No se pudo terminar la prueba de carga.')})
    } finally {
      current = undefined
      res.end()
    }
  }
}
