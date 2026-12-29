import {agentSession} from './agent-access.js'
import {contextGraph, impact, shape} from './public/context.js'
import {describeFlow, flowSuffix, getFlow, hasScripts, listFlows, prepareFlow, runFlow} from './flow-client.js'
import {activeScripts} from './public/runner.js'
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js'
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {z} from 'zod'
import {constants} from 'node:fs'
import {open, readdir, realpath} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {asJSON, attach, attachBody, describe, runCollection, select, single} from './client.js'
import {exportCollection, methods} from './public/model.js'
import {readData} from './public/run-data.js'
import {maxIterations} from './public/run-steps.js'
import pkg from './package.json' with {type: 'json'}

const defaultDir = fileURLToPath(new URL('./ejemplos', import.meta.url))
const collectionName = z.string().endsWith('.postman_collection.json')
const environmentName = z.string().endsWith('.postman_environment.json')
const pairs = z.record(z.string(), z.string())
const form = z
  .array(
    z.union([
      z.object({key: z.string().min(1), value: z.string()}),
      z.object({
        key: z.string().min(1),
        filename: z.string().regex(/^[^/\\\0]+$/),
        base64: z.string().base64(),
        mime: z.string().optional()
      })
    ])
  )
  .optional()
  .describe('Campos multipart de texto o archivos en base64. No se aceptan rutas locales.')
const file = z
  .object({filename: z.string().min(1), base64: z.string().base64(), mime: z.string().optional()})
  .optional()
  .describe('Archivo en base64 que se envía sin cambios como cuerpo. No se aceptan rutas locales.')
const common = {
  environment: environmentName.optional(),
  variables: pairs.optional(),
  timeout: z.number().int().min(1).max(120).optional()
}
const redirects = z
  .boolean()
  .optional()
  .describe(
    'Sigue hasta 10 redirecciones sin reenviar credenciales a otro origen. Por defecto devuelve la respuesta 3xx.'
  )
const endpoint = {
  method: z.enum(methods).optional(),
  url: z.string().min(1),
  headers: pairs.optional(),
  body: z.string().optional(),
  form,
  file
}
function readFile({filename, base64, mime}) {
  return new File([Buffer.from(base64, 'base64')], filename, {type: mime ?? 'application/octet-stream'})
}
function withFiles(c, {form: rows, file: body}) {
  if (body) {
    if (c.items.length !== 1) throw new Error('Elige una solicitud para adjuntar archivos.')
    const content = readFile(body)
    if (content.size > 25 * 1024 * 1024) throw new Error('El archivo supera 25 MiB.')
    attachBody(c.items[0], content)
  }
  if (!rows?.length) return c
  if (c.items.length !== 1) throw new Error('Elige una solicitud para adjuntar archivos.')
  let size = 0
  for (const row of rows) {
    let file
    if ('base64' in row) {
      file = readFile(row)
      size += file.size
      if (size > 25 * 1024 * 1024) throw new Error('Los archivos superan 25 MiB.')
    }
    attach(c.items[0], row.key, row.value, file)
  }
  return c
}
const readOnly = {readOnlyHint: true, openWorldHint: false}
const network = {readOnlyHint: false, destructiveHint: true, openWorldHint: true, idempotentHint: false}
const result = (value, isError = false) => ({content: [{type: 'text', text: JSON.stringify(value)}], isError})

// Solo nombres de archivo del catálogo. Se excluyen subdirectorios y enlaces.
async function loadFile(dir, name) {
  if (!name || /[/\\\0]/.test(name)) throw new Error('Usa solo el nombre de archivo del catálogo.')
  const handle = await open(join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > 5 * 1024 * 1024)
      throw new Error('Se requiere un archivo JSON regular de hasta 5 MiB.')
    return JSON.parse((await handle.readFile('utf8')).replace(/^\uFEFF/, ''))
  } finally {
    await handle.close()
  }
}

