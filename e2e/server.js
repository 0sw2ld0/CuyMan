// Servidor para las pruebas de interfaz. Guarda flujos y agentes en una carpeta temporal,
// no envía avisos de macOS ni instala la extensión de VS Code.
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'cuyman-e2e-'))
// scheduler.js calcula su carpeta al importarse, así que HOME debe cambiar antes.
process.env.HOME = home
const {createServer} = await import('../server.js')

const server = createServer({
  // En lugar de abrir el navegador, visita la dirección como haría quien inicia sesión.
  openUrl: url => fetch(url).catch(() => {}),
  agentHome: home,
  workflowOptions: {dir: join(home, '.cuyman'), notify: () => {}},
  extensions: {install: async () => ({state: 'unavailable'}), sync: async () => ({state: 'inactive'})}
})
const port = Number(process.env.CUYMAN_E2E_PORT || 4191)
server.listen(port, '127.0.0.1', () => console.log('CuyMan e2e · http://127.0.0.1:' + port))

function stop() {
  server.close()
  rmSync(home, {recursive: true, force: true})
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
