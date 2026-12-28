// OAuth 1.0, Hawk, EdgeGrid, ASAP y NTLM: ejemplos publicados, comparación con curl y un servidor NTLM de prueba.
import {test, before, after, afterEach} from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {constants, createVerify, generateKeyPairSync, verify} from 'node:crypto'
import {once} from 'node:events'
import http from 'node:http'
import net from 'node:net'
import {promisify} from 'node:util'
import {signAsap} from '../authorization.js'
import {send} from '../http.js'
import {liveConnections} from '../live.js'
import {validateLoad} from '../load-runner.js'
import {networkStore, normalize, setNetwork} from '../network.js'
import {authenticateMessage, md4, negotiateMessage, ntlmResponses} from '../ntlm.js'
import {cleanAuth, exportAuth, importAuth, newAuth} from '../public/auth.js'
import {generateCode} from '../public/codegen.js'
import {importCurl} from '../public/curl-import.js'
import {curl, importCollection, pair, prepare, request} from '../public/model.js'
import {signEdgeGrid, signHawk, signOauth1, strict} from '../signatures.js'

const signal = new AbortController().signal
const run = promisify(execFile)
const header = (r, name) => r.headers.find(([k]) => k.toLowerCase() === name)?.[1]
const plain = (method, url, extra) => ({method, url, headers: [], body: '', ...extra})
const make = (type, values) => ({...newAuth(type), ...values})
const text = response => Buffer.from(response.data, 'base64').toString()
const keys = kind => {
  const {privateKey, publicKey} = generateKeyPairSync(...kind)
  return {publicKey, privateKey, pem: privateKey.export({type: 'pkcs8', format: 'pem'})}
}
const rsa = keys(['rsa', {modulusLength: 2048}])
const ec = keys(['ec', {namedCurve: 'prime256v1'}])

// —— Servidor NTLM. Guarda el reto en la conexión, como IIS ——
const challenge = Buffer.from('0123456789abcdef', 'hex')
const row = (id, value) => {
  const data = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf16le')
  const head = Buffer.alloc(4)
  head.writeUInt16LE(id)
  head.writeUInt16LE(data.length, 2)
  return Buffer.concat([head, data])
}
const domainInfo = Buffer.concat([row(2, 'Domain'), row(1, 'Server'), row(0, '')])
function challengeMessage(info) {
  const head = Buffer.alloc(48)
  head.write('NTLMSSP\0', 'latin1')
  head.writeUInt32LE(2, 8)
  head.writeUInt32LE(48, 16)
  head.writeUInt32LE(0xa0880205, 20)
  challenge.copy(head, 24)
  head.writeUInt16LE(info.length, 40)
  head.writeUInt16LE(info.length, 42)
  head.writeUInt32LE(48, 44)
  return Buffer.concat([head, info])
}
function readAuthenticate(message) {
  const part = i => {
    const at = 12 + i * 8
    const offset = message.readUInt32LE(at + 4)
    return message.subarray(offset, offset + message.readUInt16LE(at))
  }
  const [lm, nt, domain, user, workstation] = [0, 1, 2, 3, 4].map(part)
  const name = value => value.toString('utf16le')
  return {lm, nt, domain: name(domain), user: name(user), workstation: name(workstation)}
}

const users = {Ana: 'clavé', Luis: 'clave'}
let base, proxy, ports
let hits = []
let tunnels = 0
let mode = {}
const servers = []
async function ntlm(req, res) {
  let body = ''
  for await (const chunk of req) body += chunk
  const [scheme, value] = (req.headers.authorization ?? '').split(' ')
  hits.push({port: req.socket.remotePort, method: req.method, body, scheme})
  const refuse = (...offers) => {
    if (mode.close) res.setHeader('Connection', 'close')
    res.setHeader('WWW-Authenticate', offers)
    res.writeHead(401).end('no')
  }
  const own = mode.scheme ?? 'NTLM'
  if (req.url === '/basic') return refuse('Basic realm="x"')
  if (!value) return refuse(own, 'Basic realm="x"')
  const message = Buffer.from(value, 'base64')
  if (message.readUInt32LE(8) === 1) {
    req.socket.challenged = true
    return refuse(own + ' ' + (mode.broken ? 'AAAA' : challengeMessage(mode.info ?? domainInfo).toString('base64')))
  }
  if (!req.socket.challenged) return refuse(own)
  const given = readAuthenticate(message)
  // La respuesta lleva dentro la fecha y el número aleatorio del cliente.
  const blob = given.nt.subarray(16)
  const expected = ntlmResponses(
    {user: given.user, domain: given.domain, secret: users[given.user] ?? ''},
    {challenge, info: blob.subarray(28, -4)},
    {nonce: blob.subarray(16, 24), time: blob.subarray(8, 16)}
  )
  if (!users[given.user] || !expected.nt.equals(given.nt)) return refuse(own)
  res.end(JSON.stringify({body, method: req.method, domain: given.domain, workstation: given.workstation}))
}

