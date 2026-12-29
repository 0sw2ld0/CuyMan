import {maxRequests} from './public/load-plan.js'
import {resolve} from 'node:path'
import {flowPort, getFlow, hasScripts, prepareFlow} from './flow-client.js'
import {runFlowLoad, validateFlowLoad} from './flow-load.js'
import {parseArgs} from 'node:util'
import {readFile, stat} from 'node:fs/promises'
import {openApi} from './openapi.js'
import {select} from './client.js'
import {withAuth} from './public/auth.js'
import {exportCollection, importEnv, prepare, pair} from './public/model.js'
import {runLoad, validateLoad} from './load-runner.js'
import {networkFlags, useFlags} from './network.js'
import {generateTests, appendTests} from './public/generate-tests.js'

const str = {type: 'string'}
async function document(path) {
  if ((await stat(path)).size > 5 * 1024 * 1024) throw Error('El archivo supera 5 MiB.')
  return (await readFile(path, 'utf8')).replace(/^\uFEFF/, '')
}
function parse(args, options) {
  const {values, positionals} = parseArgs({args, options, allowPositionals: true})
  if (positionals.length !== 1) throw Error('Indica un archivo. Consulta cuyman --help.')
  return {file: positionals[0], values}
}

export async function generateCommand(args) {
  const {file, values} = parse(args, {status: str})
  const {collection, warnings} = openApi(await document(file))
  for (const warning of warnings) console.error(warning)
  collection.items = collection.items.filter(r => {
    const found = r.responseCases?.find(c =>
      values.status === undefined ? c.status >= 200 && c.status < 300 : c.status === Number(values.status)
    )
    if (!found) return false
    appendTests(r.events, generateTests({...found, contentType: found.json}))
    return true
  })
  if (!collection.items.length) throw Error('No hay respuestas para el estado elegido en el contrato.')
  console.log(JSON.stringify(exportCollection(collection), null, 2))
}

async function loadRequest(file, v, env, variables, input) {
  if (!v.request) throw Error('Selecciona una solicitud con -r.')
  const {collection, warnings} = select(JSON.parse(await document(file)), v.request)
  if (warnings.length) throw Error('Revisa la colección antes de medirla.')
  const vars = [...collection.vars, ...(env ? importEnv(env).vars : []), ...variables.map(([k, val]) => pair(k, val))]
  const payload = prepare(withAuth(collection.items[0], collection), {vars}, Number(v.timeout ?? 30))
  const plan = validateLoad(payload, input)
  const address = new URL(payload.url)
  console.error(payload.method, address.origin + address.pathname, '·', plan.total, 'envíos sin scripts')
  return signal => runLoad(payload, plan, {signal})
}

async function loadCanvas(file, v, env, variables, input) {
  const source = await getFlow(file, flowPort(v.port), async path =>
    JSON.parse(await document(resolve(v.dir ?? '.', path)))
  )
  if (hasScripts(source) && !!v.scripts === !!v['skip-scripts'])
    throw Error('Las solicitudes del flujo tienen scripts. Revísalos y elige --scripts o --skip-scripts.')
  const flow = prepareFlow(source, {
    scripts: v.scripts ? true : v['skip-scripts'] ? false : undefined,
    env,
    variables: Object.fromEntries(variables),
    timeout: v.timeout === undefined ? undefined : Number(v.timeout)
  })
  const allowBash = v['allow-bash'] === true
  if (!allowBash && flow.nodes.some(n => n.type === 'bash'))
    throw Error('Revisa todos los comandos Bash antes de autorizar su repetición con --allow-bash.')
  const plan = validateFlowLoad(flow, input, {allowBash})
  console.error(plan.total, 'ejecuciones de', flow.nodes.length, 'pasos · máximo de', maxRequests, 'intentos en total')
  return signal => runFlowLoad(flow, plan, {signal, allowBash})
}

export async function loadCommand(args, {flowLoad = false} = {}) {
  const {file, values: v} = parse(args, {
    ...(flowLoad
      ? {
          port: str,
          dir: str,
          'allow-bash': {type: 'boolean'},
          scripts: {type: 'boolean'},
          'skip-scripts': {type: 'boolean'}
        }
      : {request: {...str, short: 'r'}}),
    env: {...str, short: 'e'},
    var: {...str, multiple: true, default: []},
    confirm: {type: 'boolean'},
    users: str,
    iterations: str,
    'pause-ms': str,
    'p95-ms': str,
    timeout: str,
    ...networkFlags
  })
  useFlags(v)
  const env = v.env ? JSON.parse(await document(v.env)) : undefined
  const variables = v.var.map(entry => {
    const i = entry.indexOf('=')
    if (i < 1) throw Error('Usa --var NOMBRE=VALOR.')
    return [entry.slice(0, i), entry.slice(i + 1)]
  })
  const number = value => (value === undefined ? undefined : Number(value))
  const prepareLoad = flowLoad ? loadCanvas : loadRequest
  const run = await prepareLoad(file, v, env, variables, {
    users: number(v.users),
    iterations: number(v.iterations),
    pauseMs: number(v['pause-ms']),
    thresholdMs: number(v['p95-ms'])
  })
  if (!v.confirm) throw Error('Vista previa sin envíos. Usa --confirm solo con autorización para realizar la prueba.')
  const controller = new AbortController()
  const stop = () => controller.abort()
  process.once('SIGINT', stop)
  try {
    const report = await run(controller.signal)
    console.log(JSON.stringify(report, null, 2))
    process.exitCode = report.state === 'cancelled' ? 130 : report.ok ? 0 : 1
  } finally {
    process.removeListener('SIGINT', stop)
  }
}
