import {execFile, spawn} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {existsSync, mkdirSync, readFileSync, renameSync, writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {Cron} from 'croner'
import {setTimeout as wait} from 'node:timers/promises'
import {retryQueue, redact} from './retry-queue.js'
import {recovery, validateControls, matches, field, runBranches, joinResult} from './flow-control.js'
import {send} from './http.js'
import {fillDynamic} from './public/dynamic.js'
import {methods, prepare} from './public/model.js'
import {
  routes,
  destinations,
  downstream,
  dependencies,
  resolveInputs,
  readList,
  defaultLoopLimit,
  loopConcurrency,
  retryPolicy,
  loopField,
  sensitive
} from './public/flow-vars.js'
import {single} from './client.js'
import {flowState, requestStep, validateRequest} from './flow-request.js'
import {t} from './public/i18n.js'

const preview = value => String(value ?? '').slice(0, 8192)
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id)
// El idioma puede cambiar en cada petición: los textos se traducen al usarlos.
const states = () => ({
  recovered: t('Recuperado'),
  start: t('Inicio'),
  success: t('Finalizado'),
  error: t('Finalizado con error'),
  cancelled: t('Cancelado'),
  skipped: t('Omitido'),
  slow: t('Servicio lento')
})
function bodyLog(value) {
  if (!value) return ''
  try {
    return redact(JSON.parse(value))
  } catch {
    return String(value)
      .replace(/(bearer|basic)\s+[\w=./+-]+/gi, '$1 ***')
      .replace(/((?:password|passwd|token|api[-_]?key|secret|authorization)\s*[:=]\s*)[^\s&]+/gi, '$1***')
  }
}
function publicUrl(raw) {
  try {
    const url = new URL(raw)
    url.username = url.password = ''
    for (const key of [...url.searchParams.keys()]) if (sensitive.test(key)) url.searchParams.set(key, '***')
    return url.href
  } catch {
    return t('URL inválida')
  }
}

export function macNotification(title, message, onError) {
  if (process.platform !== 'darwin') return
  // Los argumentos no forman parte del código AppleScript.
  const source = 'on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv)\nend run'
  execFile('/usr/bin/osascript', ['-e', source, '--', title, message], {timeout: 5000}, err => {
    if (err) onError(t('macOS no pudo enviar el aviso. Revisa los permisos de notificaciones.'))
  })
}

function schedule(flow, trigger) {
  if (!flow.enabled) return
  if (typeof flow.cron !== 'string' || flow.cron.trim().split(/\s+/).length !== 5) {
    throw new Error(t('Cron requiere cinco campos, por ejemplo 0 9 * * 1-5.'))
  }
  try {
    const job = new Cron(flow.cron.trim(), {timezone: flow.zone, unref: true, paused: !trigger}, trigger)
    if (!job.nextRun()) {
      job.stop()
      throw new Error()
    }
    return job
  } catch {
    throw new Error(t('Revisa la expresión cron y la zona horaria.'))
  }
}

// Un agente anterior a 0.15.0 guarda las posiciones fuera de su cuadrícula en un campo adicional.
export function restoreCanvas(flow) {
  for (const n of flow.nodes) {
    if (Array.isArray(n.canvasPosition) && n.canvasPosition.length === 2 && n.canvasPosition.every(Number.isFinite)) {
      n.x = n.canvasPosition[0]
      n.y = n.canvasPosition[1]
      delete n.canvasPosition
    }
  }
  return flow
}

