import {Worker} from 'node:worker_threads'

// El único intercambio con QuickJS son cadenas JSON. Un worker por fase permite
// cancelar incluso cuando una operación nativa del intérprete tarda demasiado.
export function runScripts(input, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const worker = new Worker(new URL('./script-worker.js', import.meta.url), {
      workerData: input,
      execArgv: [],
      resourceLimits: {maxOldGenerationSizeMb: 96}
    })
    const stop = () => finish(new Error('Script cancelado.'))
    const seconds = Number.isInteger(input.timeout) && input.timeout >= 1 && input.timeout <= 120 ? input.timeout : 30
    const timer = setTimeout(() => finish(new Error('Se agotó el tiempo de la fase de scripts.')), seconds * 1000)
    function finish(error, result) {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      worker.removeAllListeners('exit')
      worker.terminate()
      if (error) reject(error)
      else resolve(result)
    }
    signal?.addEventListener('abort', stop, {once: true})
    worker.once('error', finish)
    worker.once('exit', () => finish(new Error('Se interrumpió el script.')))
    worker.once('message', result => finish(null, result))
  })
}
