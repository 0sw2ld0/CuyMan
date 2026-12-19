import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp, stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {startAgent, connectScheduler} from '../scheduler.js'
import {stageRuntime, definition} from '../background.js'

test('agente aislado del proyecto, arranque de sesión y rutas con caracteres especiales', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cm-'))
  stageRuntime(dir)
  const plist = definition('/tmp/A & B')
  assert.match(plist, /A &amp; B\/scheduler\.js/)
  assert.match(plist, /RunAtLoad<\/key><true/)
  assert.match(plist, /KeepAlive<\/key><true/)
})

test('el agente conserva tareas sin interfaz, separa los dos puertos y recupera horarios', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'cm-'))
  let server = startAgent(dir)
  t.after(() => server.stop())
  await once(server, 'listening')
  assert.equal((await stat(join(dir, 'cron.sock'))).mode & 0o777, 0o600)
  const app = connectScheduler(4177, dir),
    editor = connectScheduler(4178, dir)
  const flow = {
    id: 'ejemplo',
    name: 'Cron',
    entry: 'a',
    timeout: 3,
    zone: 'America/Lima',
    cron: '0 9 * * 1-5',
    enabled: true,
    mac: false,
    nodes: [{id: 'a', x: -24682, y: 91782, name: 'Prueba', type: 'bash', command: 'sleep 0.1; printf "ok"'}]
  }
  await app.handle({action: 'save', flow})
  await app.handle({action: 'run', id: flow.id})
  app.close()
  assert.deepEqual((await editor.handle({action: 'list'})).flows, [])
  const client = connectScheduler(4177, dir)
  for (let i = 0; i < 100 && (await client.handle({action: 'status'})).running.length; i++) await wait(25)
  const closed = once(server, 'close')
  server.stop()
  await closed
  server = startAgent(dir)
  await once(server, 'listening')
  const history = await client.handle({action: 'list'})
  assert.deepEqual(history.flows, [flow])
  assert.equal(history.background, true)
  assert.ok(history.next.ejemplo)
  assert.equal(history.events[0].state, 'success')
  assert.equal(history.events.filter(e => !e.node && e.state === 'start').length, 1)
  await assert.rejects(connectScheduler(8888, dir).handle({action: 'list'}), /desconocido/)
})

test('cron conserva la identidad de las ramas y las uniones anidadas tras reiniciar', async t => {
  const {readFile} = await import('node:fs/promises')
  const {shareFlow} = await import('../flow-share.js')
  const {prepareFlow} = await import('../flow-client.js')
  const document = JSON.parse(await readFile('ejemplos/Paralelo-anidado.cuyman.flow.json', 'utf8'))
  const flow = prepareFlow(shareFlow({action: 'importFlow', document}).draft, {
    variables: {baseUrl: 'http://127.0.0.1:4177/api'}
  })
  Object.assign(flow, {enabled: true, cron: '0 0 1 1 *', zone: 'UTC'})
  const dir = await mkdtemp(join(tmpdir(), 'cm-'))
  let server = startAgent(dir)
  t.after(() => server.stop())
  await once(server, 'listening')
  const client = connectScheduler(4177, dir)
  await client.handle({action: 'save', flow})
  const closed = once(server, 'close')
  server.stop()
  await closed
  server = startAgent(dir)
  await once(server, 'listening')
  const data = await client.handle({action: 'list'})
  assert.deepEqual(data.flows, [flow])
  assert.ok(data.next[flow.id])
})
