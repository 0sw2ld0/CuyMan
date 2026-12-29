#!/usr/bin/env node
import {parseArgs, stripVTControlCharacters} from 'node:util'
import {basename, resolve} from 'node:path'
import {readFile, stat, writeFile} from 'node:fs/promises'
import {startServer} from './server.js'
import {exportCollection} from './public/model.js'
import {single, select, describe, runCollection, asJSON, attach, attachBody} from './client.js'
import {networkFlags, useFlags} from './network.js'
import {readData} from './public/run-data.js'
import {junit} from './public/run-report.js'
import {checkPlan} from './public/run-steps.js'

import {
  describeFlow,
  flowPort,
  flowSuffix,
  getFlow,
  hasScripts,
  listFlows,
  prepareFlow,
  runFlow
} from './flow-client.js'

const usage = `CuyMan · Cliente HTTP, flujos y colecciones Postman

  cuyman [request] [MÉTODO] URL [opciones]
  cuyman list colección.json
  cuyman run colección.json [-r nombre | --folder carpeta] [-e entorno.json] [--scripts]
             [--iterations 3 | --iteration-data datos.csv] [--delay-ms 0] [--junit informe.xml]
  cuyman flow list [--dir directorio] [--port 4177] [--json]
  cuyman flow describe ID|NOMBRE|archivo.cuyman.flow.json
  cuyman flow run ID|NOMBRE|archivo.cuyman.flow.json [--var K=V] [--scripts | --skip-scripts] [--json]
  cuyman flow load ID|NOMBRE|archivo.cuyman.flow.json [-e entorno.json] [--var K=V]
              [--users 3] [--iterations 5] [--pause-ms 250] [--p95-ms 1000] [--confirm] [--allow-bash]
              [--scripts | --skip-scripts]
  cuyman export [MÉTODO] URL [opciones] > colección.postman_collection.json
  cuyman serve [--port 4177] [--open]
  cuyman background install|status|uninstall
  cuyman load colección.json -r nombre [-e entorno.json] [--users 3] [--iterations 5]
              [--pause-ms 250] [--p95-ms 1000] [--confirm]
  cuyman generate-tests openapi.yaml [--status 404] > pruebas.postman_collection.json
  cuyman discover carpeta [--base-url URL] > colección.postman_collection.json
  cuyman mcp [--agent nombre] [--require-policy] [--dir directorio] [--allow-scripts] [--saved-flows] [--allow-bash]

  -X, --method MÉTODO      Método HTTP
  -H, --header "K: V"      Cabecera, se puede repetir
  -d, --data TEXTO         Cuerpo JSON o de texto
  -F, --form K=V           Campo multipart, usa K=@ruta para archivos
      --body-file ARCHIVO  Enviar el archivo sin cambios como cuerpo
  -e, --env ARCHIVO        Entorno de Postman
      --var K=V            Variable, tiene prioridad sobre el entorno
  -r, --request NOMBRE     Ejecutar solo esta solicitud, por nombre o con su ruta
      --folder CARPETA     Ejecutar solo esta carpeta, por nombre o con su ruta
      --iterations N       Repetir la colección, de 1 a 1000 veces
      --iteration-data F   CSV o JSON: cada fila es una iteración y sus columnas, variables
      --delay-ms N         Pausa entre solicitudes de la colección
      --junit ARCHIVO      Guardar el resultado como informe JUnit para CI
      --pre ARCHIVO.js     Script previo de una solicitud individual
      --test ARCHIVO.js    Script posterior de una solicitud individual
      --scripts            Ejecutar scripts de confianza (pueden repetir solicitudes)
      --skip-scripts       Ejecutar la colección o el flujo omitiendo sus scripts
      --timeout SEGUNDOS   De 1 a 120 por fase (30 por defecto)
      --fail-fast          Detener la colección al primer fallo
  -L, --location           Seguir redirecciones (10 como máximo)
      --no-cookies         No conservar cookies entre las solicitudes de la ejecución
  -k, --insecure           Aceptar cualquier certificado HTTPS, solo para pruebas
      --cacert ARCHIVO     Autoridad de certificación adicional en PEM
      --cert ARCHIVO       Certificado de cliente en PEM, .p12 o .pfx
      --key ARCHIVO        Clave del certificado PEM, si está en otro archivo
      --proxy URL|system   Proxy HTTP, o el del sistema y sus variables HTTPS_PROXY y NO_PROXY
  -i, --include            Incluir estado y cabeceras en la salida individual
      --json               Informe estructurado para automatizaciones
      --allow-bash         Permitir Bash en flujos revisados (independiente de scripts)
      --outputs            Incluir salidas de los pasos del flujo, pueden ser sensibles
      --saved-flows        Permitir al servidor MCP leer flujos guardados (--port 4177)
  -h, --help               Mostrar esta ayuda
  -v, --version            Mostrar versión

La frase de paso del certificado se lee de CUYMAN_CERT_PASSPHRASE.
Las opciones de red también valen para flow, load y mcp.
Salidas: 0 éxito, 1 fallo HTTP, de red o de prueba, 2 configuración inválida.`
const str = {type: 'string'},
  bool = {type: 'boolean'}
