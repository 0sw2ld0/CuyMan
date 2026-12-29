// Intentos de un script hostil de salir del intérprete aislado o de agotar los recursos del servidor.
// La función sandbox de script-worker.js se ejecuta dentro de QuickJS, donde la cobertura de Node no
// llega, así que estas pruebas comprueban su comportamiento desde fuera.
import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from '../server.js'
import {runScripts} from '../scripts.js'
import {validateHttp} from '../http.js'

const app = createServer()
let baseUrl
before(async () => {
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  baseUrl = 'http://127.0.0.1:' + app.address().port + '/api'
})
after(() => app.close())

const run = (code, extra = {}) =>
  runScripts({
    scripts: [{code, label: 'Hostil'}],
    phase: 'prerequest',
    request: {method: 'GET', headers: [], body: ''},
    scopes: {environment: [{key: 'baseUrl', value: baseUrl, enabled: true}]},
    ...extra
  })

test('ni el constructor de Function ni globalThis dan acceso a Node o a QuickJS nativo', async () => {
  const out = await run(`
    const g = (function () {}).constructor('return this')()
    const names = ['process', 'module', 'fetch', 'XMLHttpRequest', 'WebSocket',
      'std', 'os', 'Deno', 'Bun', 'workerData', 'parentPort', 'scriptRequest']
    console.log(names.filter(n => typeof g[n] !== 'undefined' || typeof globalThis[n] !== 'undefined').join(',') || 'nada')
    console.log(typeof (async () => {}).constructor('return process')().then)
  `)
  assert.equal(out.error, undefined)
  assert.equal(out.logs[0], 'nada')
  assert.equal(out.logs[1], 'function')
})

test('require solo da las librerías previstas, nunca módulos ni archivos de Node', async () => {
  const names = ['fs', 'node:fs', 'child_process', 'process', './server.js', '../../package.json', '/etc/passwd']
  const more = ['constructor', '__proto__', 'toString', 'ws', 'lodash/fp', 'moment/../ws', 'quickjs-emscripten']
  const out = await run(`
    for (const name of ${JSON.stringify([...names, ...more])}) {
      try { require(name); console.log('cargó ' + name) } catch (e) { console.log(/no está disponible/.test(e) ? 'bloqueado' : String(e)) }
    }
    const {process} = Buffer.from.constructor('return this')()
    console.log(typeof process, typeof require('events').constructor('return process').name)
    try { await import('cheerio') } catch { console.log('sin import') }
    require('cheerio').load('<p>')
    try { await import('cheerio/lib/esm/slim.js') } catch { console.log('sin import') }
  `)
  assert.equal(out.error, undefined)
  assert.deepEqual(out.logs, [...Array(14).fill('bloqueado'), 'undefined string', 'sin import', 'sin import'])
})

test('import dinámico no carga módulos de Node ni archivos', async () => {
  const out = await run(`
    for (const name of ['node:fs', 'fs', 'child_process', '/etc/passwd', 'file:///etc/hosts']) {
      try { await import(name); console.log('cargó ' + name) } catch { console.log('bloqueado') }
    }
  `)
  assert.equal(out.error, undefined)
  assert.deepEqual(out.logs, Array(5).fill('bloqueado'))
})

test('agotar la memoria o la pila falla dentro del script y el siguiente funciona', async () => {
  const memory = await run(`const a = []; while (true) a.push('x'.repeat(1 << 20))`, {timeout: 120})
  assert.ok(memory.error, 'debería fallar por memoria')
  const stack = await run(`function f(n) { return f(n + 1) + 1 } f(0)`)
  assert.match(stack.error, /stack|pila|recurs/i)
  const next = await run(`console.log('sigue vivo')`)
  assert.deepEqual(next.logs, ['sigue vivo'])
})

test('contaminar prototipos dentro del script no afecta al servidor ni a la siguiente fase', async () => {
  const out = await run(`
    Object.prototype.contaminado = 'sí'
    Array.prototype.push = () => { throw new Error('roto') }
    JSON.parse = () => ({})
    console.log('hecho')
  `)
  // El script solo puede romper su propia fase: el código de pm usa el push que acaba de estropear.
  assert.match(out.error ?? '', /roto|^$/)
  assert.equal({}.contaminado, undefined)
  assert.equal(Object.prototype.contaminado, undefined)
  const next = await run(`const a = []; a.push(1); console.log(JSON.parse('[2]')[0] + a[0], typeof ({}).contaminado)`)
  assert.deepEqual(next.logs, ['3 undefined'])
})

test('no se pueden superar las cuotas de llamadas, consola ni tamaño del resultado', async () => {
  const calls = await run(`for (let i = 0; i < 17; i++) await pm.sendRequest('{{baseUrl}}/uuid')`)
  assert.match(calls.error, /16/)

  const logs = await run(`for (let i = 0; i < 500; i++) console.log('x'.repeat(10000))`)
  assert.equal(logs.error, undefined)
  assert.equal(logs.logs.length, 100)
  assert.ok(logs.logs.every(line => line.length <= 4000))

  const big = await run(`pm.request.body.update('x'.repeat(3 * 1024 * 1024))`)
  assert.match(big.error, /demasiado grande/)
})

test('el tiempo de CPU se mide aunque el script alterne esperas y trabajo', async () => {
  const out = await run(`
    // Ningún tramo es largo: solo se detiene si se suma lo gastado entre una espera y otra.
    while (true) {
      await new Promise(r => setTimeout(r, 1))
      for (let i = 0; i < 6e6; i++) {}
    }
  `)
  assert.match(out.error, /tiempo/i)
  assert.doesNotMatch(out.error, /interrupted/)
})

test('una cabecera interna puesta por el script se rechaza al enviar la petición principal', async () => {
  const out = await run(`pm.request.headers.upsert({key: 'X-CuyMan', value: 'falso'})`)
  assert.equal(out.error, undefined)
  const headers = out.headers.map(h => [h.key, h.value])
  assert.throws(
    () => validateHttp({method: 'GET', url: baseUrl + '/eco', headers, body: ''}),
    /gestiona automáticamente la cabecera X-CuyMan/
  )
})
