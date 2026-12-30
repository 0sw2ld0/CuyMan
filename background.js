import {spawnSync, execFileSync} from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {dirname, join, relative} from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import {connectScheduler, dataDir, label, plist, ports} from './scheduler.js'

// Módulos que usan el cron y los scripts de las solicitudes. Los de los scripts coinciden con script-libraries.js.
const packages = [
  'croner',
  'quickjs-emscripten',
  'chai',
  'ajv',
  'buffer',
  'cheerio',
  'crypto-js',
  'csv-parse',
  'events',
  'lodash',
  'moment',
  'tv4',
  'uuid',
  'xml2js'
]
function copyPackages(dir) {
  const root = fileURLToPath(new URL('.', import.meta.url))
  const done = new Set()
  function include(name, from) {
    // Como Node, busca primero la copia propia de quien lo pide y luego la compartida.
    let base = from
    while (!existsSync(join(base, 'node_modules', name, 'package.json'))) {
      if (base === root) throw new Error('Falta el módulo ' + name + '. Reinstala CuyMan.')
      base = base.includes('node_modules') ? dirname(base) : root
    }
    const source = join(base, 'node_modules', name)
    if (done.has(source)) return
    done.add(source)
    cpSync(source, join(dir, relative(root, source)), {
      recursive: true,
      filter: path => path !== join(source, 'node_modules') && !/\.(map|md|[cm]?ts)$/.test(path)
    })
    const {dependencies = {}} = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
    for (const dep of Object.keys(dependencies)) include(dep, source)
  }
  for (const name of packages) include(name, root)
}

export function stageRuntime(dir) {
  // No depender del acceso de launchd a Documentos ni del directorio de desarrollo.
  for (const name of [
    'package.json',
    'scheduler.js',
    'workflows.js',
    'flow-control.js',
    'retry-queue.js',
    'flow-request.js',
    'client.js',
    'http.js',
    'network.js',
    'cookies.js',
    'authorization.js',
    'signatures.js',
    'ntlm.js',
    'agent-access.js',
    'scripts.js',
    'script-worker.js',
    'script-http.js',
    'script-libraries.js',
    'public/model.js',
    'public/auth.js',
    'public/tree.js',
    'public/dynamic.js',
    'public/run-steps.js',
    'public/flow-vars.js',
    'public/masker.js',
    'public/runner.js',
    'public/transport.js',
    'public/i18n.js',
    'public/en-app.js',
    'public/en-flows.js',
    'public/en-tools.js',
    'public/en-server.js'
  ]) {
    cpSync(new URL(name, import.meta.url), join(dir, name), {recursive: true})
  }
  copyPackages(dir)
  execFileSync(process.execPath, ['--input-type=module', '-e', "await import('./scheduler.js')"], {cwd: dir})
}