const many = {...str, multiple: true, default: []}
const options = {
  method: {...str, short: 'X'},
  header: {...many, short: 'H'},
  data: {...str, short: 'd'},
  form: {...many, short: 'F'},
  'body-file': str,
  env: {...str, short: 'e'},
  var: many,
  request: {...str, short: 'r'},
  folder: str,
  iterations: str,
  'iteration-data': str,
  'delay-ms': str,
  junit: str,
  pre: str,
  test: str,
  scripts: bool,
  'skip-scripts': bool,
  timeout: str,
  'fail-fast': bool,
  location: {...bool, short: 'L'},
  'no-cookies': bool,
  ...networkFlags,
  include: {...bool, short: 'i'},
  json: bool,
  'base-url': str,
  agent: str,
  'require-policy': bool,
  port: str,
  open: bool,
  help: {...bool, short: 'h'},
  version: {...bool, short: 'v'},
  dir: str,
  'allow-scripts': bool,
  'allow-bash': bool,
  'saved-flows': bool,
  outputs: bool
}
const runFlags = ['folder', 'iterations', 'iteration-data', 'delay-ms', 'junit']
// eslint-disable-next-line no-control-regex -- Sustituye a propósito los caracteres de control de la terminal.
const clean = value => stripVTControlCharacters(String(value)).replace(/[\x00-\x1f\x7f]/g, ' ')
const json = value => console.log(JSON.stringify(value, null, 2))
const load = async path => JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''))

function split(text, sep) {
  const i = text.indexOf(sep)
  if (i < 1 || !text.slice(0, i).trim()) throw new Error('Se esperaba una clave seguida de «' + sep + '».')
  return [text.slice(0, i).trim(), text.slice(i + 1)]
}

const maxFiles = 25 * 1024 * 1024
async function regularFile(path) {
  const info = await stat(path)
  if (!info.isFile()) throw new Error('Selecciona un archivo regular.')
  return info.size
}
async function setBody(r, path, exporting) {
  if (!exporting && (await regularFile(path)) > maxFiles) throw new Error('El archivo supera 25 MiB.')
  attachBody(r, new File(exporting ? [] : [await readFile(path)], basename(path), {type: 'application/octet-stream'}))
}
async function setForm(r, forms, exporting) {
  let total = 0
  for (const field of forms) {
    const [key, value] = split(field, '=')
    if (!value.startsWith('@')) {
      attach(r, key, value)
      continue
    }
    const path = value.slice(1)
    if (!path) throw new Error('Falta la ruta del archivo.')
    if (!exporting) {
      total += await regularFile(path)
      if (total > maxFiles) throw new Error('Los archivos superan 25 MiB.')
    }
    const file = new File(exporting ? [] : [await readFile(path)], basename(path), {type: 'application/octet-stream'})
    attach(r, key, null, file)
  }
}