export function validateFlow(flow, {partial = false} = {}) {
  if (!validId(flow?.id) || typeof flow.name !== 'string' || !flow.name.trim() || flow.name.length > 100)
    throw new Error(t('Indica el nombre del flujo.'))
  if (!Array.isArray(flow.nodes) || !flow.nodes.length || flow.nodes.length > 60)
    throw new Error(t('Cada flujo admite entre 1 y 60 pasos.'))
  if (typeof flow.enabled !== 'boolean' || typeof flow.zone !== 'string') throw new Error(t('Programación inválida.'))
  if (!Number.isInteger(flow.timeout) || flow.timeout < 1 || flow.timeout > 3600)
    throw new Error(t('El tiempo por paso debe ser de 1 a 3600 segundos.'))
  const nodes = new Map()
  for (const n of flow.nodes) {
    if (
      !validId(n.id) ||
      nodes.has(n.id) ||
      typeof n.name !== 'string' ||
      !n.name.trim() ||
      n.name.length > 100 ||
      ![n.x, n.y].every(Number.isFinite)
    )
      throw new Error(t('Paso inválido o duplicado.'))
    if (n.type === 'bash') {
      if (typeof n.command !== 'string' || !n.command.trim() || n.command.length > 64000)
        throw new Error(t('Revisa el comando de {name}', {name: n.name}))
      if (n.cwd && (typeof n.cwd !== 'string' || !n.cwd.startsWith('/')))
        throw new Error(t('El directorio de trabajo debe ser una ruta absoluta.'))
    } else if (n.type === 'http' || (n.type === 'condition' && n.mode === 'refresh')) {
      if (n.threshold != null && (!Number.isInteger(n.threshold) || n.threshold < 0 || n.threshold > 3600000)) {
        throw new Error(t('El umbral debe ser un número entero de milisegundos. Usa 0 para desactivarlo.'))
      }
      if (n.request !== undefined) {
        if (n.type !== 'http') throw new Error(t('Revisa la solicitud de {name}', {name: n.name}))
        validateRequest(n, flow)
      } else if (
        !methods.includes(n.method) ||
        typeof n.url !== 'string' ||
        !/^(https?:\/\/|{{[^{}]+}})/i.test(n.url) ||
        typeof n.body !== 'string' ||
        typeof n.headers !== 'string'
      )
        throw new Error(t('Revisa la solicitud de {name}', {name: n.name}))
      const h = JSON.parse(n.headers || '{}')
      if (!h || Array.isArray(h) || typeof h !== 'object' || Object.values(h).some(v => typeof v !== 'string'))
        throw new Error(t('Usa un objeto JSON de cabeceras con valores de texto.'))
    } else if (!['condition', 'parallel', 'join'].includes(n.type)) throw new Error(t('Tipo de paso desconocido.'))
    if (n.type === 'parallel') {
      const branches = routes(n)
      if (
        !branches ||
        typeof branches !== 'object' ||
        Array.isArray(branches) ||
        (n.branches !== undefined && (n.success || n.error)) ||
        Object.keys(branches).length < 2 ||
        Object.keys(branches).length > flow.nodes.length ||
        Object.entries(branches).some(([key, id]) => !/^[A-Z]{1,2}$/.test(key) || !validId(id))
      ) {
        throw Error(n.name + ' · ' + t('Conecta dos o más ramas independientes con claves A, B, C…'))
      }
    }
    nodes.set(n.id, n)
  }
  const visiting = new Set(),
    visited = new Set()
  function visit(id) {
    if (visited.has(id)) return
    if (visiting.has(id)) throw new Error(t('El flujo contiene un ciclo. Usa cron para repetirlo.'))
    const node = nodes.get(id)
    if (!node) throw new Error(t('Falta el paso inicial o el destino de una conexión.'))
    visiting.add(id)
    for (const dest of destinations(node)) if (dest) visit(dest)
    visiting.delete(id)
    visited.add(id)
  }
  visit(flow.entry)
  // El borrador puede tener ramas sueltas. También comprobamos sus referencias y ciclos.
  if (partial) for (const id of nodes.keys()) visit(id)
  if (visited.size !== nodes.size)
    throw new Error(t('Conecta todos los pasos con el inicio o elimina los que no uses.'))
  validateControls(flow, nodes)
  const plan = dependencies(flow)
  for (const n of flow.nodes) {
    const loop = n.forEach
    if (loop == null) continue
    loopConcurrency(loop)
    retryPolicy(loop)
    const limit = loop.limit ?? defaultLoopLimit
    if (
      !Array.isArray(loop.path) ||
      !loop.path.every(k => typeof k === 'string') ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      !plan.get(n.id).sources.some(s => s.id === loop.from && s.type === 'http')
    ) {
      throw new Error(n.name + ' · ' + t('Revisa la lista de origen y el máximo de elementos.'))
    }
  }
  if (flow.enabled) checkInputs(flow)
  schedule(flow)?.stop()
  return nodes
}

export function checkInputs(flow, ids) {
  const plan = dependencies(flow)
  for (const n of flow.nodes) {
    if (ids && !ids.has(n.id)) continue
    const {missing} = plan.get(n.id)
    if (missing.length)
      throw new Error(n.name + ' · ' + t('Faltan variables: {keys}', {keys: missing.map(m => m.key).join(', ')}))
  }
  return plan
}

function bash(node, previous, signal, vars) {
  return new Promise(resolve => {
    const sub = spawn('/bin/bash', ['--noprofile', '--norc', '-o', 'pipefail', '-c', node.command], {
      cwd: node.cwd || homedir(),
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...Object.fromEntries(Object.entries(vars).map(([k, v]) => ['CUYMAN_VAR_' + k, v.replaceAll('\0', '')])),
        PATH: process.env.PATH,
        HOME: homedir(),
        LANG: process.env.LANG || 'en_US.UTF-8',
        CUYMAN_PREVIOUS_OUTPUT: previous.output.replaceAll('\0', ''),
        CUYMAN_PREVIOUS_STATUS: String(previous.status)
      }
    })
    let stdout = '',
      stderr = ''
    sub.stdout.setEncoding('utf8').on('data', s => {
      stdout = preview(stdout + s)
    })
    sub.stderr.setEncoding('utf8').on('data', s => {
      stderr = preview(stderr + s)
    })
    const kill = () => {
      if (!sub.pid) return
      try {
        process.kill(-sub.pid, 'SIGKILL')
      } catch {}
    }
    signal.addEventListener('abort', kill, {once: true})
    if (signal.aborted) kill()
    sub.on('error', error => {
      stderr = error.message
    })
    sub.on('close', (code, reason) => {
      signal.removeEventListener('abort', kill)
      resolve({
        ok: code === 0,
        status: code ?? reason ?? -1,
        output: preview([stdout, stderr].filter(Boolean).join('\n')),
        details: {
          command: bodyLog(node.command),
          cwd: node.cwd || homedir(),
          stdout: bodyLog(stdout),
          stderr: bodyLog(stderr),
          signal: reason
        }
      })
    })
  })
}

async function httpStep(n, vars, timeout, signal, bearer, responseLimit) {
  const body = ['GET', 'HEAD'].includes(n.method) ? undefined : n.body
  const c = single({method: n.method, url: n.url, headers: JSON.parse(n.headers || '{}'), body})
  const payload = prepare(
    c.items[0],
    {vars: Object.entries(vars).map(([key, value]) => ({key, value, enabled: true}))},
    Math.min(timeout, 120)
  )
  if (bearer) {
    payload.headers = payload.headers.filter(([k]) => k.toLowerCase() !== 'authorization')
    payload.headers.push(['Authorization', 'Bearer ' + bearer])
  }
  const r = await send(payload, signal, responseLimit)
  const clean = s => (bearer ? s.replaceAll(bearer, '***') : s)
  const text = clean(Buffer.from(r.data, 'base64').toString('utf8'))
  return {
    ok: r.status < 400,
    status: r.status,
    ms: r.ms,
    output: preview(text),
    jsonText: text,
    details: {
      response: {
        status: r.status,
        reason: clean(r.reason),
        bytes: r.size,
        headers: r.headers.map(([k, v]) => [clean(k), sensitive.test(k) ? '***' : clean(v)]),
        body: n.recordBody === false ? undefined : bodyLog(text)
      }
    }
  }
}

