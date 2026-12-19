import {randomUUID} from 'node:crypto'
import {executeFlow, validateFlow} from './workflows.js'
import {redact} from './retry-queue.js'
import {sensitive} from './public/flow-vars.js'
import {t} from './public/i18n.js'

function preview(value) {
  let safe = value
  try {
    safe = redact(typeof value === 'string' ? JSON.parse(value) : value)
  } catch {}
  const text = typeof safe === 'string' ? safe : JSON.stringify(safe ?? '')
  return text.length > 4096 ? text.slice(0, 4096) + '…' : text
}

export function debuggerSession() {
  let session, timer
  function stop() {
    clearTimeout(timer)
    session?.controller.abort()
    session?.resume?.()
    session = null
  }
  function start(command) {
    if (session && !session.done) throw Error(t('Ya hay una depuración activa.'))
    const flow = {...command.flow, enabled: false, mac: false}
    validateFlow(flow)
    if (flow.nodes.some(n => n.type === 'bash') && command.bash !== true)
      throw Error(t('Confirma la ejecución local de Bash.'))
    const state = {id: randomUUID(), state: 'running', trace: [], pause: 0}
    const s = (session = {state, controller: new AbortController(), step: true, points: new Set()})
    async function beforeNode(n, inspect) {
      state.node = n.id
      if (!s.step && !s.points.has(n.id)) return
      try {
        const {vars, count} = inspect()
        state.inspection = {
          count,
          vars: vars.map(row =>
            Object.fromEntries(Object.entries(row).map(([key, v]) => [key, sensitive.test(key) ? '***' : preview(v)]))
          )
        }
      } catch (e) {
        state.inspection = {error: e.message}
      }
      state.state = 'paused'
      state.pause++
      await new Promise(resolve => {
        s.resume = resolve
      })
      s.resume = null
    }
    function emit(status, node, info) {
      if (status === 'start') return
      const d = info.details
      const value = d?.error ?? d?.response?.body ?? d?.stdout ?? d?.stderr
      const row = {
        node: node.id,
        status,
        code: info.status,
        ms: info.ms,
        iteration: info.iteration,
        attempt: info.attempt,
        output: node.recordBody === false ? t('Registro de cuerpo desactivado') : preview(value)
      }
      state.trace.push(row)
      if (state.trace.length > 80) state.trace.shift()
    }
    executeFlow(flow, s.controller.signal, emit, {beforeNode})
      .then(
        outcome => {
          state.state = outcome
        },
        e => {
          state.state = 'error'
          state.error = e.message
        }
      )
      .finally(() => {
        s.done = true
      })
  }
  function handle(cmd) {
    if (cmd.action === 'start') start(cmd)
    else if (!session || cmd.id !== session.state.id) throw Error(t('La sesión de depuración ya finalizó.'))
    else if (cmd.action === 'stop') {
      stop()
      return {state: 'cancelled'}
    } else if (cmd.action === 'step' || cmd.action === 'continue') {
      const {state} = session
      if (!session.resume || state.state !== 'paused' || state.pause !== cmd.pause)
        throw Error(t('Pausa ya procesada.'))
      session.points = new Set(cmd.points)
      session.step = cmd.action === 'step'
      state.state = 'running'
      delete state.inspection
      session.resume()
    } else if (cmd.action !== 'status') throw Error(t('Acción de depuración inválida.'))
    clearTimeout(timer)
    timer = setTimeout(stop, 5 * 60 * 1000)
    timer.unref()
    return structuredClone(session.state)
  }
  return {handle, stop}
}