function printReport(report, v) {
  if (v.collection || !report.ok || report.skipped) {
    console.error(
      clean(
        [
          report.iteration && '[' + report.iteration + ']',
          report.skipped && report.ok ? '– Omitida' : report.ok ? '✓' : '✕',
          report.method,
          report.name,
          report.status,
          report.error
        ]
          .filter(Boolean)
          .join(' ')
      )
    )
  }
  if (!v.collection && report.data !== undefined) {
    if (v.include) {
      console.log(clean(report.status + ' ' + report.reason))
      for (const [key, value] of report.headers) console.log(clean(key + ': ' + value))
      console.log()
    }
    const bytes = Buffer.from(report.data, 'base64')
    if (process.stdout.isTTY) console.log(stripVTControlCharacters(bytes.toString('utf8')))
    else process.stdout.write(bytes)
  }
  for (const t of report.tests)
    console.error(clean([t.skipped ? '–' : t.ok ? '✓' : '✕', t.name, t.error].filter(Boolean).join(' ')))
  for (const log of report.logs) console.error(clean(log))
}

async function flowCommand(args, v) {
  const [action, ref] = args
  if (
    v.method ||
    v.header.length ||
    v.form.length ||
    v['body-file'] ||
    v.data !== undefined ||
    v.pre ||
    v.test ||
    v.request ||
    v['fail-fast'] ||
    v.location ||
    v['no-cookies'] ||
    v.include ||
    v.open ||
    v['allow-scripts'] ||
    v['saved-flows']
  ) {
    throw new Error('Opción no válida para flujos. Consulta cuyman --help.')
  }
  const port = flowPort(v.port)
  if (action === 'list' && args.length === 1) {
    const items = await listFlows(v.dir ?? '.', port)
    if (v.json) return json(items)
    for (const f of items.saved)
      console.log(clean(`${f.id}  ${f.name} · ${f.steps} pasos${f.hasBash ? ' · Bash' : ''}`))
    for (const file of items.files) console.log(clean(file))
    if (!items.saved.length && !items.files.length)
      console.log('Sin flujos guardados ni archivos en el directorio indicado.')
    return
  }
  if (!['run', 'describe'].includes(action) || args.length !== 2 || !ref) {
    throw new Error('Usa cuyman flow list o cuyman flow describe|run ID|NOMBRE|archivo.cuyman.flow.json.')
  }
  const source = await getFlow(ref, port, file => load(resolve(v.dir ?? '.', file)))
  if (v.scripts && v['skip-scripts']) throw new Error('Elige --scripts o --skip-scripts.')
  if (action === 'run' && hasScripts(source) && !v.scripts && !v['skip-scripts'])
    throw new Error('Las solicitudes del flujo tienen scripts. Revísalos y elige --scripts o --skip-scripts.')
  const flow = prepareFlow(source, {
    scripts: v.scripts ? true : v['skip-scripts'] ? false : undefined,
    env: v.env ? await load(v.env) : undefined,
    variables: Object.fromEntries(v.var.map(s => split(s, '='))),
    timeout: v.timeout === undefined ? undefined : Number(v.timeout)
  })
  if (action === 'describe') {
    const info = describeFlow(flow)
    if (v.json) return json(info)
    console.log(clean(info.name + ' · Inicio ' + info.entry))
    for (const step of info.steps) {
      const type = {bash: 'Bash', http: step.method, parallel: 'Paralelo', join: 'Unión', condition: 'Condición'}[
        step.type
      ]
      const ports =
        step.branches ??
        (step.mode === 'route' ? {Sí: step.success, No: step.error} : {Éxito: step.success, Error: step.error})
      const paths = Object.entries(ports)
        .map(([label, id]) => label + ' → ' + (id || 'Fin'))
        .join(' · ')
      console.log(
        clean(`${step.id}  ${type}${step.concurrency ? ' ×' + step.concurrency : ''}  ${step.name} · ${paths}`)
      )
    }
    if (info.missing.length) console.log(clean('Faltan variables · ' + info.missing.join(', ')))
    return
  }
  const controller = new AbortController()
  const stop = () => controller.abort()
  process.once('SIGINT', stop)
  try {
    const report = await runFlow(flow, {
      allowBash: v['allow-bash'],
      includeOutput: v.outputs,
      signal: controller.signal
    })
    if (v.json) json(report)
    else {
      for (const row of report.results) {
        console.log(
          clean(
            [
              row.state,
              row.type === 'http'
                ? row.method
                : {bash: 'Bash', parallel: 'Paralelo', join: 'Unión', condition: 'Condición'}[row.type],
              row.name,
              row.iteration && row.iteration + '/' + row.total,
              row.status,
              row.ms + ' ms',
              row.error
            ]
              .filter(v => v !== undefined && v !== null)
              .join('  ')
          )
        )
        if (row.output !== undefined) json(row.output)
      }
      if (report.omitted) console.log('Resultados omitidos · ' + report.omitted)
      console.log(clean(report.name + ' · ' + report.state + ' · ' + report.ms + ' ms'))
    }
    process.exitCode = report.state === 'cancelled' ? 130 : report.ok ? 0 : 1
  } finally {
    process.removeListener('SIGINT', stop)
  }
}

