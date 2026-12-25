// Descompresión, redirecciones y cookies con servidores reales.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import zlib from 'node:zlib'
import {agentSession, manageAccess} from '../agent-access.js'
import {runCollection, select} from '../client.js'
import {cookieJar} from '../cookies.js'
import {send} from '../http.js'
import {runLoad} from '../load-runner.js'
import {curl, exportCollection, importCollection} from '../public/model.js'
import {importCurl} from '../public/curl-import.js'
import {runScripts} from '../scripts.js'

async function serve(t, handler) {
  const seen = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    seen.push({method: req.method, url: req.url, headers: req.headers, body})
    handler(req, res)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  return {base: 'http://127.0.0.1:' + server.address().port, seen}
}
const signal = () => new AbortController().signal
const get = (url, extra, options) =>
  send({method: 'GET', url, headers: [], body: '', timeout: 5, ...extra}, signal(), undefined, options)
const text = r => Buffer.from(r.data, 'base64').toString()

test('descomprime cada formato y conserva el tamaño recibido', async t => {
  const original = JSON.stringify({mensaje: 'hola '.repeat(200)})
  const formats = {
    gzip: zlib.gzipSync(original),
    'x-gzip': zlib.gzipSync(original),
    deflate: zlib.deflateSync(original),
    'deflate, gzip': zlib.gzipSync(zlib.deflateSync(original)),
    br: zlib.brotliCompressSync(original),
    ...(zlib.zstdCompressSync ? {zstd: zlib.zstdCompressSync(original)} : {})
  }
  const {base} = await serve(t, (req, res) => {
    const name = decodeURIComponent(req.url.slice(1))
    const encoding = name === 'crudo' ? 'deflate' : name
    res.setHeader('Content-Encoding', encoding)
    res.end(name === 'crudo' ? zlib.deflateRawSync(original) : formats[name])
  })
  for (const name of [...Object.keys(formats), 'crudo']) {
    const r = await get(base + '/' + encodeURIComponent(name))
    assert.equal(text(r), original, name)
    assert.equal(r.size, original.length)
    assert.ok(r.wireSize < r.size)
    assert.equal(r.encoding, name === 'crudo' ? 'deflate' : name)
  }
})

test('un formato falso o desconocido muestra los bytes, y el límite vale para el contenido abierto', async t => {
  const {base} = await serve(t, (req, res) => {
    const bomb = req.url === '/bomba'
    res.setHeader('Content-Encoding', req.url === '/raro' ? 'compress' : 'gzip')
    if (req.url === '/vacio') return res.end()
    res.end(bomb ? zlib.gzipSync(Buffer.alloc(9 * 1024 * 1024)) : 'sin comprimir')
  })
  for (const [path, format] of [
    ['/falso', 'gzip'],
    ['/raro', 'compress']
  ]) {
    const r = await get(base + path)
    assert.equal(text(r), 'sin comprimir')
    assert.equal(r.undecoded, format)
    assert.equal(r.encoding, undefined)
  }
  assert.equal((await get(base + '/vacio')).size, 0)
  await assert.rejects(get(base + '/bomba'), {code: 'CUY_SIZE'})
})

test('sigue redirecciones con el método que corresponde a cada estado', async t => {
  const {base, seen} = await serve(t, (req, res) => {
    const status = Number(req.url.slice(1))
    if (!status) return res.end('final')
    res.writeHead(status, {Location: '/fin'}).end()
  })
  const body = '{"a":1}'
  for (const [status, method, expected] of [
    [301, 'GET', 'GET'],
    [301, 'POST', 'GET'],
    [302, 'POST', 'GET'],
    [302, 'PUT', 'PUT'],
    [303, 'PUT', 'GET'],
    [303, 'HEAD', 'HEAD'],
    [307, 'POST', 'POST'],
    [308, 'DELETE', 'DELETE']
  ]) {
    seen.length = 0
    const sent = ['GET', 'HEAD'].includes(method) ? '' : body
    const headers = sent ? [['Content-Type', 'application/json']] : []
    const r = await get(base + '/' + status, {method, body: sent, headers, redirects: true})
    const last = seen.at(-1)
    assert.equal(r.status, 200)
    assert.equal(r.url, base + '/fin')
    assert.deepEqual(r.redirects, [{status, method, url: base + '/' + status}])
    assert.equal(last.method, expected, `${status} ${method}`)
    const kept = expected === method ? sent : ''
    assert.equal(last.body, kept)
    assert.equal(last.headers['content-type'], kept ? 'application/json' : undefined)
  }
  const plain = await get(base + '/302')
  assert.equal(plain.status, 302)
  assert.equal(plain.redirects, undefined)
})