before(async () => {
  const web = http.createServer(ntlm)
  // El proxy atiende él mismo lo que llega sin túnel, y todos los nombres llevan a este equipo.
  const relay = http.createServer((req, res) => {
    req.url = new URL(req.url).pathname
    ntlm(req, res)
  })
  relay.on('connect', (req, client) => {
    tunnels++
    const upstream = net.connect(req.url.split(':')[1], '127.0.0.1', () => {
      client.write('HTTP/1.1 200 OK\r\n\r\n')
      upstream.pipe(client).pipe(upstream)
    })
    for (const socket of [client, upstream]) socket.on('error', () => socket.destroy())
  })
  for (const server of [web, relay]) {
    servers.push(server.listen(0, '127.0.0.1'))
    await once(server, 'listening')
  }
  ports = servers.map(s => s.address().port)
  ;[base, proxy] = ports.map(port => 'http://127.0.0.1:' + port)
  setNetwork(networkStore().read)
})
afterEach(() => {
  hits = []
  mode = {}
  tunnels = 0
  setNetwork(networkStore().read)
})
after(() => {
  for (const server of servers) {
    server.close()
    server.closeAllConnections()
  }
})

test('OAuth 1.0 coincide con los ejemplos del RFC 5849 y de Twitter', () => {
  const photos = make('oauth1', {
    user: 'dpf43f3p2l4k3l03',
    secret: 'kd94hf93k423kf44',
    token: 'nnch734d00sl2jdk',
    tokenSecret: 'pfkkdhi9sl3r4s00',
    realm: 'Photos'
  })
  // Ejemplo de OAuth Core 1.0, con la versión incluida.
  const vacation = plain('GET', 'http://photos.example.net/photos?file=vacation.jpg&size=original')
  const signed = signOauth1(vacation, photos, {nonce: 'kllo9940pd9333jh', timestamp: 1191242096})
  assert.match(header(signed, 'authorization'), /^OAuth realm="Photos", oauth_consumer_key="dpf43f3p2l4k3l03", /)
  assert.match(header(signed, 'authorization'), /oauth_signature="tR3%2BTy81lMeYAr%2FFid0kMTYa%2FWM%3D"$/)

  const twitter = make('oauth1', {
    user: 'xvz1evFS4wEEPTGEFPHBog',
    secret: 'kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw',
    token: '370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb',
    tokenSecret: 'LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE'
  })
  const tweet = plain('POST', 'https://api.twitter.com/1.1/statuses/update.json?include_entities=true', {
    headers: [['Content-Type', 'application/x-www-form-urlencoded']],
    body: 'status=Hello%20Ladies%20%2b%20Gentlemen%2c%20a%20signed%20OAuth%20request%21'
  })
  const fixed = {nonce: 'kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg', timestamp: 1318622958}
  assert.match(header(signOauth1(tweet, twitter, fixed), 'authorization'), /"hCtSmYh%2BiHYCEqBWrE7C7hYmtUk%3D"/)

  // En la URL la firma es la misma y no se envía la cabecera.
  const inUrl = signOauth1(vacation, {...photos, place: 'query'}, {nonce: 'kllo9940pd9333jh', timestamp: 1191242096})
  assert.equal(new URL(inUrl.url).searchParams.get('oauth_signature'), 'tR3+Ty81lMeYAr/Fid0kMTYa/WM=')
  assert.deepEqual(inUrl.headers, [])
})