async function main() {
  const flowLoad = process.argv[2] === 'flow' && process.argv[3] === 'load'
  if (flowLoad || ['load', 'generate-tests'].includes(process.argv[2])) {
    const {loadCommand, generateCommand} = await import('./testing-cli.js')
    const args = process.argv.slice(flowLoad ? 4 : 3)
    if (args.includes('--help') || args.includes('-h')) return console.log(usage)
    return process.argv[2] === 'generate-tests' ? generateCommand(args) : loadCommand(args, {flowLoad})
  }
  const {values: v, positionals: args} = parseArgs({options, allowPositionals: true})
  if (v.version) return console.log((await load(new URL('package.json', import.meta.url))).version)
  if (v.help || !args.length || args[0] === 'help') return console.log(usage)
  if (args[0] !== 'mcp' && (v.agent !== undefined || v['require-policy']))
    throw Error('Las opciones de agente requieren el comando mcp.')
  if (args[0] === 'discover') {
    if (args.length !== 2) throw Error('Uso: cuyman discover carpeta [--base-url URL]')
    const {scanProject} = await import('./agent-tools.js')
    const {collection, warnings} = await scanProject(args[1], v['base-url'] ?? 'http://127.0.0.1:8080')
    for (const warning of warnings) console.error(stripVTControlCharacters(warning))
    return json(collection)
  }
  const command = ['serve', 'mcp', 'list', 'run', 'export', 'request', 'background', 'flow'].includes(args[0])
    ? args.shift()
    : 'request'
  if (Object.keys(networkFlags).some(name => v[name] !== undefined)) {
    if (!['request', 'run', 'flow', 'mcp'].includes(command))
      throw new Error('Las opciones de red requieren un comando que envíe solicitudes.')
    useFlags(v)
  }
  if (command === 'flow') return flowCommand(args, v)
  if (['list', 'run'].includes(command) && args[0]?.endsWith(flowSuffix)) {
    return flowCommand([command === 'list' ? 'describe' : 'run', ...args], v)
  }
  if (command !== 'mcp' && (v['allow-bash'] || v['saved-flows'] || v.outputs))
    throw new Error('Estas opciones requieren un flujo o el servidor MCP.')
  if (command === 'background') {
    const {background} = await import('./background.js')
    return background(...args)
  }
  if (command === 'mcp') {
    if (args.length)
      throw new Error('Uso: cuyman mcp [--dir directorio] [--allow-scripts] [--saved-flows] [--allow-bash]')
    const {startMcp} = await import('./mcp.js')
    if (v.port && !v['saved-flows']) throw new Error('Para elegir el puerto de flujos usa --saved-flows.')
    return startMcp(v.dir, !!v['allow-scripts'], {
      agent: v.agent,
      required: !!v['require-policy'],
      port: v['saved-flows'] ? flowPort(v.port) : undefined,
      allowBash: !!v['allow-bash']
    })
  }
  if (command === 'serve') {
    if (args.length) throw new Error('Uso: cuyman serve [--port 4177] [--open]')
    return startServer(v.port === undefined ? undefined : Number(v.port), v.open)
  }
  if (v.port || v.open) throw new Error('Usa --port y --open con cuyman serve.')
  if (command !== 'run' && runFlags.some(name => v[name] !== undefined))
    throw new Error('--' + runFlags.join(', --') + ' son para cuyman run.')
  if (v.scripts && v['skip-scripts']) throw new Error('Elige --scripts o --skip-scripts.')
  const exporting = command === 'export'
  v.collection = command === 'run' || command === 'list'
  let c
  const headers = Object.fromEntries(
    v.header.map(h => {
      const [key, value] = split(h, ':')
      return [key, value.trim()]
    })
  )
  if (v.collection) {
    if (args.length !== 1) throw new Error('Indica un archivo de colección Postman.')
    if (v.method || v.pre || v.test || v.data !== undefined)
      throw new Error('-X, -d, --pre y --test son para solicitudes individuales.')
    const doc = await load(args[0])
    if (command === 'list') {
      const list = describe(doc)
      if (v.json) return json(list)
      for (const row of list.items) console.log(clean(row.method + '  ' + row.name + '  (' + row.scripts + ' scripts)'))
      return
    }
    if (v.request && v.folder) throw new Error('Elige -r o --folder.')
    const {collection, warnings} = select(doc, v.request, v.folder)
    c = collection
    for (const warning of warnings) console.error('Se omite ' + clean(warning))
    if (c.items.length > 1 && (v.form.length || v['body-file'] || v.header.length))
      throw new Error('Para aplicar -F, --body-file o -H selecciona una solicitud con -r.')
    for (const [key, value] of Object.entries(headers)) {
      const r = c.items[0]
      r.headers = r.headers.filter(row => row.key.toLowerCase() !== key.toLowerCase())
      r.headers.push({key, value, enabled: true})
    }
  } else {
    if (v.request) throw new Error('Usa -r con cuyman run.')
    const method =
      v.method ??
      (args.length === 2 ? args.shift() : v.data !== undefined || v.form.length || v['body-file'] ? 'POST' : 'GET')
    if (args.length !== 1) throw new Error('Uso: cuyman [MÉTODO] URL')
    c = single({
      method,
      url: args[0],
      headers,
      body: v.data,
      pre: v.pre && (await readFile(v.pre, 'utf8')),
      test: v.test && (await readFile(v.test, 'utf8'))
    })
  }
  if (v.form.length) await setForm(c.items[0], v.form, exporting)
  if (v['body-file']) await setBody(c.items[0], v['body-file'], exporting)
  if (exporting) return json(exportCollection(c))
  if (v.iterations && v['iteration-data']) throw new Error('Con --iteration-data cada fila es una iteración.')
  const {rows} = v['iteration-data'] ? readData(await readFile(v['iteration-data'], 'utf8')) : {}
  const repeat = {rows, iterations: rows?.length ?? Number(v.iterations ?? 1), delay: Number(v['delay-ms'] ?? 0)}
  checkPlan(repeat)
  const env = v.env ? await load(v.env) : undefined
  const vars = Object.fromEntries(v.var.map(s => split(s, '=')))
  const scripts = v['skip-scripts'] ? false : v.collection ? v.scripts : true
  const controller = new AbortController()
  const stop = () => controller.abort()
  process.once('SIGINT', stop)
  const reports = []
  try {
    const ok = await runCollection(
      c,
      {
        scripts,
        env,
        vars,
        timeout: Number(v.timeout ?? 30),
        signal: controller.signal,
        failFast: v['fail-fast'],
        redirects: v.location,
        cookies: !v['no-cookies'],
        ...repeat
      },
      report => {
        if (v.json || v.junit) reports.push(asJSON(report))
        if (!v.json) printReport(report, v)
      }
    )
    if (v.junit) await writeFile(v.junit, junit(c.name, reports))
    if (v.json) json(v.collection ? {ok, results: reports} : reports[0])
    process.exitCode = ok ? 0 : 1
  } finally {
    process.removeListener('SIGINT', stop)
  }
}

main().catch(error => {
  if (process.argv.includes('--json') && process.argv[2] !== 'mcp') json({ok: false, error: error.message})
  else console.error('CuyMan · ' + clean(error.message))
  process.exitCode = error.name === 'AbortError' ? 130 : 2
})
