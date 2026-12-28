// Certificados y proxy con servidores HTTPS reales y certificados creados para cada ejecución.
import {test, before, after, beforeEach} from 'node:test'
import assert from 'node:assert/strict'
import {execFile, execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import {tmpdir} from 'node:os'
import {PassThrough} from 'node:stream'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {WebSocketServer} from 'ws'
import {send} from '../http.js'
import {liveConnections} from '../live.js'
import {networkStore, normalize, proxyFor, readHost, readProxy, setNetwork, singleConnection} from '../network.js'
import {runScripts} from '../scripts.js'
import {createServer} from '../server.js'

const dir = mkdtempSync(join(tmpdir(), 'cm-red-'))
const at = name => join(dir, name)
const read = name => readFileSync(at(name))
const openssl = (...args) => execFileSync('openssl', args, {cwd: dir, stdio: 'pipe'})
const servers = []
let own, signed, mutual, plain

async function listen(server) {
  servers.push(server.listen(0, '127.0.0.1'))
  await once(server, 'listening')
  return server.address().port
}
function issue(name, extensions) {
  writeFileSync(at(name + '.ext'), extensions)
  const key = ['-newkey', 'rsa:2048', '-nodes', '-keyout', name + '.key']
  openssl('req', ...key, '-out', name + '.csr', '-subj', '/CN=' + name)
  const signer = ['-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial']
  openssl(
    'x509',
    '-req',
    '-in',
    name + '.csr',
    ...signer,
    '-days',
    '30',
    '-out',
    name + '.pem',
    '-extfile',
    name + '.ext'
  )
}

before(async () => {
  const self = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30']
  openssl(...self, '-keyout', 'ca.key', '-out', 'ca.pem', '-subj', '/CN=CA de prueba')
  openssl(...self, '-keyout', 'propio.key', '-out', 'propio.pem', '-subj', '/CN=localhost')
  issue('servidor', 'subjectAltName=DNS:localhost,DNS:api.prueba.test,IP:127.0.0.1')
  issue('cliente', 'extendedKeyUsage=clientAuth')
  const pack = ['pkcs12', '-export', '-in', 'cliente.pem', '-inkey', 'cliente.key']
  openssl(...pack, '-out', 'cliente.p12', '-passout', 'pass:frase')
  const reply = (req, res) =>
    res.end((req.socket.getPeerCertificate?.().subject?.CN ?? 'sin certificado') + ' ' + req.url)
  own = await listen(https.createServer({key: read('propio.key'), cert: read('propio.pem')}, reply))
  const identity = {key: read('servidor.key'), cert: read('servidor.pem')}
  signed = await listen(https.createServer(identity, reply))
  mutual = await listen(https.createServer({...identity, ca: read('ca.pem'), requestCert: true}, reply))
  plain = await listen(http.createServer(reply))
  for (const server of servers) {
    const sockets = new WebSocketServer({server})
    sockets.on('connection', (client, req) =>
      client.close(4000, req.socket.getPeerCertificate?.().subject?.CN ?? 'nadie')
    )
  }
})
beforeEach(() => setNetwork(networkStore().read))
after(() => {
  for (const server of servers) {
    server.close()
    server.closeAllConnections?.()
  }
  rmSync(dir, {recursive: true, force: true})
})

const configure = input => {
  const config = normalize(input)
  setNetwork(() => config)
}
const get = async url => {
  const payload = {method: 'GET', url, headers: [], body: '', timeout: 5}
  const r = await send(payload, new AbortController().signal)
  return Buffer.from(r.data, 'base64').toString()
}

test('un certificado sin confianza se explica y se puede permitir solo para ese servidor', async () => {
  const store = networkStore()
  setNetwork(store.read)
  await assert.rejects(get(`https://localhost:${own}/`), error => {
    assert.match(error.message, /autofirmado/)
    assert.equal(error.certificate, 'localhost:' + own)
    return true
  })
  store.allow('localhost:' + own)
  assert.equal(await get(`https://localhost:${own}/ok`), 'sin certificado /ok')
  await assert.rejects(get(`https://localhost:${signed}/`), {certificate: 'localhost:' + signed})
  assert.deepEqual(store.view().insecure, ['localhost:' + own])
})

test('una conexión única sirve para varias peticiones HTTPS y comprueba el certificado', async () => {
  const get = async (connection, path) => {
    const target = new URL(`https://localhost:${signed}${path}`)
    const request = await connection.request(target, {method: 'GET', headers: {}, signal: AbortSignal.timeout(5000)})
    request.end()
    const [response] = await once(request, 'response')
    let body = ''
    for await (const chunk of response) body += chunk
    return {body, port: request.socket.localPort}
  }
  await assert.rejects(get(singleConnection(), '/a'))
  configure({ca: at('ca.pem')})
  const connection = singleConnection()
  const [first, second] = [await get(connection, '/a'), await get(connection, '/b?c=1')]
  connection.close()
  assert.deepEqual([first.body, second.body], ['sin certificado /a', 'sin certificado /b?c=1'])
  assert.equal(first.port, second.port)
})

test('acepta una autoridad propia sin dejar de comprobar el nombre del servidor', async () => {
  configure({ca: at('ca.pem')})
  assert.equal(await get(`https://localhost:${signed}/`), 'sin certificado /')
  assert.equal(await get(`https://127.0.0.1:${signed}/`), 'sin certificado /')
  await assert.rejects(get(`https://otro.localhost:${signed}/`), error => /otro servidor|ENOTFOUND/.test(error.message))
  await assert.rejects(get(`https://localhost:${own}/`), /autofirmado/)
})

test('presenta el certificado de cliente en PEM o .p12 solo a su servidor', async () => {
  const host = 'localhost:' + mutual
  const pem = {host, cert: at('cliente.pem'), key: at('cliente.key')}
  const pkcs = {host, cert: at('cliente.p12'), passphrase: 'frase'}
  for (const client of [pem, pkcs]) {
    configure({ca: at('ca.pem'), clients: [client]})
    assert.equal(await get(`https://${host}/`), 'cliente /')
    await assert.rejects(get(`https://127.0.0.1:${mutual}/`))
  }
  assert.throws(() => normalize({clients: [{...pkcs, passphrase: 'otra'}]}), /frase de paso/)
  assert.throws(() => normalize({clients: [{...pem, cert: at('no-existe.pem')}]}), /No se puede leer/)
  assert.throws(() => normalize({clients: [{...pem, cert: 'cliente.pem'}]}), /ruta completa/)
  assert.throws(() => normalize({ca: at('ca.key')}), /certificado PEM/)
})

// Resuelve cualquier nombre hacia los servidores de prueba, como haría un proxy de empresa.
async function proxy(password) {
  const seen = []
  const allowed = req => !password || req.headers['proxy-authorization'] === 'Basic ' + btoa('ana:' + password)
  const server = http.createServer((req, res) => {
    seen.push(req.method + ' ' + req.url)
    res.statusCode = allowed(req) ? 200 : 407
    res.end('por proxy ' + (req.headers['proxy-authorization'] ? 'con clave' : 'sin clave'))
  })
  server.on('connect', (req, socket) => {
    seen.push('CONNECT ' + req.url)
    if (!allowed(req)) return socket.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n')
    const upstream = net.connect(signed, '127.0.0.1', () => {
      socket.write('HTTP/1.1 200 OK\r\n\r\n')
      upstream.pipe(socket).pipe(upstream)
    })
    for (const s of [socket, upstream]) s.on('error', () => {})
  })
  return {url: 'http://127.0.0.1:' + (await listen(server)), seen}
}

test('envía HTTP y HTTPS por el proxy, salvo las excepciones y este equipo', async () => {
  const {url, seen} = await proxy('clave')
  const manual = {mode: 'manual', url, user: 'ana', password: 'clave', bypass: '*.interno.test'}
  configure({proxy: manual, ca: at('ca.pem')})
  assert.equal(await get('http://api.prueba.test/a?b=1#c'), 'por proxy con clave')
  assert.equal(await get('https://api.prueba.test/seguro'), 'sin certificado /seguro')
  assert.equal(await get(`http://127.0.0.1:${plain}/local`), 'sin certificado /local')
  await assert.rejects(get('http://api.interno.test/'))
  assert.deepEqual(seen, ['GET http://api.prueba.test/a?b=1', 'CONNECT api.prueba.test:443'])

  configure({proxy: {...manual, password: 'mala'}, ca: at('ca.pem')})
  await assert.rejects(get('https://api.prueba.test/'), /No se pudo conectar con el proxy.*407/)
  configure({proxy: {mode: 'manual', url: 'http://127.0.0.1:1'}})
  await assert.rejects(get('https://api.prueba.test/'), /No se pudo conectar con el proxy http:\/\/127\.0\.0\.1:1/)
  configure({proxy: manual})
  await assert.rejects(get('https://api.prueba.test/'), {certificate: 'api.prueba.test:443'})
})

// Abre un WebSocket y devuelve el motivo de cierre, que lleva el certificado de cliente recibido.
async function socketReason(url) {
  const res = Object.assign(new PassThrough(), {writeHead() {}})
  const connections = liveConnections()
  await connections.connect({url, headers: [], timeout: 5}, res)
  const lines = (await new Response(res).text()).trim().split('\n').map(JSON.parse)
  return lines.at(-1).close.reason
}
test('WebSocket usa los mismos certificados y proxy que HTTP', async () => {
  await assert.rejects(socketReason(`wss://localhost:${own}/`), {certificate: 'localhost:' + own})
  const client = {host: 'localhost:' + mutual, cert: at('cliente.pem'), key: at('cliente.key')}
  configure({ca: at('ca.pem'), clients: [client]})
  assert.equal(await socketReason(`wss://localhost:${signed}/`), 'nadie')
  assert.equal(await socketReason(`wss://127.0.0.1:${signed}/`), 'nadie')
  assert.equal(await socketReason(`wss://localhost:${mutual}/`), 'cliente')
  const {url, seen} = await proxy('clave')
  const manual = {mode: 'manual', url, user: 'ana', password: 'clave'}
  configure({proxy: manual, ca: at('ca.pem')})
  assert.equal(await socketReason('wss://api.prueba.test/eco'), 'nadie')
  assert.equal(await socketReason(`ws://127.0.0.1:${plain}/`), 'nadie')
  assert.deepEqual(seen, ['CONNECT api.prueba.test:443'])
  configure({proxy: {...manual, password: 'mala'}, ca: at('ca.pem')})
  await assert.rejects(socketReason('ws://api.prueba.test/'), /No se pudo conectar con el proxy.*407/)
})

test('el proxy del sistema sale de las variables o de la configuración de macOS', async () => {
  const config = {proxy: {mode: 'system'}}
  const pick = async (address, options) => (await proxyFor(new URL(address), config, options))?.url
  const env = {https_proxy: 'http://seguro:3128', HTTP_PROXY: 'plano:8080', NO_PROXY: 'interno.pe,10.0.0.0/8,x.pe:8443'}
  for (const [address, expected] of [
    ['https://api.cuy.pe/', 'http://seguro:3128'],
    ['http://api.cuy.pe/', 'http://plano:8080'],
    ['https://api.interno.pe/', undefined],
    ['https://nointerno.pe/', 'http://seguro:3128'],
    ['https://10.2.3.4/', undefined],
    ['https://11.2.3.4/', 'http://seguro:3128'],
    ['https://x.pe:8443/', undefined],
    ['https://x.pe/', 'http://seguro:3128'],
    ['https://localhost/', undefined]
  ])
    assert.equal(await pick(address, {env}), expected, address)

  const mac = values => ({env: {}, platform: 'darwin', readMac: async () => ({bypass: '*.local,<local>', ...values})})
  const active = mac({HTTPSEnable: '1', HTTPSProxy: 'proxy.cuy.pe', HTTPSPort: '3128'})
  assert.equal(await pick('https://api.cuy.pe/', active), 'http://proxy.cuy.pe:3128')
  assert.equal(await pick('http://api.cuy.pe/', active), undefined)
  assert.equal(await pick('https://mac.local/', active), undefined)
  assert.equal(await pick('https://intranet/', active), undefined)
  await assert.rejects(pick('https://api.cuy.pe/', mac({ProxyAutoConfigEnable: '1'})), /PAC/)
  assert.equal(await pick('https://api.cuy.pe/', {env: {}, platform: 'linux'}), undefined)
})

test('valida servidores y direcciones de proxy', () => {
  assert.equal(readHost('https://API.cuy.pe:8443/ruta'), 'api.cuy.pe:8443')
  assert.equal(readHost('*.cuy.pe'), '*.cuy.pe')
  assert.equal(readHost('[::1]:8443'), '[::1]:8443')
  for (const text of ['', '*', 'a b', 'u:p@cuy.pe', 'api.*.pe']) assert.throws(() => readHost(text), /no válido/)
  assert.deepEqual(readProxy('ana:cl%40ve@proxy:8080'), {url: 'http://proxy:8080', user: 'ana', password: 'cl@ve'})
  for (const text of ['', 'socks5://proxy:1080', 'http://proxy/ruta']) assert.throws(() => readProxy(text), /como http/)
})

test('guarda los secretos en un archivo privado, sin mostrarlos ni perderlos al editar', () => {
  const file = at('red/network.json')
  const store = networkStore(file)
  const proxy = {mode: 'manual', url: 'http://proxy:8080', user: 'ana', bypass: ''}
  const client = {host: 'api.cuy.pe', cert: at('cliente.p12'), key: ''}
  store.save({proxy: {...proxy, password: 'clave'}, clients: [{...client, passphrase: 'frase'}]})
  assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.ok(!JSON.stringify(store.view()).match(/clave|frase"/))
  assert.equal(store.view().proxy.hasPassword, true)
  assert.equal(store.view().clients[0].hasPassphrase, true)

  store.save({proxy, clients: [client]})
  assert.equal(store.read().proxy.password, 'clave')
  assert.equal(store.read().clients[0].passphrase, 'frase')
  // La contraseña no se envía a un proxy distinto del que la pidió.
  store.save({proxy: {...proxy, url: 'http://otro:8080'}})
  assert.equal(store.read().proxy.password, '')
})

test('con la configuración dañada no se envía nada hasta guardarla de nuevo', async () => {
  const file = at('dañado.json')
  writeFileSync(file, '{')
  const store = networkStore(file)
  setNetwork(store.read)
  await assert.rejects(get(`http://127.0.0.1:${plain}/`), /No se puede leer la configuración de Red/)
  store.save({})
  assert.equal(await get(`http://127.0.0.1:${plain}/`), 'sin certificado /')
})

test('los scripts usan la red configurada sin poder leerla', async () => {
  configure({ca: at('ca.pem'), proxy: {mode: 'manual', url: 'http://proxy:1', password: 'oculta'}})
  const code = `console.log((await pm.sendRequest('https://localhost:${signed}/script')).text())
    console.log(typeof workerData, typeof network, JSON.stringify(Object.keys(pm)))`
  const input = {scripts: [{code, label: 'Prueba'}], request: {method: 'GET', headers: []}, scopes: {}}
  const out = await runScripts(input)
  assert.equal(out.error, undefined)
  assert.equal(out.logs[0], 'sin certificado /script')
  assert.match(out.logs[1], /^undefined undefined/)
  assert.ok(!JSON.stringify(out).includes('oculta'))
})

test('la app ofrece permitir el certificado y administra las cookies de la sesión', async () => {
  const app = createServer()
  const origin = 'http://127.0.0.1:' + (await listen(app))
  const page = await (await fetch(origin)).text()
  const token = page.match(/name="cuyman" content="([a-f0-9]+)"/)[1]
  const post = async (path, body, site = 'same-origin') => {
    const headers = {'Content-Type': 'application/json', Origin: origin, 'X-CuyMan': token}
    const res = await new Promise((resolve, reject) => {
      const req = http.request(origin + path, {method: 'POST', headers: {...headers, 'Sec-Fetch-Site': site}}, resolve)
      req.on('error', reject).end(JSON.stringify(body))
    })
    const chunks = await res.toArray()
    return {status: res.statusCode, ...JSON.parse(Buffer.concat(chunks))}
  }
  const request = {method: 'GET', url: `https://localhost:${own}/`, headers: [], body: '', timeout: 5}
  const failed = await post('/send', request)
  assert.equal(failed.status, 400)
  assert.equal(failed.certificate, 'localhost:' + own)
  assert.equal((await post('/network', {action: 'allow', host: failed.certificate}, 'cross-site')).status, 403)
  await post('/network', {action: 'allow', host: failed.certificate})
  assert.equal((await post('/send', request)).status, 200)
  assert.equal((await post('/network', {action: 'otra'})).status, 400)

  const cookies = http.createServer((req, res) => {
    res.setHeader('Set-Cookie', ['a=1', 'b=2'])
    res.end(req.headers.cookie ?? '')
  })
  const url = `http://127.0.0.1:${await listen(cookies)}/`
  const visit = async flag => Buffer.from((await post('/send', {...request, url, cookies: flag})).data, 'base64') + ''
  assert.equal(await visit(false), '')
  assert.equal(await visit('copy'), '')
  assert.equal(await visit(true), '')
  assert.equal(await visit('copy'), 'a=1; b=2')
  const {domain, name, path} = (await post('/cookies', {action: 'list'})).cookies[0]
  assert.deepEqual((await post('/cookies', {action: 'remove', cookie: {domain, name, path}})).cookies.length, 1)
  assert.deepEqual((await post('/cookies', {action: 'clear'})).cookies, [])
})

test('la terminal acepta las opciones de red y no lee la configuración de la app', async () => {
  const cli = fileURLToPath(new URL('../cli.js', import.meta.url))
  const run = (args, env) =>
    new Promise(resolve =>
      execFile(
        process.execPath,
        [cli, ...args],
        {cwd: dir, env: {...process.env, HOME: dir, ...env}},
        (error, out, err) => resolve({code: error?.code ?? 0, out, err})
      )
    )
  const url = `https://localhost:${mutual}/`
  const {url: address, seen} = await proxy()
  const [untrusted, insecure, client, viaProxy, bypassed, noCert, misplaced] = await Promise.all([
    run([url]),
    run(['-k', `https://localhost:${own}/`]),
    run(['--cacert', 'ca.pem', '--cert', 'cliente.p12', url], {CUYMAN_CERT_PASSPHRASE: 'frase'}),
    run(['--proxy', address, 'http://api.prueba.test/cli']),
    run(['--proxy', address, 'http://nada.invalid/'], {NO_PROXY: '*'}),
    run(['--key', 'cliente.key', url]),
    run(['list', 'x.json', '--proxy', address])
  ])
  assert.equal(untrusted.code, 1)
  assert.match(untrusted.err, /autoridad de confianza/)
  assert.equal(insecure.out, 'sin certificado /')
  assert.equal(client.out, 'cliente /')
  assert.equal(viaProxy.out, 'por proxy sin clave')
  assert.equal(bypassed.code, 1)
  assert.deepEqual(seen, ['GET http://api.prueba.test/cli'])
  assert.match(noCert.err, /--key junto con --cert/)
  assert.match(misplaced.err, /opciones de red requieren/)
})
