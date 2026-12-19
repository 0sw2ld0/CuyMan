// Instalación del agente de segundo plano con un launchd simulado: no toca launchctl ni tu sesión.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync} from 'node:fs'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {manageAgent} from '../background.js'
import {label} from '../scheduler.js'

async function freePorts(count) {
  const servers = await Promise.all(
    Array.from({length: count}, async () => {
      const s = createServer().listen(0, '127.0.0.1')
      await once(s, 'listening')
      return s
    })
  )
  const ports = servers.map(s => s.address().port)
  await Promise.all(servers.map(s => new Promise(r => s.close(r))))
  return ports
}

// launchd en memoria: registra las órdenes y permite forzar fallos.
function fakeLaunchd({loaded = false, failBootstrap = false} = {}) {
  const state = {loaded, calls: []}
  state.run = args => {
    state.calls.push(args[0])
    if (args[0] === 'print') return {status: state.loaded ? 0 : 113}
    if (args[0] === 'bootout') {
      state.loaded = false
      return {status: 0}
    }
    if (args[0] === 'bootstrap') {
      if (failBootstrap) return {status: 1, stderr: 'launchd rechazó el agente'}
      state.loaded = true
      return {status: 0}
    }
    return {status: 1, stderr: 'orden inesperada ' + args[0]}
  }
  return state
}

async function setup(options = {}) {
  const home = mkdtempSync(join(tmpdir(), 'cm-agente-'))
  const launchd = fakeLaunchd(options)
  const logs = []
  const status = options.status ?? {running: [], next: {}}
  const env = {
    platform: 'darwin',
    uid: 501,
    run: launchd.run,
    plist: join(home, 'LaunchAgents', label + '.plist'),
    dataDir: join(home, '.cuyman'),
    ports: await freePorts(2),
    connect: () => ({handle: async () => status}),
    log: m => logs.push(m),
    warn: m => logs.push('aviso · ' + m),
    // plutil solo existe en macOS. En otros sistemas basta con comprobar que el plist esté completo.
    ...(process.platform === 'darwin'
      ? {}
      : {checkPlist: file => assert.match(readFileSync(file, 'utf8'), /^<\?xml[\s\S]*<\/plist>\n$/)})
  }
  return {home, launchd, logs, env, runtime: join(env.dataDir, 'cron-runtime')}
}

test('valida la plataforma, la orden y los argumentos sobrantes', async () => {
  const {env} = await setup()
  await assert.rejects(manageAgent('install', [], {...env, platform: 'linux'}), /requiere macOS/)
  await assert.rejects(manageAgent('borrar', [], env), /Uso: cuyman background/)
  await assert.rejects(manageAgent('install', ['--force'], env), /Uso: cuyman background/)
})

test('sin instalar, status y uninstall solo informan', async () => {
  const {env, logs, launchd} = await setup()
  await manageAgent('status', [], env)
  await manageAgent('uninstall', [], env)
  assert.deepEqual(logs, ['Cron local · Agente sin instalar.', 'Agente sin instalar.'])
  assert.ok(!launchd.calls.includes('bootstrap') && !launchd.calls.includes('bootout'))
})

test('instala el agente, copia el runtime aislado y limpia la carpeta temporal', async () => {
  const {env, logs, launchd, runtime} = await setup()
  await manageAgent('install', [], env)
  assert.ok(launchd.loaded)
  assert.match(readFileSync(env.plist, 'utf8'), new RegExp(label))
  assert.match(readFileSync(env.plist, 'utf8'), /cron-runtime\/scheduler\.js/)
  assert.ok(existsSync(join(runtime, 'scheduler.js')))
  assert.deepEqual(
    readdirSync(env.dataDir).filter(n => n.startsWith('install-')),
    [],
    'no quedan carpetas de instalación'
  )
  assert.match(logs.at(-1), /Cron activo/)

  // status con el agente activo consulta cada puerto.
  await manageAgent('status', [], env)
  assert.equal(logs.filter(l => l.startsWith('Segundo plano activo')).length, 2)
})

