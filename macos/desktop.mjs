// El proceso principal conserva abierto el canal de entrada durante la sesión.
import {createServer} from './server.js'

const server=createServer()
function stop() {
  server.stopFlows()
  server.close()
  server.closeAllConnections()
  process.stdin.destroy()
  setTimeout(()=>process.exit(0),2000).unref()
}
process.once('SIGTERM',stop)
process.once('SIGINT',stop)
process.stdin.once('end',stop)
process.stdin.resume()
server.once('error',err=>{
  console.error(err.message)
  process.exit(err.code==='EADDRINUSE'?2:1)
})
server.listen(4177,'127.0.0.1',()=>process.stdout.write('READY\n'))