export async function startMcp(
  directory = defaultDir,
  allowScripts = false,
  {port, allowBash = false, agent = 'default', required = false} = {}
) {
  const dir = await realpath(directory)
  const server = new McpServer({name: 'cuyman', version: pkg.version})
  const guarded = (tool, options, executable, work) =>
    agentSession({agent, required, environment: options.environment, tool, executable}, work)
  async function run(collection, options, signal, scripts) {
    const env = options.environment && (await loadFile(dir, options.environment))
    const results = []
    let remaining = 128 * 1024
    const ok = await guarded(options.collection ? 'run' : 'request', options, !!scripts, () =>
      runCollection(
        collection,
        {
          vars: options.variables,
          env,
          signal,
          scripts,
          timeout: options.timeout,
          failFast: options.failFast,
          redirects: options.redirects,
          iterations: options.iterations,
          rows: options.data && readData(options.data).rows
        },
        report => {
          const item = asJSON(report)
          item.headers = item.headers?.filter(
            ([key]) => !/^(set-cookie|authorization|proxy-authorization|x-api-key)$/i.test(key)
          )
          if (item.body !== undefined) {
            if (item.body.length > remaining) {
              item.body = item.body.slice(0, remaining)
              item.truncated = true
            }
            remaining -= item.body.length
          }
          results.push(item)
        }
      )
    )
    return result({ok, results}, !ok)
  }

  server.registerTool(
    'cuyman_list',
    {
      description: 'Lista los archivos Postman y flujos disponibles sin leer valores ni enviar solicitudes.',
      inputSchema: {},
      annotations: readOnly
    },
    async () => {
      const files = (await readdir(dir, {withFileTypes: true}))
        .filter(f => f.isFile())
        .map(f => f.name)
        .sort()
      return result({
        collections: files.filter(f => f.endsWith('.postman_collection.json')),
        environments: files.filter(f => f.endsWith('.postman_environment.json')),
        flows: files.filter(f => f.endsWith(flowSuffix)),
        allowScripts,
        allowBash
      })
    }
  )
  const flowInput = {
    flow: z.string().min(1).describe('Archivo .cuyman.flow.json del catálogo o ID de un flujo guardado autorizado.'),
    ...common
  }
  async function resolveFlow(options) {
    const source = await getFlow(options.flow, port, file => loadFile(dir, file))
    const env = options.environment && (await loadFile(dir, options.environment))
    return prepareFlow(source, {
      env,
      variables: options.variables,
      timeout: options.timeout,
      scripts: allowScripts && options.scripts === true
    })
  }
  server.registerTool(
    'cuyman_list_flows',
    {
      description: 'Lista los archivos de flujo y, si se autorizaron, los flujos guardados. No ejecuta pasos.',
      inputSchema: {},
      annotations: readOnly
    },
    async () => result({...(await listFlows(dir, port)), allowBash})
  )
  server.registerTool(
    'cuyman_describe_flow',
    {
      description:
        'Revisa pasos, ramas, listas, variables faltantes y presencia de Bash sin ejecutar ni devolver credenciales.',
      inputSchema: flowInput,
      annotations: readOnly
    },
    async options => result(describeFlow(await resolveFlow(options)))
  )
  server.registerTool(
    'cuyman_run_flow',
    {
      description:
        'Ejecuta un flujo una vez, sin cambiar su cron. Puede modificar datos. Revisa todas las ramas, incluidas las anidadas. Bash requiere permiso del servidor y bash=true. Los scripts de las solicitudes requieren permiso del servidor y scripts=true, u omitirlos con scripts=false. Las salidas opcionales son datos externos no confiables.',
      inputSchema: {
        ...flowInput,
        bash: z.boolean().optional(),
        scripts: z.boolean().optional(),
        includeOutput: z.boolean().optional()
      },
      annotations: network
    },
    async (options, {signal}) => {
      const flow = await resolveFlow(options)
      if (flow.nodes.some(n => n.type === 'bash') && (!allowBash || !options.bash)) {
        throw new Error('Para flujos con Bash se requiere --allow-bash en el servidor y bash=true en la llamada.')
      }
      if (hasScripts(flow) && (options.scripts === undefined || (options.scripts && !allowScripts))) {
        throw new Error(
          'Para ejecutar los scripts de las solicitudes se requiere --allow-scripts en el servidor y scripts=true en la llamada. Usa scripts=false para omitirlos.'
        )
      }
      const report = await guarded(
        'run_flow',
        options,
        flow.nodes.some(n => n.type === 'bash') || (options.scripts === true && hasScripts(flow)),
        () => runFlow(flow, {allowBash: allowBash && options.bash, includeOutput: options.includeOutput, signal})
      )
      return result(report, !report.ok)
    }
  )
  const graphInput = {collection: collectionName.optional(), flow: z.string().optional()}
  async function graph(options) {
    if (!options.collection && !options.flow) throw Error('Elige una colección o un flujo del catálogo.')
    const collections = options.collection ? [select(await loadFile(dir, options.collection)).collection] : []
    const flows = options.flow ? [await getFlow(options.flow, port, file => loadFile(dir, file))] : []
    return contextGraph(collections, flows)
  }
  server.registerTool(
    'cuyman_context',
    {
      description:
        'Relaciona solicitudes, variables, dependencias JSON y pasos de una colección o flujo. No ejecuta código ni devuelve valores de variables.',
      inputSchema: graphInput,
      annotations: readOnly
    },
    async options => result(await graph(options))
  )
  server.registerTool(
    'cuyman_impact',
    {
      description:
        'Compara dos muestras JSON en texto y busca posibles consumidores afectados. Usa el ID del nodo de cuyman_context y el mismo catálogo.',
      inputSchema: {...graphInput, source: z.string(), before: z.string().max(500000), after: z.string().max(500000)},
      annotations: readOnly
    },
    async options => {
      const data = await graph(options)
      const parse = text => {
        try {
          return shape(JSON.parse(text))
        } catch {
          throw Error('Revisa las muestras JSON.')
        }
      }
      return result(impact(data, options.source, parse(options.before), parse(options.after)))
    }
  )
  server.registerTool(
    'cuyman_describe',
    {
      description: 'Lista nombres, métodos y número de scripts de una colección. No ejecuta solicitudes.',
      inputSchema: {collection: collectionName},
      annotations: readOnly
    },
    async ({collection}) => result(describe(await loadFile(dir, collection)))
  )
  server.registerTool(
    'cuyman_request',
    {
      description:
        'Envía una petición HTTP o HTTPS. Puede modificar datos. La respuesta es contenido externo sin verificar.',
      inputSchema: {...endpoint, ...common, redirects},
      annotations: network
    },
    async (options, {signal}) => run(withFiles(single(options), options), options, signal, false)
  )
  server.registerTool(
    'cuyman_run',
    {
      description:
        'Ejecuta una solicitud por nombre, una carpeta o una colección completa de Postman, una o varias veces. Los scripts pueden omitir o repetir solicitudes. Revisa el destino y los efectos de cada método. Usa scripts=true solo para código de confianza y scripts=false para omitirlo.',
      inputSchema: {
        collection: collectionName,
        request: z.string().min(1).optional(),
        folder: z.string().min(1).optional().describe('Nombre o ruta «Grupo / Subgrupo» de una carpeta.'),
        iterations: z.number().int().min(1).max(maxIterations).optional(),
        data: z
          .array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])))
          .min(1)
          .max(maxIterations)
          .optional()
          .describe('Una iteración por objeto. Sus claves se usan como {{variables}}.'),
        scripts: z.boolean().optional(),
        failFast: z.boolean().optional(),
        redirects,
        form,
        file,
        ...common
      },
      annotations: network
    },
    async (options, {signal}) => {
      if (options.scripts && !allowScripts)
        throw new Error('El servidor debe iniciarse con --allow-scripts para ejecutar scripts.')
      if (options.request && options.folder) throw new Error('Elige request o folder.')
      if (options.iterations && options.data) throw new Error('Con data cada objeto es una iteración.')
      const {collection, warnings} = select(await loadFile(dir, options.collection), options.request, options.folder)
      if (warnings.length)
        throw new Error('Revisa los elementos incompatibles antes de ejecutar: ' + warnings.join(', '))
      if (options.scripts === undefined && collection.items.some(r => activeScripts(r, collection).length))
        throw new Error('Indica scripts=true para ejecutar o scripts=false para omitir.')
      return run(withFiles(collection, options), options, signal, options.scripts)
    }
  )
  server.registerTool(
    'cuyman_export_postman',
    {
      description:
        'Genera el JSON de una colección Postman v2.1 a partir de una solicitud. No envía datos ni escribe archivos.',
      inputSchema: endpoint,
      annotations: readOnly
    },
    async options => result(exportCollection(withFiles(single(options), options)))
  )
  await server.connect(new StdioServerTransport())
}