test('no sobrescribe un archivo de inicio ajeno ni un runtime de otra aplicación', async () => {
  const foreign = await setup()
  mkdirSync(join(foreign.home, 'LaunchAgents'), {recursive: true})
  writeFileSync(foreign.env.plist, '<plist>otra.app</plist>')
  await assert.rejects(manageAgent('install', [], foreign.env), /no pertenece a CuyMan/)
  assert.equal(readFileSync(foreign.env.plist, 'utf8'), '<plist>otra.app</plist>')

  const occupied = await setup()
  mkdirSync(occupied.runtime, {recursive: true})
  writeFileSync(join(occupied.runtime, 'package.json'), '{"name":"otra"}')
  writeFileSync(join(occupied.runtime, 'scheduler.js'), '')
  await assert.rejects(manageAgent('install', [], occupied.env), /ocupado por otra aplicación/)
  assert.ok(!existsSync(occupied.env.plist))
  assert.equal(readFileSync(join(occupied.runtime, 'package.json'), 'utf8'), '{"name":"otra"}')
})

test('si launchd rechaza la instalación nueva, no deja archivos a medias', async () => {
  const {env, runtime} = await setup({failBootstrap: true})
  await assert.rejects(manageAgent('install', [], env), /launchd rechazó el agente/)
  assert.ok(!existsSync(env.plist), 'sin archivo de inicio')
  assert.ok(!existsSync(join(runtime, 'scheduler.js')), 'sin runtime nuevo')
})

test('si falla una actualización, restaura el agente anterior y lo vuelve a arrancar', async () => {
  const {env, runtime, launchd} = await setup()
  await manageAgent('install', [], env)
  writeFileSync(join(runtime, 'version-anterior'), '0.26.0')
  const previous = readFileSync(env.plist, 'utf8')

  let bootstraps = 0
  const run = launchd.run
  env.run = args => {
    // El primer bootstrap de la actualización falla; el de la restauración funciona.
    if (args[0] === 'bootstrap' && bootstraps++ === 0) return {status: 1, stderr: 'fallo al actualizar'}
    return run(args)
  }
  await assert.rejects(manageAgent('install', [], env), /fallo al actualizar/)
  assert.equal(readFileSync(env.plist, 'utf8'), previous)
  assert.equal(readFileSync(join(runtime, 'version-anterior'), 'utf8'), '0.26.0')
  assert.ok(launchd.loaded, 'el agente anterior vuelve a estar activo')
})

test('no actualiza ni desinstala con flujos en marcha o fallidos solo en memoria', async () => {
  const running = await setup({loaded: true, status: {running: ['flujo'], next: {}}})
  mkdirSync(join(running.home, 'LaunchAgents'), {recursive: true})
  writeFileSync(running.env.plist, `<plist>${label}</plist>`)
  await assert.rejects(manageAgent('uninstall', [], running.env), /Espera a que terminen/)
  assert.ok(existsSync(running.env.plist))

  const volatile = await setup({loaded: true, status: {running: [], pending: [{volatile: true}], next: {}}})
  mkdirSync(join(volatile.home, 'LaunchAgents'), {recursive: true})
  writeFileSync(volatile.env.plist, `<plist>${label}</plist>`)
  await assert.rejects(manageAgent('uninstall', [], volatile.env), /solo están en memoria/)
})

test('desinstala parando el agente y conserva los flujos', async () => {
  const {env, launchd, logs} = await setup()
  await manageAgent('install', [], env)
  writeFileSync(join(env.dataDir, 'flows-4177.json'), '[]')
  await manageAgent('uninstall', [], env)
  assert.ok(!launchd.loaded)
  assert.ok(!existsSync(env.plist))
  assert.ok(existsSync(join(env.dataDir, 'flows-4177.json')))
  assert.match(logs.at(-1), /Inicio automático desactivado/)
})

test('pide cerrar CuyMan si los puertos del agente están ocupados', async () => {
  const {env} = await setup()
  const busy = createServer().listen(env.ports[1], '127.0.0.1')
  await once(busy, 'listening')
  try {
    await assert.rejects(manageAgent('install', [], env), new RegExp('Puerto ocupado: ' + env.ports[1]))
    assert.ok(!existsSync(env.plist))
  } finally {
    busy.close()
  }
})