export function definition(runtime) {
  const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array>
<string>${escape(process.execPath)}</string><string>${escape(join(runtime, 'scheduler.js'))}</string>
</array>
<key>EnvironmentVariables</key><dict>
<key>PATH</key><string>${escape(dirname(process.execPath))}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
</dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>10</integer>
</dict></plist>
`
}

async function inspect({ports, connect, warn}) {
  for (const port of ports) {
    const {running, warning, pending, branchRetries} = await connect(port).handle({action: 'status'})
    if (pending?.some(g => g.volatile) || branchRetries?.some(g => g.volatile))
      throw new Error('Recupera primero los fallidos que solo están en memoria en ' + port + '.')
    if (running.length) throw new Error('Espera a que terminen los flujos en ' + port + '.')
    if (warning) warn(port + ' · ' + warning)
  }
}

const launchctl = args => spawnSync('/bin/launchctl', args, {encoding: 'utf8'})

export function background(action, ...extra) {
  return manageAgent(action, extra)
}

// Las dependencias del sistema se pueden sustituir para probar la instalación sin tocar launchd ni tu sesión.
export async function manageAgent(
  action,
  extra = [],
  {
    platform = process.platform,
    uid = process.getuid?.(),
    run = launchctl,
    plist: plistPath = plist,
    dataDir: data = dataDir,
    ports: agentPorts = ports,
    connect = connectScheduler,
    log = console.log,
    warn = console.warn,
    checkPlist = file => execFileSync('/usr/bin/plutil', ['-lint', file])
  } = {}
) {
  if (platform !== 'darwin') throw new Error('El agente de inicio de sesión requiere macOS.')
  if (extra.length || !['install', 'uninstall', 'status'].includes(action))
    throw new Error('Uso: cuyman background install|status|uninstall')
  const domain = 'gui/' + uid,
    target = domain + '/' + label
  const runtime = join(data, 'cron-runtime')
  const loaded = () => run(['print', target]).status === 0
  const ctl = (...args) => {
    const result = run(args)
    if (result.status !== 0) throw new Error(result.stderr?.trim() || 'launchctl ' + args[0] + ' falló.')
  }
  const system = {ports: agentPorts, connect, warn}
  // bootout puede volver antes de que launchd libere el nombre del servicio.
  async function unload() {
    ctl('bootout', target)
    for (let i = 0; i < 100; i++) {
      await wait(100)
      if (!loaded()) return
    }
    throw new Error('macOS todavía está cerrando el agente. Reintenta la operación.')
  }
  async function bootstrap() {
    for (let i = 0; i < 6; i++) {
      const result = run(['bootstrap', domain, plistPath])
      if (result.status === 0 || loaded()) return
      if (result.status !== 5 || i === 5) throw new Error(result.stderr?.trim() || 'macOS no pudo iniciar el agente.')
      await wait(250 * (i + 1))
    }
  }
  const installed = existsSync(plistPath)
  if (action === 'status') {
    if (!installed) return log('Cron local · Agente sin instalar.')
    if (!loaded()) throw new Error('Agente instalado e inactivo. Ejecuta cuyman background install.')
    for (const port of agentPorts) {
      const {next, running, warning} = await connect(port).handle({action: 'status'})
      log(
        'Segundo plano activo · ' +
          port +
          ' · ' +
          Object.keys(next).length +
          ' horarios · ' +
          running.length +
          ' en ejecución'
      )
      if (warning) warn(warning)
    }
    return
  }
  if (action === 'uninstall' && !installed) return log('Agente sin instalar.')
  const locks = []
  let staging,
    keepBackup = false
  try {
    // Al actualizar un agente ya activo, sus clientes usan el socket y se reconectan.
    const updating = action === 'install' && installed && loaded()
    for (const port of updating ? [] : agentPorts) {
      const lock = createServer(socket => socket.destroy())
      lock.listen(port, '127.0.0.1')
      try {
        await once(lock, 'listening')
      } catch {
        throw new Error('Cierra el servidor de CuyMan y la extensión de VS Code. Puerto ocupado: ' + port)
      }
      locks.push(lock)
    }
    const previous = installed && readFileSync(plistPath)
    if (installed && !previous.toString().includes(label))
      throw new Error('El archivo de inicio existente no pertenece a CuyMan.')
    if (loaded()) await inspect(system)
    if (action === 'uninstall') {
      if (loaded()) await unload()
      unlinkSync(plistPath)
      log('Inicio automático desactivado. Se conservan los flujos y el historial.')
      return
    }
    mkdirSync(dirname(plistPath), {recursive: true})
    mkdirSync(data, {recursive: true, mode: 0o700})
    if (
      existsSync(runtime) &&
      (!existsSync(join(runtime, 'scheduler.js')) ||
        JSON.parse(readFileSync(join(runtime, 'package.json'), 'utf8')).name !== 'cuyman')
    ) {
      throw new Error('El directorio del agente ya está ocupado por otra aplicación.')
    }
    staging = mkdtempSync(join(data, 'install-'))
    const next = join(staging, 'next'),
      backup = join(staging, 'backup')
    stageRuntime(next)
    const file = join(staging, 'agent.plist')
    writeFileSync(file, definition(runtime), {mode: 0o600})
    checkPlist(file)
    const active = loaded()
    if (active) {
      await inspect(system)
      await unload()
    }
    try {
      if (existsSync(runtime)) renameSync(runtime, backup)
      renameSync(next, runtime)
      renameSync(file, plistPath)
      await bootstrap()
      for (let i = 0; i < 50; i++) {
        try {
          await connect(agentPorts[0]).handle({action: 'status'})
          break
        } catch (e) {
          if (i === 49) throw e
          await wait(120)
        }
      }
    } catch (error) {
      keepBackup = true
      if (loaded()) await unload()
      if (!existsSync(next)) renameSync(runtime, next)
      if (existsSync(backup)) renameSync(backup, runtime)
      if (previous) writeFileSync(plistPath, previous, {mode: 0o600})
      else if (existsSync(plistPath)) unlinkSync(plistPath)
      if (active) await bootstrap()
      keepBackup = false
      throw error
    }
    log('Cron activo en segundo plano. Se iniciará al entrar en tu sesión de macOS.')
  } finally {
    for (const lock of locks) lock.close()
    if (staging && !keepBackup) rmSync(staging, {recursive: true, force: true})
  }
}
