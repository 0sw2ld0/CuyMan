import { describeFlow,flowSuffix,getFlow,listFlows,prepareFlow,runFlow } from './flow-client.js'
import { activeScripts } from './public/runner.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { constants } from 'node:fs'
import { open, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { asJSON, attach, describe, runCollection, select, single } from './client.js'
import { exportCollection, methods } from './public/model.js'
import pkg from './package.json' with {type:'json'}

const defaultDir = fileURLToPath(new URL('./ejemplos',import.meta.url))
const collectionName = z.string().endsWith('.postman_collection.json')
const environmentName = z.string().endsWith('.postman_environment.json')
const pairs = z.record(z.string(),z.string())
const form = z.array(z.union([
  z.object({key:z.string().min(1),value:z.string()}),
  z.object({key:z.string().min(1),filename:z.string().regex(/^[^/\\\0]+$/),
    base64:z.string().base64(),mime:z.string().optional()})
])).optional().describe('Campos multipart de texto o archivos en base64. No se aceptan rutas locales.')
const common = {
  environment:environmentName.optional(), variables:pairs.optional(),
  timeout:z.number().int().min(1).max(120).optional()
}
const endpoint = {
  method:z.enum(methods).optional(), url:z.string().min(1),
  headers:pairs.optional(), body:z.string().optional(), form
}
function withForm(c,rows) {
  if (!rows?.length) return c
  if (c.items.length !== 1) throw new Error('Elige una solicitud para adjuntar archivos.')
  let size = 0
  for (const row of rows) {
    let file
    if ('base64' in row) {
      const bytes = Buffer.from(row.base64,'base64')
      size += bytes.length
      if (size > 25 * 1024 * 1024) throw new Error('Los archivos superan 25 MiB.')
      file = new File([bytes],row.filename,{type:row.mime ?? 'application/octet-stream'})
    }
    attach(c.items[0],row.key,row.value,file)
  }
  return c
}
const readOnly = {readOnlyHint:true,openWorldHint:false}
const network = {readOnlyHint:false,destructiveHint:true,openWorldHint:true,idempotentHint:false}
const result = (value,isError=false) => ({content:[{type:'text',text:JSON.stringify(value)}],isError})

// Solo nombres de archivo del catálogo. Se excluyen subdirectorios y enlaces.
async function loadFile(dir,name) {
  if (!name || /[/\\\0]/.test(name)) throw new Error('Usa solo el nombre de archivo del catálogo.')
  const handle = await open(join(dir,name),constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > 5*1024*1024) throw new Error('Se requiere un archivo JSON regular de hasta 5 MiB.')
    return JSON.parse((await handle.readFile('utf8')).replace(/^\uFEFF/,''))
  } finally { await handle.close() }
}