test('OAuth 1.0 firma con RSA, sin firma y con el hash del cuerpo', () => {
  const auth = make('oauth1', {user: 'c', secret: rsa.pem.replaceAll('\n', '\\n'), method: 'RSA-SHA256'})
  const value = header(signOauth1(plain('GET', 'https://x.pe/a'), auth, {nonce: 'n', timestamp: 1}), 'authorization')
  const rows =
    'oauth_consumer_key=c&oauth_nonce=n&oauth_signature_method=RSA-SHA256&oauth_timestamp=1&oauth_version=1.0'
  const signature = decodeURIComponent(/oauth_signature="([^"]+)"/.exec(value)[1])
  const text = ['GET', 'https://x.pe/a', rows].map(strict).join('&')
  assert.ok(createVerify('sha256').update(text).verify(rsa.publicKey, signature, 'base64'))
  for (const secret of ['nada', ec.pem])
    assert.throws(() => signOauth1(plain('GET', 'https://x.pe/a'), {...auth, secret}), /clave privada RSA/)

  const open = make('oauth1', {user: 'c', secret: 'a&b', tokenSecret: 'd', method: 'PLAINTEXT'})
  assert.match(header(signOauth1(plain('GET', 'https://x.pe'), open), 'authorization'), /signature="a%2526b%26d"/)

  // Ejemplo del borrador de oauth_body_hash.
  const hashed = make('oauth1', {user: 'c', secret: 's', bodyHash: 'true'})
  const post = plain('POST', 'https://x.pe', {body: 'Hello World!'})
  assert.match(header(signOauth1(post, hashed), 'authorization'), /body_hash="Lve95gjOVATpfV8EL5X4nxwjKHE%3D"/)
  assert.doesNotMatch(header(signOauth1({...post, body: ''}, hashed), 'authorization'), /body_hash/)
})

test('Hawk coincide con los ejemplos de su documentación', () => {
  const auth = make('hawk', {
    user: 'dh37fgj492je',
    secret: 'werxhqb98rpaxn39848xrunpaw3489ruxnpa98w4rxn',
    ext: 'some-app-ext-data'
  })
  const fixed = {nonce: 'j4h3g2', timestamp: 1353832234}
  const url = 'http://example.com:8000/resource/1?b=1&a=2'
  assert.equal(
    header(signHawk(plain('GET', url), auth, fixed), 'authorization'),
    'Hawk id="dh37fgj492je", ts="1353832234", nonce="j4h3g2", ext="some-app-ext-data", mac="6R4rV5iE+NPoym+WwjeHzjAGXUtLNIxmo1vpMofpLAE="'
  )
  const body = {headers: [['Content-Type', 'text/plain; charset=utf-8']], body: 'Thank you for flying Hawk'}
  const signed = header(signHawk(plain('POST', url, body), {...auth, payloadHash: 'true'}, fixed), 'authorization')
  assert.match(signed, /hash="Yi9LfIIFRtBEPt74PVmbTF\/xVAwPn7ub15ePICfgnuY="/)
  assert.match(signed, /mac="aSe1DERmZuRl3pI36\/9BdZmnErTw3sNzOOAUlfeKjVw="/)
})