test('al cambiar de origen no reenvía credenciales', async t => {
  const other = await serve(t, (req, res) => res.end('ok'))
  const {base, seen} = await serve(t, (req, res) => {
    if (req.url === '/propio') return res.end('ok')
    res.writeHead(302, {Location: req.url === '/interno' ? '/propio' : other.base + '/ajeno'}).end()
  })
  const headers = [
    ['Authorization', 'Bearer secreto'],
    ['X-Api-Key', 'secreto'],
    ['Cookie', 'sesion=secreto'],
    ['Accept', 'text/plain']
  ]
  await get(base + '/interno', {headers, redirects: true})
  assert.equal(seen.at(-1).headers.authorization, 'Bearer secreto')
  await get(base + '/externo', {headers, redirects: true})
  assert.equal(other.seen.length, 1)
  assert.equal(other.seen[0].headers.accept, 'text/plain')
  assert.ok(!JSON.stringify(other.seen).includes('secreto'))
})

test('corta los bucles, respeta el plazo total y muestra los destinos que no son web', async t => {
  const {base, seen} = await serve(t, (req, res) => {
    const location = {'/app': 'miapp://sesion?codigo=1', '/malo': 'http://['}[req.url]
    if (location) return res.writeHead(302, {Location: location}).end()
    if (req.url === '/sin') return res.writeHead(302).end()
    setTimeout(() => res.writeHead(302, {Location: req.url}).end(), req.url === '/lento' ? 400 : 0)
  })
  await assert.rejects(get(base + '/bucle', {redirects: true}), /más de 10 veces/)
  assert.equal(seen.length, 11)
  await assert.rejects(get(base + '/lento', {redirects: true, timeout: 1}), {code: 'CUY_TIMEOUT'})
  for (const path of ['/app', '/malo', '/sin']) {
    const r = await get(base + path, {redirects: true})
    assert.equal(r.status, 302)
    assert.equal(r.redirects, undefined)
  }
})

function session(req, res) {
  if (req.url === '/entrar') return res.writeHead(302, {'Set-Cookie': 'sid=abc; Path=/', Location: '/yo'}).end()
  if (req.url === '/salir') res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0')
  res.end(req.headers.cookie ?? 'sin cookies')
}

test('guarda las cookies de cada salto y las envía después', async t => {
  const {base} = await serve(t, session)
  const jar = cookieJar()
  assert.equal(text(await get(base + '/entrar', {redirects: true}, {jar})), 'sid=abc')
  assert.equal(text(await get(base + '/yo', {}, {jar})), 'sid=abc')
  assert.equal(text(await get(base + '/yo', {headers: [['Cookie', 'sid=manual']]}, {jar})), 'sid=manual')
  assert.equal(text(await get(base + '/yo')), 'sin cookies')
  await get(base + '/salir', {}, {jar})
  assert.equal(text(await get(base + '/yo', {}, {jar})), 'sin cookies')
})

const collection = (base, behavior = {}) => ({
  info: {name: 'Sesión'},
  item: [
    {name: 'Entrar', request: {method: 'GET', url: base + '/entrar'}, ...behavior},
    {name: 'Yo', request: {method: 'GET', url: base + '/yo'}}
  ]
})
async function runAll(doc, options) {
  const out = []
  await runCollection(select(doc).collection, {timeout: 5, ...options}, r => out.push([r.status, text(r)]))
  return out
}

test('una colección comparte cookies en su ejecución y respeta sus ajustes de Postman', async t => {
  const {base} = await serve(t, session)
  assert.deepEqual(await runAll(collection(base)), [
    [302, ''],
    [200, 'sid=abc']
  ])
  assert.deepEqual(await runAll(collection(base), {cookies: false, redirects: true}), [
    [200, 'sin cookies'],
    [200, 'sin cookies']
  ])
  const follow = {protocolProfileBehavior: {followRedirects: true}}
  assert.deepEqual((await runAll(collection(base, follow)))[0], [200, 'sid=abc'])
  const isolated = {protocolProfileBehavior: {followRedirects: false, disableCookies: true}}
  assert.deepEqual(await runAll(collection(base, isolated), {redirects: true}), [
    [302, ''],
    [200, 'sin cookies']
  ])
})

