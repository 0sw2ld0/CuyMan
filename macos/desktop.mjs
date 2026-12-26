// El proceso principal conserva abierto el canal de entrada durante la sesión.
import {createServer, networkFile} from './server.js'
import {createInterface} from 'node:readline'
import {vaultChannel} from './vault.js'

const vault = vaultChannel()
createInterface({input: process.stdin, terminal: false}).on('line', vault.receive)

// Sparkle reinicia la copia nueva. También se cubre una actualización manual.
// No modificar VS Code al probar la app directamente desde la imagen de disco.
const server = createServer({
  vault,
  networkFile: networkFile(),
  syncVSCode: !process.execPath.startsWith('/Volumes/')
})
function stop() {
  server.stopFlows()
  server.close()
  server.closeAllConnections()
  process.stdin.destroy()
  setTimeout(() => process.exit(0), 2000).unref()
}
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
process.stdin.once('end', stop)
process.stdin.resume()
server.once('error', err => {
  console.error(err.message)
  process.exit(err.code === 'EADDRINUSE' ? 2 : 1)
})
server.listen(4177, '127.0.0.1', () => process.stdout.write('READY\n'))