test('EdgeGrid coincide con los casos de prueba de Akamai', () => {
  const auth = make('edgegrid', {
    user: 'akab-client-token-xxx-xxxxxxxxxxxxxxxx',
    accessToken: 'akab-access-token-xxx-xxxxxxxxxxxxxxxx',
    secret: 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx=',
    headersToSign: 'X-Test1, X-Test2,X-Test3',
    maxBody: '2048'
  })
  const fixed = {nonce: 'nonce-xx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', timestamp: '20140321T19:34:21+0000'}
  const host = 'https://akaa-baseurl-xxxxxxxxxxx-xxxxxxxxxxxxx.luna.akamaiapis.net'
  const cases = [
    ['GET', '/', '', [], 'tL+y4hxyHxgWVD30X3pWnGKHcPzmrIF+LThiAOhMxYU='],
    ['GET', '/testapi/v1/t1?p1=1&p2=2', '', [], 'hKDH1UlnQySSHjvIcZpDMbQHihTQ0XyVAKZaApabdeA='],
    ['POST', '/testapi/v1/t3', 'datadatadatadatadatadatadatadata', [], 'hXm4iCxtpN22m4cbZb4lVLW5rhX8Ca82vCFqXzSTPe4='],
    ['POST', '/testapi/v1/t3', 'd'.repeat(2049), [], '6Q6PiTipLae6n4GsSIDTCJ54bEbHUBp+4MUXrbQCBoY='],
    ['POST', '/testapi/v1/t3', 'd'.repeat(2048), [], '6Q6PiTipLae6n4GsSIDTCJ54bEbHUBp+4MUXrbQCBoY='],
    ['POST', '/testapi/v1/t6', '', [], '1gEDxeQGD5GovIkJJGcBaKnZ+VaPtrc4qBUHixjsPCQ='],
    ['GET', '/testapi/v1/t4', '', [['X-Test1', 'test-simple-header']], '8F9AybcRw+PLxnvT+H0JRkjROrrUgsxJTnRXMzqvcwY='],
    [
      'GET',
      '/testapi/v1/t4',
      '',
      [['X-Test1', '"     test-header-with-spaces     "']],
      'ucq2AbjCNtobHfCTuS38fdkl5UDdWHZhQX46fYR8CqI='
    ],
    [
      'GET',
      '/testapi/v1/t4',
      '',
      [['X-Test1', '     first-thing      second-thing']],
      'WtnneL539UadAAOJwnsXvPqT4Kt6z7HMgBEwAFpt3+c='
    ],
    [
      'GET',
      '/testapi/v1/t4',
      '',
      [
        ['X-Test2', 't2'],
        ['X-Test1', 't1'],
        ['X-Test3', 't3']
      ],
      'Wus73Nx8jOYM+kkBFF2q8D1EATRIMr0WLWwpLBgkBqY='
    ],
    [
      'GET',
      '/testapi/v1/t5',
      '',
      [
        ['X-Test2', 't2'],
        ['X-Test1', 't1'],
        ['X-Test3', 't3'],
        ['X-Extra', "this won't be included"]
      ],
      'Knd/jc0A5Ghhizjayr0AUUvl2MZjBpS3FDSzvtq4Ixc='
    ],
    ['PUT', '/testapi/v1/t6', 'PPPPPPPPPPPPPPPPPPPPPPPPPPPPPPP', [], 'GNBWEYSEWOLtu+7dD52da2C39aX/Jchpon3K/AmBqBU=']
  ]
  for (const [method, path, body, headers, expected] of cases) {
    const signed = signEdgeGrid({method, url: host + path, headers, body}, auth, fixed)
    assert.ok(
      header(signed, 'authorization').endsWith(';signature=' + expected),
      [method, path, body.length, header(signed, 'authorization').split('signature=')[1], expected].join(' ')
    )
  }
  assert.match(
    header(signEdgeGrid(plain('GET', host), auth), 'authorization'),
    /timestamp=\d{8}T\d\d:\d\d:\d\d\+0000;nonce=/
  )
  assert.throws(() => signEdgeGrid(plain('GET', host), {...auth, maxBody: 'x'}), /número de bytes/)
})

test('ASAP firma un JWT con sus campos y admite claves en una dirección data:', () => {
  const auth = make('asap', {issuer: 'svc', audience: 'api', kid: 'svc/1', secret: rsa.pem, claims: '{"rol":"a"}'})
  const read = token => token.split('.').map(part => Buffer.from(part, 'base64url'))
  const [head, body, signature] = read(signAsap(auth, 1_700_000_000_500))
  assert.deepEqual(JSON.parse(head), {alg: 'RS256', typ: 'JWT', kid: 'svc/1'})
  const {jti, ...claims} = JSON.parse(body)
  assert.match(jti, /^[\da-f-]{36}$/)
  assert.deepEqual(claims, {iss: 'svc', sub: 'svc', aud: 'api', iat: 1_700_000_000, exp: 1_700_003_600, rol: 'a'})
  const signed = Buffer.from([head, body].map(part => part.toString('base64url')).join('.'))
  assert.ok(verify('sha256', signed, {key: rsa.publicKey, padding: constants.RSA_PKCS1_PADDING}, signature))

  const der = ec.privateKey.export({type: 'pkcs8', format: 'der'}).toString('base64')
  const secret = `data:application/pkcs8;kid=${encodeURIComponent('svc/1')};base64,${der}`
  for (const value of [secret, `"${encodeURI(secret)}"`])
    assert.equal(read(signAsap({...auth, algorithm: 'ES256', secret: value})).length, 3)
  assert.throws(() => signAsap({...auth, secret: 'data:rota'}), /No se pudo firmar/)
  assert.throws(() => signAsap({...auth, expires: 'x'}), /número de segundos/)
  assert.throws(() => signAsap({...auth, claims: '[]'}), /objeto JSON/)
})

