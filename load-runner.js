import {setTimeout as wait} from 'node:timers/promises'
import {send,validateHttp} from './http.js'
import {checkTarget,loadPlan,maxDurationMs} from './public/load-plan.js'

const round = n => Math.round(n * 100) / 100

// Rango más próximo. Incluye los errores HTTP y de transporte para no ocultar los timeouts.
export function summarize(samples,elapsed,plan) {
  const sorted = samples.map(s=>s.ms).sort((a,b)=>a-b)
  const count = sorted.length
  const percentile = p => count ? sorted[Math.ceil(count*p)-1] : null
  const statuses = {}
  let errors = 0, slow = 0, total = 0
  for (const {status,ms} of samples) {
    statuses[status] = (statuses[status] ?? 0) + 1
    if (typeof status !== 'number' || status < 200 || status >= 400) errors++
    if (ms > plan.thresholdMs) slow++
    total += ms
  }
  return {
    count,errors,slow,statuses,elapsedMs:Math.round(elapsed),
    errorPercent:count ? round(100 * errors / count) : 0,
    rps:round(1000 * count / Math.max(1,elapsed)),
    mean:count ? round(total/count) : null,
    p50:percentile(.5),p90:percentile(.9),p95:percentile(.95),p99:percentile(.99),max:sorted.at(-1) ?? null
  }
}

export function validateLoad(payload,input) {
  checkTarget(payload)
  validateHttp(payload)
  if (!Number.isInteger(payload.timeout) || payload.timeout<1 || payload.timeout>120) throw Error('Solicitud inválida.')
  if (Buffer.byteLength(JSON.stringify(payload)) > 256*1024) throw Error('La petición de carga supera 256 KiB.')
  return loadPlan(input)
}

export async function runLoad(payload,input,{signal,onProgress=()=>{}}={}) {
  const plan = validateLoad(payload,input)
  const deadline = AbortSignal.timeout(maxDurationMs)
  const stop = signal ? AbortSignal.any([signal,deadline]) : deadline
  const samples = []
  const start = performance.now()
  let last = -Infinity
  function report(state) {
    const stats = summarize(samples,performance.now()-start,plan)
    return {state,plan,stats,ok:state==='completed' && !stats.errors && stats.p95<=plan.thresholdMs}
  }

  async function user(id) {
    // Cada usuario espera su propia respuesta. Nunca se acumula una cola de envíos.
    for (let i=1;i<=plan.iterations;i++) {
      if (i>1) {
        try {await wait(plan.pauseMs,undefined,{signal:stop})}
        catch (error) {if (stop.aborted) return; throw error}
      }
      if (stop.aborted) return
      const t = performance.now()
      let status
      try {
        const response = await send(payload,stop,2*1024*1024,{discard:true})
        status = response.status
      } catch (error) {
        if (stop.aborted) return
        status = error.code==='CUY_TIMEOUT' ? 'timeout' : error.code==='CUY_SIZE' ? 'size' : 'network'
      }
      const now = performance.now()
      samples.push({user:id,iteration:i,status,ms:Math.max(1,Math.round(now-t)),atMs:Math.round(now-start)})
      if (now-last>=150) {
        last=now
        onProgress(report('running'))
      }
    }
  }

  await Promise.all(Array.from({length:plan.users},(_,i)=>user(i+1)))
  const state = deadline.aborted ? 'deadline' : stop.aborted ? 'cancelled' : 'completed'
  return {...report(state),samples}
}

// Una sola ejecución por servidor. El cierre de la conexión también cancela las solicitudes en curso.
export function loadEndpoint() {
  let current
  return async function handle(command,res) {
    const {id,action,payload,plan} = command
    if (action==='stop') {
      const matched=current?.id===id && !!current
      if (matched) current.controller.abort()
      res.writeHead(matched?204:409)
      res.end()
      return
    }
    if (current) throw Error('Ya hay una prueba de carga en ejecución.')
    if (action!=='start' || typeof id!=='string' || !/^[a-f0-9-]{36}$/.test(id) || command.confirmed!==true) {
      throw Error('Confirma la prueba de carga antes de empezar.')
    }
    validateLoad(payload,plan)
    const controller = new AbortController()
    current={controller,id}
    res.once('close',()=>controller.abort())
    const write = report => {
      if (!res.destroyed) res.write(JSON.stringify(report)+'\n')
    }
    try {
      res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8'})
      write(await runLoad(payload,plan,{signal:controller.signal,onProgress:write}))
    } catch {
      controller.abort()
      write({error:'No se pudo terminar la prueba de carga.'})
    } finally {
      current=undefined
      res.end()
    }
  }
}
