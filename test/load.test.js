import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as wait} from 'node:timers/promises'
import {loadPlan} from '../public/load-plan.js'
import {summarize, runLoad, validateLoad} from '../load-runner.js'
import {createServer as cuyman} from '../server.js'

const payload = url => ({method: 'GET', url, headers: [], body: '', timeout: 2})
async function listen(t, server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  return 'http://127.0.0.1:' + server.address().port
}

test('percentiles por rango próximo, tasa real y errores HTTP y de transporte', () => {
  const samples = Array.from({length: 100}, (_, i) => ({
    ms: 100 - i,
    status: i === 0 ? 500 : i === 1 ? 'timeout' : 200
  }))
  const plan = loadPlan({users: 10, iterations: 10, thresholdMs: 90})
  const stats = summarize(samples, 2000, plan)
  assert.deepEqual([stats.mean, stats.p50, stats.p90, stats.p95, stats.p99, stats.max], [50.5, 50, 90, 95, 99, 100])
  assert.deepEqual([stats.errors, stats.errorPercent, stats.slow, stats.rps], [2, 2, 10, 50])
  assert.equal(summarize([], 0, plan).p95, null)
  assert.equal(samples[0].ms, 100)
})

test('valida concurrencia, tamaño, duración y tipos antes de enviar', () => {
  for (const plan of [
    {users: 21},
    {users: 0},
    {iterations: 3.5},
    {pauseMs: 0},
    {users: 20, iterations: 26},
    {pauseMs: 10000, iterations: 30},
    {thresholdMs: NaN}
  ])
    assert.throws(() => loadPlan(plan))
  const r = payload('http://localhost/test')
  for (const changes of [
    {vault: {}},
    {parts: []},
    {body: 'x'.repeat(300000)},
    {url: 'file:///tmp/test'},
    {timeout: 0}
  ]) {
    assert.throws(() => validateLoad({...r, ...changes}, {}))
  }
})

test('usuarios concurrentes respetan sus turnos, no siguen 302 y no exponen secretos', async t => {
  let active = 0,
    peak = 0,
    count = 0
  const url = await listen(
    t,
    createServer(async (req, res) => {
      peak = Math.max(++active, peak)
      const index = count++
      await wait(30)
      active--
      res.writeHead([302, 200, 503][index % 3], {Location: '/other', 'Set-Cookie': 'sensible'})
      res.end('sensible')
    })
  )
  const progress = []
  const report = await runLoad(
    {...payload(url + '/?secreto=sensible'), headers: [['Authorization', 'Bearer sensible']]},
    {users: 3, iterations: 2, pauseMs: 100, thresholdMs: 1},
    {onProgress: r => progress.push(r)}
  )
  assert.equal(peak, 3)
  assert.equal(count, 6)
  assert.equal(report.ok, false)
  assert.equal(report.stats.errors, 2)
  assert.equal(report.stats.slow, 6)
  assert.equal(report.samples.length, 6)
  assert.ok(progress.length > 0)
  assert.ok(!JSON.stringify([report, progress]).includes('sensible'))
  for (const id of [1, 2, 3]) {
    const [first, second] = report.samples.filter(s => s.user === id)
    assert.ok(second.atMs - first.atMs >= 100)
  }
})

test('cancelar interrumpe envíos en curso y conserva resultados completados', async t => {
  let count = 0
  const controller = new AbortController()
  const url = await listen(
    t,
    createServer((req, res) => {
      if (++count === 1) res.end('ok')
      else controller.abort()
    })
  )
  const report = await runLoad(payload(url), {users: 1, iterations: 4, pauseMs: 100}, {signal: controller.signal})
  assert.equal(report.state, 'cancelled')
  assert.equal(report.stats.count, 1)
  assert.equal(report.ok, false)
  assert.equal(count, 2)
})

test('el servidor exige confirmación y limita a una carga activa, con cancelación por ID', async t => {
  const base = await listen(t, cuyman())
  const html = await (await fetch(base)).text()
  const token = html.match(/name="cuyman" content="([^"]+)"/)[1]
  const post = cmd =>
    fetch(base + '/load', {
      method: 'POST',
      headers: {Origin: base, 'Content-Type': 'application/json', 'X-CuyMan': token, 'Sec-Fetch-Site': 'same-origin'},
      body: JSON.stringify(cmd)
    })
  const cmd = {
    action: 'start',
    id: randomUUID(),
    payload: payload(base + '/api/uuid'),
    plan: {users: 1, iterations: 4, pauseMs: 3000}
  }
  assert.equal((await post(cmd)).status, 400)
  cmd.confirmed = true
  const stream = await post(cmd)
  assert.equal(stream.status, 200)
  assert.equal((await post({...cmd, id: randomUUID()})).status, 400)
  await post({action: 'stop', id: cmd.id})
  const reports = (await stream.text())
    .trim()
    .split('\n')
    .map(s => JSON.parse(s))
  assert.equal(reports.at(-1).state, 'cancelled')
  assert.equal(reports.at(-1).stats.count, 1)
})

test('CLI load exige confirmación y aplica las variables sin ejecutar scripts', async t => {
  let count = 0
  const base = await listen(
    t,
    createServer((req, res) => {
      count++
      res.end('ok')
    })
  )
  const args = [
    'cli.js',
    'load',
    'ejemplos/Compatibilidad.postman_collection.json',
    '-r',
    'Consultar usuario',
    '--var',
    'baseUrl=' + base,
    '--users',
    '2',
    '--iterations',
    '1',
    '--p95-ms',
    '5000'
  ]
  const exec = promisify(execFile)
  await assert.rejects(exec(process.execPath, args), e => e.code === 2 && e.stderr.includes('--confirm'))
  assert.equal(count, 0)
  const result = JSON.parse((await exec(process.execPath, [...args, '--confirm'])).stdout)
  assert.equal(count, 2)
  assert.equal(result.ok, true)
})

test('distingue respuestas grandes y plazos vencidos sin exponer los datos', async t => {
  const url = await listen(
    t,
    createServer((req, res) => {
      if (req.url === '/size') {
        res.writeHead(200, {'Content-Length': 3 * 1024 * 1024})
        res.flushHeaders()
      }
    })
  )
  const plan = {users: 1, iterations: 1}
  const large = await runLoad(payload(url + '/size'), plan)
  assert.deepEqual(large.stats.statuses, {size: 1})
  const slow = await runLoad({...payload(url), timeout: 1}, plan)
  assert.deepEqual(slow.stats.statuses, {timeout: 1})
  assert.equal(slow.ok, false)
  await assert.rejects(runLoad({...payload(url), headers: [['Host', 'example.org']]}, plan), /automáticamente/)
})

test('una carga cancelada antes de comenzar no emite tráfico ni inventa estadísticas', async t => {
  let calls = 0
  const url = await listen(
    t,
    createServer((req, res) => {
      calls++
      res.end()
    })
  )
  const report = await runLoad(payload(url), {users: 3, iterations: 2}, {signal: AbortSignal.abort()})
  assert.equal(report.state, 'cancelled')
  assert.equal(report.stats.p95, null)
  assert.equal(calls, 0)
})

test('el objetivo de p95 puede fallar aunque todas las respuestas sean correctas', async t => {
  const url = await listen(
    t,
    createServer(async (req, res) => {
      await wait(25)
      res.end()
    })
  )
  const report = await runLoad(payload(url), {users: 2, iterations: 1, thresholdMs: 1})
  assert.equal(report.state, 'completed')
  assert.equal(report.stats.errors, 0)
  assert.ok(report.stats.p95 > 1)
  assert.equal(report.ok, false)
})