test('NTLM coincide con los ejemplos de MS-NLMP y MD4 con los del RFC 1320', () => {
  const sums = {
    '': '31d6cfe0d16ae931b73c59d7e0c089c0',
    abc: 'a448017aaf21d8525fc10ae87aa6729d',
    'message digest': 'd9130a8164549fe818874806e1c7014b',
    '12345678901234567890123456789012345678901234567890123456789012345678901234567890':
      'e33b4ddc9c38f2199c3e7b164fcc0536'
  }
  for (const [value, sum] of Object.entries(sums)) assert.equal(md4(Buffer.from(value)).toString('hex'), sum)
  const {nt, lm} = ntlmResponses(
    {user: 'User', domain: 'Domain', secret: 'Password'},
    {challenge, info: domainInfo},
    {nonce: Buffer.alloc(8, 0xaa), time: Buffer.alloc(8)}
  )
  assert.equal(nt.subarray(0, 16).toString('hex'), '68cd0ab851e51c96aabc927bebef6a1c')
  assert.equal(lm.toString('hex'), '86c35097ac9cec102554764a57cccc19aaaaaaaaaaaaaaaa')
  assert.equal(negotiateMessage().toString('latin1', 0, 8), 'NTLMSSP\0')
})

const ana = {type: 'ntlm', user: 'Ana', secret: 'clavé', domain: 'EMPRESA', workstation: 'MAC'}
test('NTLM termina en una sola conexión y envía el cuerpo una vez aceptado', async () => {
  // curl confirma que el servidor de prueba comprueba bien las credenciales. Solo admite contraseñas ASCII.
  const official = password => run('curl', ['-s', '-m', '5', '--ntlm', '-u', 'EMPRESA\\Luis:' + password, base + '/a'])
  assert.equal(JSON.parse((await official('clave')).stdout).domain, 'EMPRESA')
  assert.equal((await official('otra')).stdout, 'no')
  hits = []
  const post = plain('POST', base + '/a', {body: 'hola', headers: [['Content-Type', 'text/plain']]})
  const good = await send({...post, auth: ana}, signal)
  assert.deepEqual(JSON.parse(text(good)), {body: 'hola', method: 'POST', domain: 'EMPRESA', workstation: 'MAC'})
  assert.deepEqual(
    hits.map(hit => hit.body),
    ['hola', '', 'hola']
  )
  assert.equal(hits[1].port, hits[2].port)
  const bad = await send({...post, auth: {...ana, secret: 'otra'}}, signal)
  assert.equal(bad.status, 401)

  // VS Code cambia http.request y no respeta el agente. La conexión se tiene que conservar igual.
  const {request: original} = http
  http.request = (...args) =>
    original(...args.map(arg => (arg?.agent && !(arg instanceof URL) ? {...arg, agent: false} : arg)))
  try {
    hits = []
    assert.equal((await send({...post, auth: ana}, signal)).status, 200)
    assert.equal(hits[1].port, hits[2].port)
  } finally {
    http.request = original
  }

  // DOMINIO\usuario, la fecha que manda el servidor y el nombre Negotiate.
  mode = {scheme: 'Negotiate', info: Buffer.concat([row(7, Buffer.alloc(8, 1)), domainInfo])}
  const windows = await send({...post, auth: {type: 'ntlm', user: 'EMPRESA\\Ana', secret: 'clavé'}}, signal)
  assert.equal(JSON.parse(text(windows)).domain, 'EMPRESA')
  assert.equal(hits.at(-1).scheme, 'Negotiate')
})

test('NTLM pasa por un proxy y explica los fallos', async () => {
  const config = normalize({proxy: {mode: 'manual', url: proxy}})
  setNetwork(() => config)
  const get = path => send({...plain('GET', base + path), auth: ana, timeout: 5}, signal)
  const url = `http://interno.test:${ports[0]}/a`
  const reply = await send({...plain('GET', url), auth: ana, timeout: 5}, signal)
  assert.equal(JSON.parse(text(reply)).domain, 'EMPRESA')
  assert.equal(tunnels, 1)
  assert.equal(hits[1].port, hits[2].port)

  setNetwork(networkStore().read)
  assert.equal((await get('/basic')).status, 401) // Sin NTLM en la oferta se muestra la respuesta.
  mode = {broken: true}
  await assert.rejects(get('/a'), /reto NTLM/)
  mode = {close: true}
  await assert.rejects(get('/a'), /cerró la conexión/)
  assert.throws(() => authenticateMessage(ana, Buffer.alloc(40)), /reto NTLM/)
})