test('los ajustes se heredan, se exportan a Postman y se leen de cURL', () => {
  const item = {name: 'a', request: 'https://api.cuy.pe'}
  const {collection: c} = importCollection({
    info: {name: 'x'},
    protocolProfileBehavior: {followRedirects: false},
    item: [
      item,
      {name: 'carpeta', protocolProfileBehavior: {disableCookies: true}, item: [item]},
      {...item, protocolProfileBehavior: {followRedirects: true}}
    ]
  })
  const expected = [{redirects: false}, {redirects: false, cookies: false}, {redirects: true}]
  assert.deepEqual(
    c.items.map(r => r.settings),
    expected
  )
  assert.deepEqual(
    importCollection(exportCollection(c)).collection.items.map(r => r.settings),
    expected
  )
  assert.equal(importCollection({info: {name: 'x'}, item: [item]}).collection.items[0].settings, undefined)

  assert.deepEqual(importCurl('curl -L https://api.cuy.pe').r.settings, {redirects: true})
  const input = {method: 'POST', url: 'https://api.cuy.pe', headers: [], body: 'a', redirects: true}
  assert.match(curl(input), /^curl -L 'https/)
  assert.match(curl({...input, method: 'PUT'}), /^curl -L -X PUT 'https/)
  assert.match(curl({...input, redirects: false}), /^curl -X POST 'https/)
})

test('los scripts leen las cookies de su URL y comparten las que reciben', async t => {
  const {base} = await serve(t, session)
  const jar = cookieJar()
  jar.set('previa=1', base)
  jar.set('ajena=secreto', 'https://otro.cuy.pe/')
  const run = (code, options) =>
    runScripts(
      {
        scripts: [{code, label: 'Prueba'}],
        request: {method: 'GET', url: '{{base}}/yo', headers: []},
        scopes: {environment: [{key: 'base', value: base, enabled: true}]}
      },
      undefined,
      options
    )
  const out = await run(
    `console.log(pm.cookies.toObject(), pm.cookies.get('previa'), pm.cookies.has('ajena'))
    const r = await pm.sendRequest('{{base}}/entrar')
    console.log(r.code, r.text())
    console.log((await pm.sendRequest('{{base}}/yo')).text())`,
    {jar, redirects: true}
  )
  assert.equal(out.error, undefined)
  assert.deepEqual(out.logs, ['{"previa":"1"} 1 false', '200 previa=1; sid=abc', 'previa=1; sid=abc'])
  assert.equal(out.received, undefined)
  assert.deepEqual(
    jar
      .match(base)
      .map(c => c.name)
      .sort(),
    ['previa', 'sid']
  )
  const without = await run(`console.log(pm.cookies.toObject(), (await pm.sendRequest('{{base}}/entrar')).code)`)
  assert.deepEqual(without.logs, ['{} 302'])
})

test('la política de agentes revisa cada salto y no añade cookies guardadas', async t => {
  const home = await mkdtemp(join(tmpdir(), 'cm-saltos-'))
  t.after(() => rm(home, {recursive: true, force: true}))
  const {base, seen} = await serve(t, session)
  const grant = path => manageAccess({action: 'grant', agent: 'qa', url: base + path, method: 'GET', minutes: 1}, home)
  const jar = cookieJar()
  jar.set('previa=1', base)
  const attempt = () =>
    agentSession({home, agent: 'qa', tool: 'request'}, () => get(base + '/entrar', {redirects: true}, {jar}))
  await grant('/entrar')
  await assert.rejects(attempt(), /bloqueado/)
  assert.deepEqual(
    seen.map(r => r.url),
    ['/entrar']
  )
  await grant('/yo')
  assert.equal(text(await attempt()), 'sin cookies')
})

test('una prueba de carga mide la petición sin seguir redirecciones', async t => {
  const {base, seen} = await serve(t, session)
  const payload = {method: 'GET', url: base + '/entrar', headers: [], body: '', timeout: 5, redirects: true}
  await runLoad(payload, {users: 1, iterations: 2, pauseMs: 100, thresholdMs: 1000})
  assert.deepEqual(
    seen.map(r => r.url),
    ['/entrar', '/entrar']
  )
})
