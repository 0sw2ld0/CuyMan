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
import {dirname, join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {connectScheduler, dataDir, label, plist, ports} from './scheduler.js'

export function stageRuntime(dir) {
  // No depender del acceso de launchd a Documentos ni del directorio de desarrollo.
  for (const name of [
    'package.json',
    'scheduler.js',
    'workflows.js',
    'flow-control.js',
    'retry-queue.js',
    'client.js',
    'http.js',
    'agent-access.js',
    'scripts.js',
    'public/model.js',
    'public/flow-vars.js',
    'public/runner.js',
    'public/transport.js',
    'node_modules/croner'
  ]) {
    cpSync(new URL(name, import.meta.url), join(dir, name), {recursive: true})
  }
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

async function inspect() {
  for (const port of ports) {
    const {running, warning, pending, branchRetries} = await connectScheduler(port).handle({action: 'status'})
    if (pending?.some(g => g.volatile) || branchRetries?.some(g => g.volatile))
      throw new Error('Recupera primero los fallidos que solo están en memoria en ' + port + '.')
    if (running.length) throw new Error('Espera a que terminen los flujos en ' + port + '.')
    if (warning) console.warn(port + ' · ' + warning)
  }
}

export async function background(action, ...extra) {
  if (process.platform !== 'darwin') throw new Error('El agente de inicio de sesión requiere macOS.')
  if (extra.length || !['install', 'uninstall', 'status'].includes(action))
    throw new Error('Uso: cuyman background install|status|uninstall')
  const domain = 'gui/' + process.getuid(),
    target = domain + '/' + label
  const runtime = join(dataDir, 'cron-runtime')
  const loaded = () => spawnSync('/bin/launchctl', ['print', target], {stdio: 'ignore'}).status === 0
  const ctl = (...args) => execFileSync('/bin/launchctl', args)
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
      const result = spawnSync('/bin/launchctl', ['bootstrap', domain, plist], {encoding: 'utf8'})
      if (result.status === 0 || loaded()) return
      if (result.status !== 5 || i === 5) throw new Error(result.stderr?.trim() || 'macOS no pudo iniciar el agente.')
      await wait(250 * (i + 1))
    }
  }
  const installed = existsSync(plist)
  if (action === 'status') {
    if (!installed) return console.log('Cron local · Agente sin instalar.')
    if (!loaded()) throw new Error('Agente instalado e inactivo. Ejecuta cuyman background install.')
    for (const port of ports) {
      const {next, running, warning} = await connectScheduler(port).handle({action: 'status'})
      console.log(
        'Segundo plano activo · ' +
          port +
          ' · ' +
          Object.keys(next).length +
          ' horarios · ' +
          running.length +
          ' en ejecución'
      )
      if (warning) console.warn(warning)
    }
    return
  }
  if (action === 'uninstall' && !installed) return console.log('Agente sin instalar.')
  const locks = []
  let staging,
    keepBackup = false
  try {
    // Al actualizar un agente ya activo, sus clientes usan el socket y se reconectan.
    const updating = action === 'install' && installed && loaded()
    for (const port of updating ? [] : ports) {
      const lock = createServer(socket => socket.destroy())
      lock.listen(port, '127.0.0.1')
      try {
        await once(lock, 'listening')
      } catch {
        throw new Error('Cierra el servidor de CuyMan y la extensión de VS Code. Puerto ocupado: ' + port)
      }
      locks.push(lock)
    }
    const previous = installed && readFileSync(plist)
    if (installed && !previous.toString().includes(label))
      throw new Error('El archivo de inicio existente no pertenece a CuyMan.')
    if (loaded()) await inspect()
    if (action === 'uninstall') {
      if (loaded()) await unload()
      unlinkSync(plist)
      console.log('Inicio automático desactivado. Se conservan los flujos y el historial.')
      return
    }
    mkdirSync(dirname(plist), {recursive: true})
    mkdirSync(dataDir, {recursive: true, mode: 0o700})
    if (
      existsSync(runtime) &&
      (!existsSync(join(runtime, 'scheduler.js')) ||
        JSON.parse(readFileSync(join(runtime, 'package.json'), 'utf8')).name !== 'cuyman')
    ) {
      throw new Error('El directorio del agente ya está ocupado por otra aplicación.')
    }
    staging = mkdtempSync(join(dataDir, 'install-'))
    const next = join(staging, 'next'),
      backup = join(staging, 'backup')
    stageRuntime(next)
    const file = join(staging, 'agent.plist')
    writeFileSync(file, definition(runtime), {mode: 0o600})
    execFileSync('/usr/bin/plutil', ['-lint', file])
    const active = loaded()
    if (active) {
      await inspect()
      await unload()
    }
    try {
      if (existsSync(runtime)) renameSync(runtime, backup)
      renameSync(next, runtime)
      renameSync(file, plist)
      await bootstrap()
      for (let i = 0; i < 50; i++) {
        try {
          await connectScheduler(4177).handle({action: 'status'})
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
      if (previous) writeFileSync(plist, previous, {mode: 0o600})
      else if (existsSync(plist)) unlinkSync(plist)
      if (active) await bootstrap()
      keepBackup = false
      throw error
    }
    console.log('Cron activo en segundo plano. Se iniciará al entrar en tu sesión de macOS.')
  } finally {
    for (const lock of locks) lock.close()
    if (staging && !keepBackup) rmSync(staging, {recursive: true, force: true})
  }
}