test('las pruebas de carga y las conexiones en vivo rechazan lo que no pueden usar', async () => {
  assert.throws(() => validateLoad({...plain('GET', base), auth: ana, timeout: 5}), /no admite NTLM/)
  const live = liveConnections()
  const connect = (kind, url, type) => {
    const res = Object.assign(new http.ServerResponse({method: 'POST'}), {assignSocket() {}})
    return live.connect({kind, url, auth: make(type, {user: 'a', secret: 'b'}), timeout: 2}, res)
  }
  await assert.rejects(connect('ws', 'ws://127.0.0.1:1', 'ntlm'), /WebSocket no admite autorización NTLM/)
  await assert.rejects(connect('io', 'http://127.0.0.1:1', 'hawk'), /Socket\.IO no admite autorización Hawk/)
  await assert.rejects(connect('grpc', 'grpc://127.0.0.1:1', 'oauth1'), /gRPC no admite autorización OAuth 1\.0/)
})

const cases = [
  {type: 'oauth1', user: 'c', secret: '{{s}}', token: 't', tokenSecret: '{{ts}}', place: 'query', bodyHash: 'true'},
  {type: 'oauth1', user: 'c', secret: '{{pem}}', method: 'RSA-SHA512', realm: 'r', callback: 'oob', verifier: 'v'},
  {type: 'ntlm', user: 'ana', secret: '{{s}}', domain: 'D', workstation: 'W'},
  {type: 'hawk', user: 'id', secret: '{{s}}', algorithm: 'sha1', ext: 'e', app: 'a', delegation: 'd'},
  {type: 'hawk', user: 'id', secret: '{{s}}', payloadHash: 'true'},
  {type: 'asap', issuer: 'i', audience: 'a', kid: 'k', secret: '{{pem}}', algorithm: 'ES384', claims: '{"a":1}'},
  {type: 'edgegrid', user: 'ct', accessToken: 'at', secret: '{{s}}', headersToSign: 'x-a,x-b', maxBody: '2048'}
].map(({type, ...values}) => make(type, values))

test('los tipos nuevos van y vuelven de Postman sin las credenciales literales', () => {
  for (const auth of cases) assert.deepEqual(importAuth(JSON.parse(JSON.stringify(exportAuth(auth))).auth), auth)
  const field = (auth, key) => exportAuth(auth).auth[auth.type].find(f => f.key === key)
  assert.deepEqual(field(cases[0], 'addParamsToHeader'), {key: 'addParamsToHeader', value: false, type: 'boolean'})
  assert.equal(field(cases[1], 'privateKey').value, '{{pem}}')
  assert.equal(field(cases[1], 'consumerSecret'), undefined)
  const literal = make('oauth1', {user: 'c', secret: 'visible', tokenSecret: 'visible'})
  assert.ok(!JSON.stringify([exportAuth(literal), cleanAuth(literal)]).includes('visible'))
  // Una colección de Postman ya no pierde estas autorizaciones.
  const item = {name: 'a', request: {method: 'GET', url: 'https://x.pe', auth: exportAuth(cases[3]).auth}}
  const {collection, warnings} = importCollection({info: {name: 'c'}, item: [item]})
  assert.deepEqual(collection.items[0].auth, cases[3])
  assert.ok(![...warnings].some(warning => /hawk/i.test(warning)))
})

test('cURL y el código llevan NTLM o avisan de la firma que falta', () => {
  const imported = importCurl("curl --ntlm -u 'EMPRESA\\Ana:cl:ave' https://x.pe/a").r
  assert.deepEqual(imported.auth, make('ntlm', {user: 'Ana', secret: 'cl:ave', domain: 'EMPRESA'}))
  const ready = auth => {
    const r = request('x', 'GET', 'https://x.pe/a')
    r.auth = auth
    return prepare(r, {vars: ['s', 'ts', 'pem'].map(name => pair(name, 'v'))}, 5)
  }
  assert.deepEqual(importCurl(curl(ready(imported.auth))).r.auth, imported.auth)
  assert.match(generateCode('curl', ready(cases[5])), /-H 'Authorization: Bearer '"\$TOKEN"/)
  const command = generateCode('curl', ready(cases[0]))
  assert.match(command, /^# Falta la autorización OAuth 1\.0/)
  assert.equal(importCurl(command).r.url, 'https://x.pe/a')
  for (const language of ['js', 'python', 'java']) {
    assert.match(generateCode(language, ready(cases[2])), /(\/\/|#) Falta la autorización NTLM/)
    assert.match(generateCode(language, ready(cases[6])), /(\/\/|#) Falta la autorización Akamai EdgeGrid/)
  }
})