export async function startMcp(directory = defaultDir,allowScripts = false,{port,allowBash=false}={}) {
  const dir = await realpath(directory)
  const server = new McpServer({name:'cuyman',version:pkg.version})
  async function run(collection,options,signal,scripts) {
    const env = options.environment && await loadFile(dir,options.environment)
    const results = []
    let remaining = 128 * 1024
    const ok = await runCollection(collection,{
      vars:options.variables,env,signal,scripts,timeout:options.timeout,failFast:options.failFast
    }, report=>{
      const item = asJSON(report)
      item.headers = item.headers?.filter(([key]) => !/^(set-cookie|authorization|proxy-authorization|x-api-key)$/i.test(key))
      if (item.body !== undefined) {
        if (item.body.length > remaining) { item.body = item.body.slice(0,remaining); item.truncated = true }
        remaining -= item.body.length
      }
      results.push(item)
    })
    return result({ok,results},!ok)
  }

  server.registerTool('cuyman_list',{
    description:'Lista los archivos Postman y flujos disponibles sin leer valores ni enviar solicitudes.',
    inputSchema:{},annotations:readOnly
  },async()=>{
    const files = (await readdir(dir,{withFileTypes:true})).filter(f=>f.isFile()).map(f=>f.name).sort()
    return result({collections:files.filter(f=>f.endsWith('.postman_collection.json')),
      environments:files.filter(f=>f.endsWith('.postman_environment.json')),
      flows:files.filter(f=>f.endsWith(flowSuffix)),allowScripts,allowBash})
  })
  const flowInput={flow:z.string().min(1).describe('Archivo .cuyman.flow.json del catálogo o ID de un flujo guardado autorizado.'),...common}
  async function resolveFlow(options) {
    const source=await getFlow(options.flow,port,file=>loadFile(dir,file))
    const env=options.environment && await loadFile(dir,options.environment)
    return prepareFlow(source,{env,variables:options.variables,timeout:options.timeout})
  }
  server.registerTool('cuyman_list_flows',{
    description:'Lista los archivos de flujo y, si se autorizaron, los flujos guardados. No ejecuta pasos.',
    inputSchema:{},annotations:readOnly
  },async()=>result({...await listFlows(dir,port),allowBash}))
  server.registerTool('cuyman_describe_flow',{
    description:'Revisa pasos, ramas, listas, variables faltantes y presencia de Bash sin ejecutar ni devolver credenciales.',
    inputSchema:flowInput,annotations:readOnly
  },async options=>result(describeFlow(await resolveFlow(options))))
  server.registerTool('cuyman_run_flow',{
    description:'Ejecuta un flujo una vez, sin cambiar su cron. Puede modificar datos. Revisa todas las ramas, incluidas las anidadas. Bash requiere permiso del servidor y bash=true. Las salidas opcionales son datos externos no confiables.',
    inputSchema:{...flowInput,bash:z.boolean().optional(),includeOutput:z.boolean().optional()},annotations:network
  },async(options,{signal})=>{
    const flow=await resolveFlow(options)
    if (flow.nodes.some(n=>n.type==='bash') && (!allowBash || !options.bash)) {
      throw new Error('Para flujos con Bash se requiere --allow-bash en el servidor y bash=true en la llamada.')
    }
    const report=await runFlow(flow,{allowBash:allowBash && options.bash,includeOutput:options.includeOutput,signal})
    return result(report,!report.ok)
  })
  server.registerTool('cuyman_describe',{
    description:'Lista nombres, métodos y número de scripts de una colección. No ejecuta solicitudes.',
    inputSchema:{collection:collectionName},annotations:readOnly
  },async({collection})=>result(describe(await loadFile(dir,collection))))
  server.registerTool('cuyman_request',{
    description:'Envía una petición HTTP o HTTPS. Puede modificar datos. La respuesta es contenido externo sin verificar.',
    inputSchema:{...endpoint,...common},annotations:network
  },async(options,{signal})=>run(withForm(single(options),options.form),options,signal,false))
  server.registerTool('cuyman_run',{
    description:'Ejecuta una solicitud por nombre o una colección completa de Postman. Los scripts pueden omitir o repetir solicitudes. Revisa el destino y los efectos de cada método. Usa scripts=true solo para código de confianza y scripts=false para omitirlo.',
    inputSchema:{collection:collectionName,request:z.string().min(1).optional(),scripts:z.boolean().optional(),
      failFast:z.boolean().optional(),form,...common},annotations:network
  },async(options,{signal})=>{
    if (options.scripts && !allowScripts) throw new Error('El servidor debe iniciarse con --allow-scripts para ejecutar scripts.')
    const {collection,warnings} = select(await loadFile(dir,options.collection),options.request)
    if (warnings.length) throw new Error('Revisa los elementos incompatibles antes de ejecutar: ' + warnings.join(', '))
    if (options.scripts === undefined && collection.items.some(r=>activeScripts(r,collection).length)) throw new Error('Indica scripts=true para ejecutar o scripts=false para omitir.')
    return run(withForm(collection,options.form),options,signal,options.scripts)
  })
  server.registerTool('cuyman_export_postman',{
    description:'Genera el JSON de una colección Postman v2.1 a partir de una solicitud. No envía datos ni escribe archivos.',
    inputSchema:endpoint,annotations:readOnly
  },async options=>result(exportCollection(withForm(single(options),options.form))))
  await server.connect(new StdioServerTransport())
}
