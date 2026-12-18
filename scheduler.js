import http from 'node:http'
import { chmodSync, existsSync, mkdirSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readBody } from './http.js'
import { workflows } from './workflows.js'

export const label='com.cuycoders.cuyman.cron'
export const plist=join(homedir(),'Library','LaunchAgents',label+'.plist')
export const dataDir=join(homedir(),'.cuyman')
export const ports=[4177,4178]
const socketPath=dir=>join(dir,'cron.sock')

export async function readFlowCommand(req) {
  // Los JSON corregidos pueden ocupar hasta el tamaño de un lote de fallidos.
  const bytes=await readBody(req,25*1024*1024)
  const command=JSON.parse(bytes)
  if (bytes.length>2*1024*1024 && !['retry','previewFrom','runFrom'].includes(command.action)) throw new Error('Se excedió el límite de 2 MiB.')
  return command
}

export function connectScheduler(port,dir=dataDir) {
  return {
    close() {}, // Cerrar una interfaz no debe detener los trabajos de launchd.
    handle(command) {
      return new Promise((resolve,reject)=>{
        const req=http.request({socketPath:socketPath(dir),method:'POST',path:'/'+port,agent:false},async res=>{
          try {
            const data=JSON.parse(await readBody(res,64*1024*1024))
            if (data.error) throw new Error(data.error)
            resolve(data)
          } catch (error) { reject(error) }
        })
        req.setTimeout(10000,()=>req.destroy(new Error('Sin respuesta del agente.')))
        req.on('error',()=>reject(new Error('Agente sin conexión. Revisa cuyman background status.')))
        req.end(JSON.stringify(command))
      })
    }
  }
}

export function schedulerFor(port,options) {
  // Si launchd administra este puerto, nunca iniciar un segundo cron local.
  if (!options && process.platform==='darwin' && ports.includes(port) && existsSync(plist)) return connectScheduler(port)
  return workflows({port,...options})
}

export function startAgent(dir=dataDir) {
  mkdirSync(dir,{recursive:true,mode:0o700})
  const socket=socketPath(dir)
  const schedulers=new Map()
  const server=http.createServer(async(req,res)=>{
    try {
      const port=Number(req.url.slice(1))
      if (req.method!=='POST' || !ports.includes(port)) throw new Error('Canal desconocido.')
      const command=await readFlowCommand(req)
      res.end(JSON.stringify({...schedulers.get(port).handle(command),background:true}))
    } catch(error) { res.end(JSON.stringify({error:error.message})) }
  })
  // launchd mantiene una sola instancia y puede dejar el socket tras una caída.
  if (existsSync(socket)) unlinkSync(socket)
  server.listen(socket,()=>{
    chmodSync(socket,0o600)
    for (const port of ports) schedulers.set(port,workflows({dir,port}))
  })
  server.stop=()=>{
    for (const scheduler of schedulers.values()) scheduler.close()
    server.close()
    server.closeAllConnections()
  }
  return server
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  process.umask(0o077)
  const agent=startAgent()
  for (const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>agent.stop())
}
