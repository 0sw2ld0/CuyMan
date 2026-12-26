import {Worker} from 'node:worker_threads'
import {currentNetwork} from './network.js'
import {language, t} from './public/i18n.js'

// pm.cookies muestra solo las cookies que corresponden a la URL de la solicitud.
function cookiesFor({request, scopes}, jar) {
  const rows = ['globals', 'collection', 'environment', 'data', 'local'].flatMap(name => scopes?.[name] ?? [])
  const vars = new Map(rows.filter(v => v.enabled).map(v => [v.key, v.value]))
  const address = request.url?.replace(/{{\s*([^{}]+?)\s*}}/g, (match, key) => vars.get(key) ?? match)
  return URL.canParse(address) ? jar.match(address).map(({name, value}) => ({key: name, value})) : []
}

// El único intercambio con QuickJS son cadenas JSON. Un worker por fase permite
// cancelar incluso cuando una operación nativa del intérprete tarda demasiado.
export function runScripts(input, signal, {jar, redirects} = {}) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const worker = new Worker(new URL('./script-worker.js', import.meta.url), {
      // Solo `input` llega al código del script. La red y las cookies se quedan en el worker.
      workerData: {
        input: jar ? {...input, cookies: cookiesFor(input, jar)} : input,
        network: currentNetwork(),
        cookies: jar?.all(),
        redirects
      },
      // El worker tiene su propia copia del módulo de idiomas.
      env: {...process.env, CUYMAN_LANGUAGE: language()},
      execArgv: [],
      resourceLimits: {maxOldGenerationSizeMb: 96}
    })
    const stop = () => finish(new Error(t('Script cancelado.')))
    const seconds = Number.isInteger(input.timeout) && input.timeout >= 1 && input.timeout <= 120 ? input.timeout : 30
    const timer = setTimeout(() => finish(new Error(t('Se agotó el tiempo de la fase de scripts.'))), seconds * 1000)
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
    worker.once('exit', () => finish(new Error(t('Se interrumpió el script.'))))
    worker.once('message', ({received, ...result}) => {
      for (const [address, text] of received ?? []) jar?.set(text, address)
      finish(null, result)
    })
  })
}