export async function executeFlow(
  flow,
  signal,
  report,
  {replay, onItem, resume, beforeNode, parallel, measure, responseLimit, state = flowState(flow)} = {}
) {
  parallel ??= {blocks: new Map()}
  const nodes = validateFlow(flow, {partial: !!resume})
  const plan = checkInputs(flow, resume?.reachable),
    results = parallel?.results ?? resume?.results ?? new Map()
  const jsonSources = new Set(
    [...plan.values()].flatMap(p => p.needs.filter(i => i.binding?.field === 'json').map(i => i.binding.from))
  )
  for (const n of flow.nodes) if (n.forEach) jsonSources.add(n.forEach.from)
  let jsonBytes = 0
  // En depuración hay una sola ventana de inspección, incluso con dos ramas activas.
  let pause
  function inspect(n, get) {
    const show = () => !signal.aborted && beforeNode(n, get)
    pause = pause ? pause.then(show) : show()
    return pause
  }

  // Un intento real puede producir varios eventos de recuperación o de rama.
  // Medir aquí evita contar dos veces el mismo error al cerrar una recuperación.
  function runStep(n, batch, index, iteration, row, previous, bearer) {
    const invoke = () => performStep(n, batch, index, iteration, row, previous, bearer)
    return measure ? measure(n, iteration, invoke) : invoke()
  }

  const reportDetails = (n, {tests, logs, setup}) => ({
    tests,
    setup,
    logs: n.recordBody === false ? undefined : logs.slice(0, 100).map(line => bodyLog(preview(line)))
  })
  // Solicitud de una colección. Comparte variables y cookies con los demás pasos de la ejecución.
  async function savedStep(n, vars, step, bearer, onRequest) {
    const record = n.recordBody !== false
    function onSend({method, url, headers, body, parts, credentials = []}) {
      const hidden = new Set(credentials.map(name => name.toLowerCase()))
      const form = parts && Object.fromEntries(parts.map(p => [p.key, p.value]))
      onRequest({
        method,
        url: publicUrl(url),
        headers: redact(Object.fromEntries(headers.map(([k, v]) => [k, hidden.has(k.toLowerCase()) ? '***' : v]))),
        body: record ? (form ? redact(form) : bodyLog(body)) : undefined
      })
    }
    const options = {timeout: flow.timeout, signal: step, bearer, limit: responseLimit, onSend}
    const report = await requestStep(n, vars, state, options)
    const {tests} = report
    const details = reportDetails(n, report)
    if (report.skipped)
      return {ok: report.ok, status: '', output: '', details: {...details, reason: t('Un script omitió el envío.')}}
    const clean = s => (bearer ? s.replaceAll(bearer, '***') : s)
    const text = clean(Buffer.from(report.data, 'base64').toString('utf8'))
    const failed = tests.filter(row => row.ok === false).map(row => row.name)
    return {
      ok: report.ok,
      status: report.status,
      ms: report.ms,
      output: preview(text),
      jsonText: text,
      issue: failed.length && report.status < 400 ? 'tests' : undefined,
      details: {
        ...details,
        error: failed.length ? t('Pruebas fallidas: {names}', {names: failed.join(', ')}) : undefined,
        response: {
          status: report.status,
          reason: clean(report.reason),
          bytes: report.size,
          headers: report.headers.map(([k, v]) => [clean(k), sensitive.test(k) ? '***' : clean(v)]),
          body: record ? bodyLog(text) : undefined
        }
      }
    }
  }

  async function performStep(n, batch, index, iteration, row, previous, bearer) {
    const started = Date.now(),
      clock = performance.now()
    let request, result
    report('start', n, iteration)
    const deadline = AbortSignal.timeout(flow.timeout * 1000)
    const step = AbortSignal.any([signal, deadline])
    try {
      const vars = (row.vars ??= resolveInputs(plan.get(n.id).needs, results, previous, batch, index))
      if (n.request) {
        result = await savedStep(n, vars, step, bearer, sent => (request = sent))
      } else if (n.type === 'http') {
        // Los datos de prueba se generan una vez, para que el historial muestre lo que se envió.
        const {url, headers = '{}', body = ''} = n
        const sent = {
          ...n,
          url: fillDynamic(url),
          headers: fillDynamic(headers, true),
          body: fillDynamic(body, /^\s*[[{]/.test(body))
        }
        const replace = v => v.replace(/{{\s*([^{}]+?)\s*}}/g, (_, key) => (sensitive.test(key) ? '***' : vars[key]))
        request = {
          method: n.method,
          url: publicUrl(replace(sent.url)),
          headers: redact(
            Object.fromEntries(
              Object.entries(JSON.parse(sent.headers || '{}')).map(([k, v]) => [replace(k), replace(v)])
            )
          ),
          body: n.recordBody === false || ['GET', 'HEAD'].includes(n.method) ? undefined : bodyLog(replace(sent.body))
        }
        if (bearer) request.headers.Authorization = '***'
        result = await httpStep(sent, vars, flow.timeout, step, bearer, responseLimit)
      } else result = await bash(n, previous, step, vars)
    } catch (e) {
      result = {
        ok: false,
        status: -1,
        output: preview(e.message),
        details: {
          ...(e.report ? reportDetails(n, e.report) : {}),
          code: e.code,
          error: preview(e.message),
          response: n.type === 'http' ? {error: preview(e.message)} : undefined
        }
      }
      if (measure)
        result.issue = !row.vars
          ? 'input'
          : e.code === 'CUY_TIMEOUT'
            ? 'timeout'
            : e.code === 'CUY_SIZE'
              ? 'size'
              : 'network'
    }
    if (deadline.aborted) {
      result = {...result, ok: false, status: -1, output: t('Tiempo de espera agotado.')}
      if (measure) result.issue = 'timeout'
    }
    result.started = started
    result.ms ??= Math.max(1, Math.round(performance.now() - clock))
    result.details = {
      ...result.details,
      request,
      timeout: n.type === 'http' ? Math.min(flow.timeout, 120) : flow.timeout,
      threshold: n.threshold || 0,
      slowAsError: !!n.slowAsError,
      recordBody: n.recordBody !== false,
      routes: {success: nodes.get(n.success)?.name, error: nodes.get(n.error)?.name}
    }
    if (n.type === 'http' && n.threshold && result.ms > n.threshold) {
      result.slow = true
      if (n.slowAsError) result.ok = false
    }
    return Object.assign(result, iteration)
  }

  async function recover(c, n, initial, batch, index, iteration, row, previous, emit) {
    let result = initial
    const refresh = c.mode === 'refresh',
      limit = refresh ? 1 : c.attempts
    for (let attempt = 1; attempt <= limit && !signal.aborted && matches(c, result); attempt++) {
      const delay = refresh ? 0 : Math.min(c.delay * 2 ** (attempt - 1), 60000)
      const info = {...iteration, attempt, maxAttempts: limit, retryDelayMs: delay}
      const {jsonText, ...failure} = result
      emit('retrying', n, {...failure, ...info, next: c.id})
      const source = new Map(results).set(n.id, result)
      const inputs = () => resolveInputs(plan.get(c.id).needs, source, result, batch, index)
      if (beforeNode && !batch) await inspect(c, () => ({count: 1, vars: [inputs()]}))
      if (signal.aborted) break
      const started = Date.now()
      emit('start', c, info)
      let bearer, status
      try {
        if (refresh) {
          const renew = async () => {
            const step = AbortSignal.any([signal, AbortSignal.timeout(flow.timeout * 1000)])
            const response = await httpStep(
              {...c, recordBody: false},
              inputs(),
              flow.timeout,
              step,
              undefined,
              responseLimit
            )
            status = response.status
            if (status >= 200 && status < 300) bearer = field(response.jsonText, c.tokenPath)
            const ok = typeof bearer === 'string' && /^[\x21-\x7e]+$/.test(bearer)
            return {status, ms: response.ms, ok, issue: ok || status >= 400 ? undefined : 'token'}
          }
          const renewal = measure ? await measure(c, iteration, renew) : await renew()
          if (!renewal.ok) throw Error()
        } else await wait(delay, undefined, {signal})
      } catch {
        emit(signal.aborted ? 'cancelled' : 'error', c, {
          ...info,
          started,
          status,
          ms: Date.now() - started,
          next: c.error,
          details: {error: t('No se pudo renovar la sesión. Revisa el servicio y la ruta JSON del token.')}
        })
        break
      }
      if (signal.aborted) break
      emit('success', c, {
        ...info,
        started,
        status,
        ms: Date.now() - started,
        next: n.id,
        details: {
          action: refresh ? t('Token renovado para el reintento') : t('Espera completada'),
          recordBody: false
        }
      })
      result = await runStep(n, batch, index, iteration, row, previous, bearer)
      if (result.ok) return {...result, recovered: true}
    }
    return result
  }

  async function walk(next, previous, stop, context = {}, parentRetry = false) {
    const mayRetry = parentRetry || context.branchAttempt < context.branchAttempts
    const emit = (state, node, detail) =>
      report(state === 'error' && mayRetry ? 'retrying' : state, node, {...detail, ...context})
    const branchWalk = (id, input, join, attempt) => walk(id, input, join, attempt, mayRetry)
    let failed = false,
      terminal
    while (next && next !== stop && !signal.aborted) {
      const n = nodes.get(next)
      terminal = undefined
      let batch
      if (beforeNode) {
        // La pausa precede al temporizador. Un paso de lista conserva su concurrencia.
        await inspect(n, () => {
          const list = n.forEach ? readList(n.forEach, results) : undefined
          const count = list?.items.length ?? 1
          return {
            count,
            vars: Array.from({length: Math.min(count, 10)}, (_, i) =>
              resolveInputs(plan.get(n.id).needs, results, previous, list, i)
            )
          }
        })
        if (signal.aborted) break
      }
      if (n.type === 'parallel') {
        results.set(n.id, previous)
        const join = nodes.get(n.join),
          started = Date.now()
        const retryHere = parallel?.retry?.node === n.id
        emit('start', n, {concurrency: n.concurrency ?? destinations(n).length})
        const run = await runBranches(n, previous, branchWalk, signal, parallel)
        if (!run || signal.aborted) {
          emit('cancelled', n, {started, ms: Date.now() - started})
          break
        }
        const {outcomes, limit, executed, attempts} = run
        emit('success', n, {
          started,
          ms: Date.now() - started,
          concurrency: limit,
          details: {branches: routes(n), executed, attempts, concurrency: limit}
        })
        if (beforeNode) await inspect(join, () => ({count: 1, vars: [outcomes]}))
        if (signal.aborted) break
        emit('start', join, {})
        const {ok, body} = joinResult(join, outcomes)
        previous = {status: ok ? 200 : 500, output: JSON.stringify(body)}
        results.set(join.id, previous)
        next = retryHere ? undefined : ok ? join.success : join.error
        if (!failed && destinations(join).every(id => !id || id === stop)) terminal = n.id
        if (!ok) failed = true
        emit(ok ? 'success' : 'error', join, {
          started,
          ms: Date.now() - started,
          status: previous.status,
          next,
          details: {response: {body}, policy: join.policy, executed, attempts, concurrency: limit}
        })
        continue
      }
      if (n.type === 'condition') {
        if (recovery(n)) throw Error(t('Ejecuta la recuperación desde el servicio original.'))
        const yes = matches(n, previous)
        emit('start', n, {})
        next = yes ? n.success : n.error
        results.set(n.id, previous)
        emit('success', n, {
          status: previous.status,
          ms: 0,
          next,
          details: {matched: yes, route: yes ? t('Sí') : t('No')}
        })
        continue
      }
      const c = recovery(nodes.get(n.error)) ? nodes.get(n.error) : null
      let recovered = false
      const destination = () => (firstFailure ? (c ? c.error : n.error) : (recovered && c.success) || n.success)
      if (n.forEach) {
        try {
          batch = replay ? {items: replay.rows} : readList(n.forEach, results)
        } catch (e) {
          previous = {ok: false, status: -1, output: e.message, ms: 0, started: Date.now()}
          if (measure) previous.issue = 'list'
          results.set(n.id, previous)
          failed = true
          emit('error', n, {...previous, next: c ? c.error : n.error, details: {error: e.message}})
          next = c ? c.error : n.error
          continue
        }
        if (!batch.items.length) {
          emit('skipped', n, {total: 0, ms: 0, details: {reason: t('Lista vacía')}})
          break
        }
      }
      // Cada trabajador toma el siguiente índice libre al terminar su solicitud.
      const count = batch?.items.length ?? 1
      const concurrency = loopConcurrency(n.forEach)
      const {retries, retryDelayMs} = retryPolicy(n.forEach ?? undefined)
      let cursor = 0,
        completed = 0,
        active = 0,
        errors = 0,
        slow = 0
      let firstFailure, last
      const counters = () => ({completed, active, errors, slowCount: slow})
      async function worker() {
        while (cursor < count && !signal.aborted) {
          const index = cursor++
          active++
          const row = replay?.rows[index] ?? {position: index + 1}
          let result
          for (let attempt = 1; attempt <= retries + 1; attempt++) {
            const iteration = batch
              ? {
                  iteration: index + 1,
                  total: count,
                  concurrency,
                  attempt,
                  maxAttempts: retries + 1,
                  retryDelayMs,
                  originalPosition: replay ? row.position : undefined,
                  originalTotal: replay?.total,
                  ...counters()
                }
              : undefined
            result = await runStep(n, batch, index, iteration, row, previous)
            if (c && !signal.aborted && !result.ok && row.vars && matches(c, result)) {
              result = await recover(c, n, result, batch, index, iteration, row, previous, emit)
              recovered ||= !!result.recovered
              break
            }
            if (signal.aborted || result.ok || !row.vars || attempt > retries) break
            const {jsonText, ...intermediate} = result
            emit('retrying', n, {...intermediate, ...counters(), next: n.id})
            try {
              await wait(retryDelayMs, undefined, {signal})
            } catch (e) {
              if (!signal.aborted) throw e
            }
            if (signal.aborted) break
          }
          active--
          const {jsonText, ...detail} = result
          if (signal.aborted) {
            emit('cancelled', n, batch ? {...detail, ...counters()} : detail)
            return
          }
          completed++
          if (batch && onItem && !mayRetry) {
            if (!result.ok && !replay) {
              row.item = batch.items[index]
              if (!row.vars) {
                // Un campo ausente del elemento puede corregirse con los datos externos originales.
                try {
                  const fixed = plan.get(n.id).needs.filter(i => !loopField(i.binding, batch.loop))
                  row.vars = resolveInputs(fixed, results, previous, batch, index)
                  row.incomplete = true
                } catch {
                  /* Falta una entrada externa al elemento. */
                }
              }
            }
            onItem(n, row, previous, count, detail)
          }
          // La respuesta para el paso posterior depende del orden de la lista.
          if (index === count - 1) last = result
          if (!result.ok) {
            if (!firstFailure || index + 1 < firstFailure.iteration) firstFailure = result
            errors++
          }
          if (result.slow) slow++
          if (batch) Object.assign(detail, counters())
          detail.next = completed < count ? n.id : replay ? undefined : destination()
          emit(result.recovered ? 'recovered' : result.ok ? 'success' : 'error', n, detail)
        }
      }
      await Promise.all(Array.from({length: Math.min(count, concurrency)}, worker))
      if (signal.aborted) break
      if (replay) return {failed: !!firstFailure, previous}
      next = destination()
      if (firstFailure) failed = true
      const outcome = firstFailure ?? last
      previous = {status: outcome.status, output: outcome.output}
      const saved = {...previous}
      if (jsonSources.has(n.id) && outcome.jsonText != null) {
        jsonBytes += Buffer.byteLength(outcome.jsonText) - Buffer.byteLength(results.get(n.id)?.jsonText ?? '')
        if (jsonBytes > 24 * 1024 * 1024) throw new Error(t('Se superaron 24 MiB de respuestas enlazadas.'))
        saved.jsonText = outcome.jsonText
      }
      results.set(n.id, saved)
      if (nodes.get(next)?.type === 'condition' && outcome.jsonText != null) previous.jsonText = outcome.jsonText
    }
    return {failed, previous, terminal}
  }
  const retry = parallel?.retry
  const {failed} = await walk(
    retry?.node ?? replay?.node ?? resume?.start ?? flow.entry,
    retry?.previous ?? replay?.previous ?? resume?.previous ?? {status: '', output: ''}
  )
  return signal.aborted ? 'cancelled' : failed ? 'error' : 'success'
}

// Un único programador por servidor. El historial en disco excluye las salidas.
export function workflows({dir = join(homedir(), '.cuyman'), port, notify = macNotification} = {}) {
  const file = join(dir, 'flows-' + port + '.json')
  const flows = new Map(),
    jobs = new Map(),
    running = new Map(),
    details = new Map(),
    memory = new Map() // Variables y cookies de la última ejecución. No se guardan: pueden contener tokens.
  const sizes = new Map()
  let detailBytes = 0
  function removeDetail(id) {
    detailBytes -= sizes.get(id) ?? 0
    sizes.delete(id)
    details.delete(id)
  }
  function remember(id, info) {
    const bytes = Buffer.byteLength(JSON.stringify(info))
    detailBytes += bytes
    sizes.set(id, bytes)
    details.set(id, info)
    while (detailBytes > 24 * 1024 * 1024) removeDetail(details.keys().next().value)
  }
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  let events = [],
    warning = '',
    invalid = false
  const queue = retryQueue(dir, port, message => {
    warning = message
  })
  function persist(removed) {
    if (invalid) throw new Error(warning)
    mkdirSync(dir, {recursive: true, mode: 0o700})
    const tmp = file + '.' + randomUUID()
    writeFileSync(
      tmp,
      JSON.stringify({
        flows: [...flows.values()],
        events,
        details: [...details],
        pending: queue.serialize(removed),
        branchRetries: queue.serializeBranches(removed)
      }),
      {mode: 0o600, flag: 'wx'}
    )
    renameSync(tmp, file)
  }
  function record(flow, run, source, state, node, detail) {
    const event = {
      id: randomUUID(),
      time: Date.now(),
      flow: flow.id,
      name: flow.name,
      run,
      source,
      state,
      node: node?.id,
      step: node?.name,
      signature: node && signature(node),
      status: detail?.status,
      ms: detail?.ms,
      started: detail?.started,
      type: node?.type,
      slow: detail?.slow,
      threshold: node?.threshold,
      cron: flow.cron,
      zone: flow.zone,
      iteration: detail?.iteration,
      total: detail?.total,
      errors: detail?.errors,
      slowCount: detail?.slowCount,
      branch: detail?.branch,
      branchNode: detail?.branchNode,
      branchAttempt: detail?.branchAttempt,
      branchAttempts: detail?.branchAttempts,
      branchDelayMs: detail?.branchDelayMs,
      attempt: detail?.attempt,
      maxAttempts: detail?.maxAttempts,
      retryDelayMs: detail?.retryDelayMs,
      originalPosition: detail?.originalPosition,
      originalTotal: detail?.originalTotal,
      retryOf: detail?.retryOf,
      concurrency: detail?.concurrency,
      completed: detail?.completed,
      active: detail?.active,
      next: flow.nodes.find(n => n.id === detail?.next)?.name,
      scheduled: flow.enabled
    }
    if (detail && state !== 'start') {
      const info = {
        ...detail.details,
        output: node?.recordBody === false || detail.details?.response ? undefined : bodyLog(detail.output)
      }
      remember(event.id, info)
    }
    events.unshift(event)
    for (const old of events.splice(200)) removeDetail(old.id)
    if (!node || state === 'error' || (detail?.slow && state !== 'retrying' && state !== 'cancelled')) {
      // Ante muchos fallos, avisar del primer error y de la primera respuesta lenta.
      if (event.iteration && !(state === 'error' && event.errors === 1) && !(event.slow && event.slowCount === 1))
        return
      const text =
        flow.name +
        (node ? ' · ' + node.name : '') +
        (event.iteration
          ? ' · ' + (event.originalPosition ?? event.iteration) + '/' + (event.originalTotal ?? event.total)
          : '') +
        (detail?.slow
          ? ' · ' + detail.ms + ' ms > ' + node.threshold + ' ms'
          : detail?.status
            ? ' · ' + detail.status
            : '')
      if (flow.mac !== false)
        notify('CuyMan · ' + states()[detail?.slow ? 'slow' : state], text, s => {
          warning = s
        })
      try {
        persist()
      } catch (e) {
        warning = e.message
      }
    }
  }
  function launch(flow, source, {groupId, selection, resume, branchRequest, changes} = {}) {
    checkInputs(flow, resume?.reachable)
    const run = randomUUID()
    if (running.has(flow.id)) {
      if (source === 'cron') return record(flow, run, source, 'skipped')
      throw new Error(t('El flujo ya está en ejecución.'))
    }
    const parallel = groupId ? undefined : queue.beginBranches(flow, run, branchRequest)
    if (resume && parallel) for (const [id, result] of resume.results) parallel.results.set(id, result)
    const session = queue.begin(flow, run, groupId, selection)
    // Al continuar una ejecución se conserva lo que guardaron los scripts de los pasos anteriores.
    const past = ['partial', 'retry', 'branches'].includes(source) ? memory.get(flow.id) : undefined
    const state = flowState(flow, {changes: [...(past?.changes ?? []), ...(changes ?? [])], jar: past?.jar})
    memory.set(flow.id, state)
    const controller = new AbortController()
    running.set(flow.id, controller)
    const originalRun = session.replay?.run ?? parallel?.retry?.run
    const emit = (state, node, detail) =>
      record(flow, run, source, state, node, originalRun ? {...detail, retryOf: originalRun} : detail)
    const started = Date.now()
    emit('start')
    function finish(state, error) {
      try {
        session.finish()
        parallel?.finish()
      } catch (e) {
        warning = t('No se pudo conservar el reintento. {error}', {error: e.message})
      }
      running.delete(flow.id)
      emit(state, null, {started, ms: Date.now() - started, output: error?.message})
    }
    executeFlow(flow, controller.signal, emit, {...session, resume, parallel, state}).then(
      state => finish(state),
      error => finish('error', error)
    )
  }
  // Borra una ejecución, las de un flujo o las de todos, con los datos de cada paso.
  function clearHistory({id, run, all, pending}) {
    if (!all && !validId(id)) throw new Error(t('Elige un flujo.'))
    if (all ? running.size : running.has(id)) throw new Error(t('Espera a que termine la ejecución o detenla.'))
    const before = {events, details: [...details]}
    const gone = events.filter(e => all || (e.flow === id && (!run || e.run === run)))
    const ids = new Set(gone.map(e => e.id))
    const groups = pending && !run ? [...(all ? new Set([...flows.keys(), ...queue.flows()]) : [id])] : []
    events = events.filter(e => !ids.has(e.id))
    for (const event of ids) removeDetail(event)
    try {
      persist(groups)
    } catch (e) {
      events = before.events
      for (const [key, value] of before.details) if (!details.has(key)) remember(key, value)
      throw e
    }
    for (const flow of groups) queue.removeFlow(flow)
    if (all) memory.clear()
    else if (!run) memory.delete(id)
  }
  function plan(flow) {
    jobs.get(flow.id)?.stop()
    jobs.delete(flow.id)
    if (flow.enabled)
      jobs.set(
        flow.id,
        schedule(flow, () => launch(flow, 'cron'))
      )
  }
  if (existsSync(file)) {
    try {
      const stored = JSON.parse(readFileSync(file, 'utf8'))
      for (const flow of stored.flows) {
        validateFlow(restoreCanvas(flow))
        flows.set(flow.id, flow)
      }
      events = stored.events ?? []
      queue.restore(stored.pending, stored.branchRetries)
      for (const [key, value] of stored.details ?? []) remember(key, value)
      for (const flow of flows.values()) plan(flow)
    } catch (e) {
      for (const job of jobs.values()) job.stop()
      invalid = true
      warning = t('No se pudo cargar el archivo de flujos. {error}', {error: e.message})
    }
  }
  return {
    close() {
      for (const job of jobs.values()) job.stop()
      for (const controller of running.values()) controller.abort()
    },
    handle({
      action,
      id,
      flow,
      since,
      group,
      position,
      positions,
      selection,
      start,
      samples,
      expectedSources,
      changes,
      run,
      all,
      pending
    }) {
      const cleared = action === 'clearHistory'
      if (cleared) {
        clearHistory({id, run, all, pending})
        since = undefined
        action = 'status'
      }
      if (action === 'failures') return queue.inspect(id, group, position, positions)
      if (action === 'detail') {
        const event = events.find(e => e.id === id)
        if (!event) throw new Error(t('Registro no disponible.'))
        const steps = events
          .filter(e => e.run === event.run && e.node && e.state !== 'start')
          .reverse()
          .map(e => ({event: e, details: details.get(e.id)}))
        return {event, details: details.get(id), steps: event.node ? undefined : steps}
      }
      if (action === 'save' || action === 'delete') {
        if (action === 'save') {
          validateFlow(flow)
          id = flow.id
        }
        if (running.has(id)) throw new Error(t('Detén el flujo antes de editarlo.'))
        const old = flows.get(id)
        if (action === 'save') flows.set(id, flow)
        else flows.delete(id)
        try {
          persist(action === 'delete' ? id : undefined)
        } catch (e) {
          if (old) flows.set(id, old)
          else flows.delete(id)
          throw e
        }
        if (action === 'save') plan(flow)
        else {
          queue.removeFlow(id)
          memory.delete(id)
          jobs.get(id)?.stop()
          jobs.delete(id)
        }
      } else if (action === 'runFrom' || action === 'previewFrom') {
        if (!validId(start) || !flow || flow.id !== id) throw new Error(t('Elige un paso del flujo.'))
        const manual = {...flow, enabled: false}
        validateFlow(manual, {partial: true})
        const resume = resumeInputs(manual, start, samples, events, details)
        if (action === 'previewFrom') return {sources: resume.sources}
        if (expectedSources && JSON.stringify(expectedSources) !== JSON.stringify(resume.sources)) {
          throw new Error(t('Han cambiado las respuestas anteriores. Revisa de nuevo la ejecución.'))
        }
        if (changes !== undefined && !(Array.isArray(changes) && changes.every(Array.isArray)))
          throw new Error(t('Acción inválida.'))
        launch(manual, 'partial', {resume, changes})
      } else if (action === 'retryBranches') {
        if (!flows.has(id) || !validId(group) || !validId(start))
          throw Error(t('Elige un paralelo y una ejecución pendiente.'))
        launch(flows.get(id), 'branches', {branchRequest: {group, node: start, selection}})
      } else if (action === 'retry') {
        if (!flows.has(id) || !validId(group)) throw new Error(t('Elige un lote de fallidos.'))
        launch(flows.get(id), 'retry', {groupId: group, selection})
      } else if (action === 'run') {
        if (!flows.has(id)) throw new Error(t('Guarda el flujo primero.'))
        launch(flows.get(id), 'manual')
      } else if (action === 'stop') running.get(id)?.abort()
      else if (!['list', 'status'].includes(action)) throw new Error(t('Acción inválida.'))
      const index = since && events.findIndex(e => e.id === since)
      return {
        zone,
        warning,
        mac: process.platform === 'darwin',
        running: [...running.keys()],
        pending: queue.summaries(),
        branchRetries: queue.branchSummaries(),
        next: Object.fromEntries([...jobs].map(([id, job]) => [id, job.nextRun()])),
        events: index >= 0 && since ? events.slice(0, index) : events,
        // La interfaz ya no tiene de dónde continuar: debe quedarse solo con esta lista.
        reset: cleared || (!!since && index < 0),
        flows: action === 'status' ? undefined : [...flows.values()]
      }
    }
  }
}

// Una ejecución parcial usa únicamente entradas anteriores que consume su rama.
function signature(n) {
  const {type, method, url, body, headers, command, cwd, bindings, forEach, request} = n
  return createHash('sha256')
    .update(JSON.stringify({type, method, url, body, headers, command, cwd, bindings, forEach, request}))
    .digest('hex')
}
function resumeInputs(flow, start, samples, events, details) {
  if (
    validateControls(flow, new Map(flow.nodes.map(n => [n.id, n]))).has(start) ||
    flow.nodes.find(n => n.id === start)?.type === 'condition'
  ) {
    throw Error(t('Ejecuta desde el servicio anterior o desde el inicio del bloque paralelo.'))
  }
  const reachable = downstream(flow, start)
  const plan = checkInputs(flow, reachable)
  const results = new Map(),
    sources = []
  let previous,
    bytes = 0
  const need = new Map()
  for (const n of flow.nodes)
    if (reachable.has(n.id)) {
      for (const i of plan.get(n.id).needs) {
        const b = i.binding
        if (b?.from && !reachable.has(b.from)) need.set(b.from, need.get(b.from) || b.field !== 'status')
      }
      if (n.forEach && !reachable.has(n.forEach.from)) need.set(n.forEach.from, true)
    }
  function find(n) {
    const sample = samples?.find(s => s.id === n.id)
    if (sample && n.type === 'http' && typeof sample.jsonText === 'string' && Number.isInteger(sample.status)) {
      return {
        time: sample.time,
        output: preview(sample.jsonText),
        jsonText: sample.jsonText,
        status: sample.status,
        test: true
      }
    }
    const event = events.find(
      e =>
        e.flow === flow.id &&
        e.node === n.id &&
        e.source !== 'retry' &&
        ['success', 'recovered', 'error'].includes(e.state) &&
        e.signature === signature(n)
    )
    if (!event) return
    const attempts = event.iteration
      ? events.filter(
          e => e.run === event.run && e.node === n.id && ['success', 'recovered', 'error'].includes(e.state)
        )
      : [event]
    const last =
      attempts.filter(e => e.state === 'error').sort((a, b) => a.iteration - b.iteration)[0] ||
      attempts.find(e => !e.iteration || e.iteration === e.total)
    if (!last) return
    const info = details.get(last.id)
    const body = n.recordBody === false ? undefined : info?.response ? info.response.body : info?.output
    const text = typeof body === 'string' ? body : JSON.stringify(body)
    return {event: last.id, time: last.time, status: last.status, output: preview(text), jsonText: text}
  }
  function use(n, body, found = find(n)) {
    if (!found || (body && found.jsonText === undefined))
      throw new Error(t('Falta la respuesta de «{name}». Prueba ese paso antes de continuar.', {name: n.name}))
    if (!results.has(n.id)) {
      bytes += Buffer.byteLength(found.jsonText ?? '')
      if (bytes > 24 * 1024 * 1024) throw new Error(t('Las respuestas anteriores superan 24 MiB.'))
      sources.push({name: n.name, event: found.event, time: found.time, test: !!found.test})
      results.set(n.id, found)
    }
    return found
  }
  for (const [id, body] of need)
    use(
      flow.nodes.find(n => n.id === id),
      body
    )
  const automatic = plan.get(start).needs.filter(i => i.automatic)
  if (automatic.length) {
    const parents = flow.nodes.filter(n => destinations(n).includes(start))
    const last = parents
      .map(n => ({n, s: find(n)}))
      .filter(p => p.s)
      .sort((a, b) => b.s.time - a.s.time)[0]
    if (!last) throw new Error(t('Falta la respuesta del paso anterior.'))
    previous = use(
      last.n,
      automatic.some(i => i.key === 'previousOutput'),
      last.s
    )
  }
  for (const n of flow.nodes)
    if (reachable.has(n.id)) {
      const external = plan.get(n.id).needs.filter(i => (i.automatic ? n.id === start : results.has(i.binding?.from)))
      const batch = n.forEach && results.has(n.forEach.from) ? readList(n.forEach, results) : null
      const check = values => {
        if (Object.values(values).some(v => v.includes('***'))) {
          throw new Error(
            t('El historial contiene valores ocultos. Prueba el servicio de origen para obtener una respuesta nueva.')
          )
        }
      }
      const perItem = i => batch && loopField(i.binding, batch.loop)
      check(
        resolveInputs(
          external.filter(i => !perItem(i)),
          results,
          previous,
          batch
        )
      )
      // Un campo ausente se registra como fallo individual durante la ejecución.
      const fields = external.filter(perItem)
      if (fields.length)
        for (const index of batch.items.keys())
          for (const field of fields) {
            let values
            try {
              values = resolveInputs([field], results, previous, batch, index)
            } catch {
              continue
            }
            check(values)
          }
    }
  return {start, reachable, results, previous, sources}
}
