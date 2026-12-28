// Autorizaciones: vectores publicados, comparación con curl y un proveedor de OAuth 2.0 de prueba.
import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {createHash, createHmac, createVerify, generateKeyPairSync, verify, constants} from 'node:crypto'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {promisify} from 'node:util'
import {mkdtemp, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {agentSession, manageAccess} from '../agent-access.js'
import {accessToken, answerDigest, oauthLogin, signAws, signJwt} from '../authorization.js'
import {runCollection} from '../client.js'
import {send} from '../http.js'
import {runLoad, validateLoad} from '../load-runner.js'
import {authSource, cleanAuth, exportAuth, importAuth, newAuth, withAuth} from '../public/auth.js'
import {importCurl} from '../public/curl-import.js'
import {
  curl,
  exportCollection,
  importCollection,
  pair,
  prepare,
  request,
  storable,
  storableCollection
} from '../public/model.js'
import {createServer as createApp} from '../server.js'

const signal = new AbortController().signal
const md5 = text => createHash('md5').update(text).digest('hex')
const header = (r, name) => r.headers.find(([k]) => k.toLowerCase() === name)?.[1]
const wire = (auth, url = base + '/eco', vars = []) => {
  const r = request('Prueba', 'GET', url)
  r.auth = {...newAuth(auth.type), ...auth}
  return prepare(r, {vars}, 5)
}
const read = response => JSON.parse(Buffer.from(response.data, 'base64').toString('utf8'))
const run = promisify(execFile)

let base, other
let hits = []
const servers = []
const users = {ana: 'clave'}
function digest(req, res) {
  const nonce = 'abc123'
  const given = Object.fromEntries(
    [...(req.headers.authorization ?? '').matchAll(/(\w+)="?([^",]+)"?/g)].map(([, k, v]) => [k, v])
  )
  const ha1 = md5(given.username + ':privado:' + users[given.username])
  const ha2 = md5(req.method + ':' + req.url)
  if (given.response === md5([ha1, nonce, given.nc, given.cnonce, 'auth', ha2].join(':'))) return res.end('{"ok":true}')
  res.setHeader('WWW-Authenticate', `Basic realm="x", Digest realm="privado", nonce="${nonce}", qop="auth"`)
  res.writeHead(401).end('{"ok":false}')
}
const issued = {count: 0, codes: new Map()}
async function token(req, res, form) {
  hits.push({token: true, form: Object.fromEntries(form), authorization: req.headers.authorization})
  const reply = (status, value) =>
    res.writeHead(status, {'content-type': 'application/json'}).end(JSON.stringify(value))
  const client = req.headers.authorization
    ? Buffer.from(req.headers.authorization.slice(6), 'base64').toString()
    : form.get('client_id') + ':' + (form.get('client_secret') ?? '')
  if (client === 'malo:x') return reply(401, {error: 'invalid_client', error_description: 'Cliente desconocido'})
  const grant = form.get('grant_type')
  if (grant === 'authorization_code') {
    const saved = issued.codes.get(form.get('code'))
    const challenge = createHash('sha256').update(form.get('code_verifier')).digest('base64url')
    if (!saved || saved.challenge !== challenge || saved.redirect !== form.get('redirect_uri'))
      return reply(400, {error: 'invalid_grant'})
  }
  if (grant === 'refresh_token' && form.get('refresh_token') === 'gastado') return reply(400, {error: 'invalid_grant'})
  reply(200, {
    access_token: 'token-' + ++issued.count,
    token_type: 'Bearer',
    expires_in: form.get('scope') === 'corto' ? 0.05 : 3600,
    ...(grant === 'authorization_code' ? {refresh_token: issued.refresh ?? 'renovar'} : {})
  })
}

before(async () => {
  const handler = async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const url = new URL(req.url, 'http://x')
    if (url.pathname === '/digest') return digest(req, res)
    if (url.pathname === '/token') return token(req, res, new URLSearchParams(body))
    if (url.pathname === '/salto') return res.writeHead(302, {location: other + '/eco'}).end()
    if (url.pathname === '/cerca') return res.writeHead(302, {location: '/eco?b=2&a=1'}).end()
    hits.push({url: req.url, headers: req.headers, body})
    res.end(JSON.stringify({url: req.url, headers: req.headers, body}))
  }
  for (let i = 0; i < 2; i++) {
    const server = createServer(handler).listen(0, '127.0.0.1')
    await once(server, 'listening')
    servers.push(server)
  }
  ;[base, other] = servers.map(s => 'http://127.0.0.1:' + s.address().port)
})
after(() => servers.forEach(s => s.close()))

test('API key va en la cabecera o en la URL y resuelve variables', async () => {
  const vars = [pair('clave', 'a b&c')]
  const inHeader = wire({type: 'apikey', key: 'X-Mi-Id', secret: '{{clave}}'}, base + '/eco?x=1', vars)
  assert.equal(header(inHeader, 'x-mi-id'), 'a b&c')
  const inUrl = wire({type: 'apikey', key: 'k', secret: '{{clave}}', place: 'query'}, base + '/eco?x=1#fin', vars)
  assert.equal(inUrl.url, base + '/eco?x=1&k=a%20b%26c#fin')
  assert.throws(() => wire({type: 'apikey', key: '', secret: 'x'}), /Completa las credenciales/)
  const r = request('x', 'GET', base)
  r.headers = [pair('x-mi-id', '1')]
  r.auth = {...newAuth('apikey'), key: 'X-Mi-Id', secret: 's'}
  assert.throws(() => prepare(r), /X-Mi-Id ya existe/)
  // Una cabecera con nombre propio tampoco sale hacia otro origen.
  const jumped = read(await send({...inHeader, url: base + '/salto', redirects: true}, signal))
  assert.equal(jumped.headers['x-mi-id'], undefined)
})

test('Digest responde al reto con los vectores del RFC 7616 y con un servidor real', async () => {
  const challenge = [
    'qop="auth, auth-int", nonce="7ypf/xlj9XXwfDPEoM4URrv/xwf94BcCAzFZH4GiTo0v"',
    'opaque="FQhe/qaU925kfnzjCev0ciny7QMkPqMAFRtzCUYo5tdS"'
  ].join(', ')
  const cnonce = 'f2/wE4q74E6zIJEtWaHKaf5wv/H5QzzpXusqGemxURZJ'
  const mufasa = {user: 'Mufasa', secret: 'Circle of Life'}
  const r = {method: 'GET', url: 'http://www.example.org/dir/index.html', headers: [], body: ''}
  const answer = algorithms => {
    const rows = algorithms.map(a => [
      'WWW-Authenticate',
      `Digest realm="http-auth@example.org", ${challenge}, algorithm=${a}`
    ])
    return header(answerDigest(r, mufasa, rows, cnonce), 'authorization')
  }
  assert.match(answer(['MD5']), /response="8ca523f5e9506fed4657c9700eebdbec"/)
  const best = answer(['MD5', 'SHA-256'])
  assert.match(best, /response="753927fa0e85d155564e2e272a28d1802ca10daf4496794697cf8db5856cb6c1"/)
  assert.match(best, /algorithm=SHA-256, opaque="FQhe[^"]+", qop=auth, nc=00000001/)
  assert.equal(
    answerDigest(r, mufasa, [['WWW-Authenticate', 'Digest realm="x", nonce="1", algorithm=RARO']]),
    undefined
  )

  const good = await send(wire({type: 'digest', user: 'ana', secret: 'clave'}, base + '/digest?a=1'), signal)
  assert.equal(good.status, 200)
  const bad = await send(wire({type: 'digest', user: 'ana', secret: 'otra'}, base + '/digest'), signal)
  assert.equal(bad.status, 401)
  assert.throws(() => validateLoad(wire({type: 'digest', user: 'a', secret: 'b'})), /Digest/)
})

test('AWS Signature coincide con el ejemplo de la suite de AWS', () => {
  const keys = {user: 'AKIDEXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', region: 'us-east-1'}
  const now = new Date('2015-08-30T12:36:00Z')
  const vanilla = {method: 'GET', url: 'https://example.amazonaws.com/', headers: [], body: ''}
  assert.match(
    header(signAws(vanilla, {...keys, service: 'service'}, now), 'authorization'),
    /SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31$/
  )
  const listUsers = {
    method: 'GET',
    url: 'https://iam.amazonaws.com/?Action=ListUsers&Version=2010-05-08',
    headers: [['Content-Type', 'application/x-www-form-urlencoded; charset=utf-8']],
    body: ''
  }
  assert.match(
    header(signAws(listUsers, {...keys, service: 'iam'}, now), 'authorization'),
    /Signature=5d672d79c15b13162d9279b0855cfba6789a8edb4c82c400e06b5924a6f2b5d7$/
  )
})

test('AWS Signature firma lo mismo que curl, también tras una redirección', async () => {
  const auth = {type: 'awsv4', user: 'AKID', secret: 'secreto', region: 'sa-east-1', service: 'execute-api'}
  const url = base + '/eco/ruta?b=2&a=1&vac%C3%ADo=%20'
  const args = ['-s', '--aws-sigv4', 'aws:amz:sa-east-1:execute-api', '-u', 'AKID:secreto', url]
  const theirs = JSON.parse((await run('curl', args)).stdout)
  const date = theirs.headers['x-amz-date'].replace(/(....)(..)(..)T(..)(..)(..)Z/, '$1-$2-$3T$4:$5:$6Z')
  const ours = signAws({method: 'GET', url, headers: [], body: ''}, auth, new Date(date))
  const signature = text => /Signature=(\w+)/.exec(text)[1]
  assert.equal(signature(header(ours, 'authorization')), signature(theirs.headers.authorization))

  hits = []
  const reply = await send({...wire(auth, base + '/cerca'), redirects: true}, signal)
  assert.equal(reply.url, base + '/eco?b=2&a=1')
  assert.match(read(reply).headers.authorization, /^AWS4-HMAC-SHA256 Credential=AKID\/\d{8}\/sa-east-1\/execute-api/)
  const away = read(await send({...wire(auth, base + '/salto'), redirects: true}, signal))
  assert.equal(away.headers.authorization, undefined)
  assert.equal(away.headers['x-amz-date'], undefined)
})

test('JWT firma con secreto, RSA, curva elíptica y Ed25519', () => {
  const payload = '{"sub": "ana", "iat": 1}'
  const decode = part => JSON.parse(Buffer.from(part, 'base64url'))
  const make = auth => signJwt({...newAuth('jwt'), payload, ...auth}).split('.')
  const [head, body, signature] = make({secret: 'secreto', header: '{"kid": "7"}'})
  assert.deepEqual(decode(head), {alg: 'HS256', typ: 'JWT', kid: '7'})
  assert.deepEqual(decode(body), {sub: 'ana', iat: 1})
  assert.equal(
    signature,
    createHmac('sha256', 'secreto')
      .update(head + '.' + body)
      .digest('base64url')
  )
  const encoded = make({
    secret: Buffer.from('secreto').toString('base64'),
    secretBase64: 'true',
    header: '{"kid": "7"}'
  })
  assert.equal(encoded[2], signature)

  const pem = key => key.export({type: 'pkcs8', format: 'pem'})
  const rsa = generateKeyPairSync('rsa', {modulusLength: 2048})
  // El campo de una variable quita los saltos de línea de la clave.
  const flat = pem(rsa.privateKey).replaceAll('\n', ' ')
  for (const secret of [flat, pem(rsa.privateKey).replaceAll('\n', '\\n')]) {
    const [h, p, s] = make({algorithm: 'RS256', secret})
    const check = createVerify('sha256').update(h + '.' + p)
    assert.ok(check.verify(rsa.publicKey, s, 'base64url'))
  }
  const pss = make({algorithm: 'PS384', secret: flat})
  const options = {key: rsa.publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 48}
  const signed = parts => [Buffer.from(parts[0] + '.' + parts[1]), Buffer.from(parts[2], 'base64url')]
  assert.ok(verify('sha384', signed(pss)[0], options, signed(pss)[1]))
  const ec = generateKeyPairSync('ec', {namedCurve: 'P-256'})
  const es = make({algorithm: 'ES256', secret: pem(ec.privateKey)})
  assert.ok(verify('sha256', signed(es)[0], {key: ec.publicKey, dsaEncoding: 'ieee-p1363'}, signed(es)[1]))
  const ed = generateKeyPairSync('ed25519')
  const eddsa = make({algorithm: 'EdDSA', secret: pem(ed.privateKey)})
  assert.ok(verify(null, signed(eddsa)[0], ed.publicKey, signed(eddsa)[1]))

  assert.throws(() => make({algorithm: 'ES384', secret: pem(ec.privateKey)}), /corresponda a ES384/)
  assert.throws(() => make({algorithm: 'RS256', secret: 'no es una clave'}), /corresponda a RS256/)
  assert.throws(() => make({secret: 'x', payload: '[1]'}), /el contenido debe ser un objeto JSON/)
})

test('JWT se envía en la cabecera o en la URL, sin mostrar el token en la dirección final', async () => {
  const auth = {type: 'jwt', secret: 's', payload: '{"n": {{n}}}'}
  const vars = [pair('n', '5')]
  const inHeader = read(await send(wire({...auth, prefix: 'JWT'}, base + '/eco', vars), signal))
  assert.match(inHeader.headers.authorization, /^JWT ey/)
  const reply = await send(
    {...wire({...auth, place: 'query', key: 't'}, base + '/cerca', vars), redirects: true},
    signal
  )
  assert.match(read(reply).url, /^\/eco\?b=2&a=1&t=ey/)
  assert.equal(reply.url, base + '/eco?b=2&a=1')
})

const client = extra => ({type: 'oauth2', tokenUrl: base + '/token', clientId: 'id:1', secret: 'se creto', ...extra})
test('OAuth 2.0 pide el token una vez, lo reutiliza y lo renueva al caducar', async () => {
  hits = []
  const payload = wire(client({scope: 'leer', audience: 'api'}))
  const replies = await Promise.all([1, 2, 3].map(() => send(payload, signal)))
  const asked = hits.filter(h => h.token)
  assert.equal(asked.length, 1)
  assert.deepEqual(asked[0].form, {grant_type: 'client_credentials', scope: 'leer', audience: 'api'})
  assert.equal(Buffer.from(asked[0].authorization.slice(6), 'base64').toString(), 'id%3A1:se+creto')
  assert.equal(new Set(replies.map(r => read(r).headers.authorization)).size, 1)
  assert.match(read(replies[0]).headers.authorization, /^Bearer token-\d+$/)

  hits = []
  const short = wire(client({scope: 'corto', clientAuth: 'body', place: 'query'}))
  const first = read(await send(short, signal)).url
  assert.match(first, /\?access_token=token-\d+$/)
  await new Promise(resolve => setTimeout(resolve, 80))
  assert.notEqual(read(await send(short, signal)).url, first)
  const forms = hits.filter(h => h.token)
  assert.equal(forms.length, 2)
  assert.equal(forms[0].form.client_secret, 'se creto')
  assert.equal(forms[0].authorization, undefined)

  hits = []
  await send(wire(client({grant: 'password', user: 'ana', password: 'clave'})), signal)
  assert.deepEqual(hits[0].form, {grant_type: 'password', username: 'ana', password: 'clave'})
})

test('OAuth 2.0 explica los rechazos sin mostrar el secreto y pide iniciar sesión cuando hace falta', async () => {
  const wrong = wire(client({clientId: 'malo', secret: 'x', clientAuth: 'body'}))
  await assert.rejects(send(wrong, signal), error => {
    assert.match(error.message, /respondió 401 sin entregar un token\. invalid_client · Cliente desconocido/)
    return true
  })
  const code = wire(client({grant: 'authorization_code', authUrl: base + '/entrar'}))
  await assert.rejects(send(code, signal), /pulsa «Obtener token»/)
  // La carga falla antes de medir, con el mismo mensaje.
  await assert.rejects(runLoad(wrong, {users: 1, iterations: 1}), /invalid_client/)
  await assert.rejects(accessToken({...wrong.auth, tokenUrl: 'ftp://x'}, {send, signal, timeout: 2}), /http:\/\//)
})

test('la app inicia sesión con código y PKCE, guarda el token en el servidor y permite olvidarlo', async t => {
  let opened
  const app = createApp({openUrl: url => (opened = new URL(url))})
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => app.close())
  const origin = 'http://127.0.0.1:' + app.address().port
  const page = await (await fetch(origin)).text()
  const key = /name="cuyman" content="([^"]+)"/.exec(page)[1]
  const post = async (path, body, site = 'same-origin') => {
    const headers = {'Content-Type': 'application/json', 'X-CuyMan': key, Origin: origin, 'Sec-Fetch-Site': site}
    const res = await fetch(origin + path, {method: 'POST', headers, body: JSON.stringify(body)})
    return {status: res.status, ...(await res.json())}
  }
  const auth = wire(client({grant: 'authorization_code', authUrl: base + '/entrar?tema=1', scope: 'todo'})).auth
  assert.equal((await post('/oauth', {action: 'status', auth})).state, 'none')
  assert.equal((await post('/oauth', {action: 'get', auth}, 'cross-site')).status, 403)
  const {login} = await post('/oauth', {action: 'get', auth})
  const query = opened.searchParams
  assert.equal(query.get('tema'), '1')
  assert.equal(query.get('redirect_uri'), origin + '/oauth/callback')
  assert.equal(query.get('code_challenge_method'), 'S256')
  assert.equal(query.get('state'), login)
  issued.codes.set('codigo', {challenge: query.get('code_challenge'), redirect: query.get('redirect_uri')})

  const forged = await fetch(origin + '/oauth/callback?code=codigo&state=otro')
  assert.equal(forged.status, 400)
  const waiting = post('/oauth', {action: 'wait', login})
  const done = await fetch(origin + '/oauth/callback?code=codigo&state=' + login)
  assert.equal(done.status, 200)
  assert.match(await done.text(), /Sesión iniciada/)
  const status = await waiting
  assert.equal(status.state, 'ready')
  assert.equal(status.renewable, true)
  assert.ok(!JSON.stringify(status).includes('token-'))
  // El mismo regreso no sirve dos veces.
  assert.equal((await fetch(origin + '/oauth/callback?code=codigo&state=' + login)).status, 400)

  const payload = wire(client({grant: 'authorization_code', authUrl: base + '/entrar?tema=1', scope: 'todo'}))
  assert.match(read(await post('/send', payload)).headers.authorization, /^Bearer token-/)
  assert.equal((await post('/oauth', {action: 'forget', auth})).state, 'none')
  assert.match((await post('/send', payload)).error, /Obtener token/)

  // Un permiso denegado llega a la app como texto, sin interpretar su HTML.
  const second = await post('/oauth', {action: 'get', auth})
  const failed = post('/oauth', {action: 'wait', login: second.login})
  const denied = await fetch(
    `${origin}/oauth/callback?state=${second.login}&error=access_denied&error_description=<b>no</b>`
  )
  assert.equal(denied.status, 400)
  assert.match(await denied.text(), /&lt;b&gt;no&lt;\/b&gt;/)
  assert.match((await failed).error, /access_denied/)
})

test('una sesión iniciada en el navegador se renueva sola y pide entrar otra vez si la rechazan', async () => {
  let url
  const login = oauthLogin({send, waitMs: 40, open: address => (url = new URL(address).searchParams)})
  const payload = wire(client({grant: 'authorization_code', authUrl: base + '/entrar', scope: 'corto'}))
  const context = {port: 1, signal}
  const enter = async refresh => {
    const {login: state} = await login.handle({action: 'get', auth: payload.auth}, context)
    issued.refresh = refresh
    issued.codes.set('corto', {challenge: url.get('code_challenge'), redirect: url.get('redirect_uri')})
    const waiting = login.handle({action: 'wait', login: state}, context)
    await login.callback(new URLSearchParams({code: 'corto', state}))
    return waiting
  }
  assert.equal((await enter('renovar')).renewable, true)
  await new Promise(resolve => setTimeout(resolve, 80))
  hits = []
  assert.equal((await send(payload, signal)).status, 200)
  assert.deepEqual(hits[0].form, {grant_type: 'refresh_token', refresh_token: 'renovar', scope: 'corto'})
  await enter('gastado')
  await new Promise(resolve => setTimeout(resolve, 80))
  await assert.rejects(send(payload, signal), /pulsa «Obtener token»/)
  assert.equal((await login.handle({action: 'status', auth: payload.auth}, context)).state, 'none')

  const {login: state} = await login.handle({action: 'get', auth: payload.auth}, context)
  assert.deepEqual(await login.handle({action: 'wait', login: state}, context), {state: 'waiting'})
  const waiting = login.handle({action: 'wait', login: state}, context)
  await login.handle({action: 'cancel', login: state}, context)
  await assert.rejects(waiting, /cancelado/)
  await assert.rejects(login.handle({action: 'wait', login: state}, context), /cancelado/)
})

test('con permisos de MCP activos, una colección no puede usar sus propias credenciales', async t => {
  const home = await mkdtemp(join(tmpdir(), 'cm-auth-'))
  t.after(() => rm(home, {recursive: true, force: true}))
  await manageAccess({action: 'grant', method: 'GET', url: base + '/eco', agent: 'qa', minutes: 5}, home)
  const guarded = payload => agentSession({agent: 'qa', home, tool: 'request'}, () => send(payload, signal))
  hits = []
  for (const auth of [
    client({scope: 'mcp'}),
    {type: 'awsv4', user: 'a', secret: 'b'},
    {type: 'jwt', secret: 's'},
    {type: 'apikey', key: 'X-Propia', secret: 's'},
    {type: 'apikey', key: 'k', secret: 's', place: 'query'}
  ])
    await assert.rejects(guarded(wire(auth)), /MCP bloqueado/, auth.type)
  assert.deepEqual(hits, [])
  assert.equal((await guarded(wire({type: 'none'}))).status, 200)
})

test('la solicitud hereda la autorización de su carpeta y después de la colección', async () => {
  const doc = {
    info: {name: 'Herencia'},
    auth: {type: 'bearer', bearer: [{key: 'token', value: '{{general}}'}]},
    variable: [
      {key: 'general', value: 'uno'},
      {key: 'grupo', value: 'dos'}
    ],
    item: [
      {name: 'raíz', request: {method: 'GET', url: base + '/raiz'}},
      {name: 'libre', request: {method: 'GET', url: base + '/libre', auth: {type: 'noauth'}}},
      {
        name: 'Grupo',
        auth: {
          type: 'apikey',
          apikey: [
            {key: 'key', value: 'X-Clave'},
            {key: 'value', value: '{{grupo}}'}
          ]
        },
        item: [
          {name: 'dentro', request: {method: 'GET', url: base + '/dentro'}},
          {name: 'Sub', item: [{name: 'hondo', request: {method: 'GET', url: base + '/hondo'}}]}
        ]
      }
    ]
  }
  const {collection: c, warnings} = importCollection(doc)
  assert.deepEqual(warnings, [])
  assert.equal(authSource(c.items[0], c).name, 'Herencia')
  assert.equal(authSource(c.items[3], c).name, 'Grupo')
  assert.equal(withAuth(c.items[1], c).auth.type, 'none')
  assert.throws(() => prepare(c.items[0], {vars: c.vars}), /sin resolver/)
  hits = []
  assert.ok(await runCollection(c, {}, r => assert.equal(r.error, undefined)))
  assert.deepEqual(
    hits.map(h => [h.url, h.headers.authorization, h.headers['x-clave']]),
    [
      ['/raiz', 'Bearer uno', undefined],
      ['/libre', undefined, undefined],
      ['/dentro', undefined, 'dos'],
      ['/hondo', undefined, 'dos']
    ]
  )
  const exported = JSON.parse(JSON.stringify(exportCollection(c)))
  assert.deepEqual(exported.auth.bearer[0].value, '{{general}}')
  assert.equal(exported.item[0].request.auth, undefined)
  assert.equal(exported.item[1].request.auth.type, 'noauth')
  assert.equal(exported.item[2].auth.type, 'apikey')
  assert.deepEqual(importCollection(exported).collection.folderAuth, c.folderAuth)
})

test('cada tipo se exporta a Postman y vuelve igual, sin las credenciales literales', () => {
  const cases = [
    {type: 'apikey', key: 'k', secret: '{{a}}', place: 'query'},
    {type: 'digest', user: 'u', secret: '{{a}}'},
    {type: 'awsv4', user: 'id', secret: '{{a}}', region: 'eu-west-1', service: 's3', sessionToken: '{{b}}'},
    {type: 'jwt', algorithm: 'RS512', secret: '{{pem}}', payload: '{"a":1}', place: 'query', key: 'jwt'},
    {type: 'jwt', algorithm: 'HS384', secret: '{{a}}', secretBase64: 'true', payload: '{"a":1}'},
    {type: 'oauth2', tokenUrl: 'https://x/t', clientId: 'c', secret: '{{a}}', clientAuth: 'body', place: 'query'},
    {type: 'oauth2', grant: 'password', tokenUrl: 'https://x/t', clientId: 'c', user: 'u', password: '{{p}}'},
    {type: 'oauth2', grant: 'authorization_code', authUrl: 'https://x/a', tokenUrl: 'https://x/t', clientId: 'c'}
  ].map(auth => ({...newAuth(auth.type), ...auth}))
  for (const auth of cases) {
    const {auth: out} = JSON.parse(JSON.stringify(exportAuth(auth)))
    assert.deepEqual(importAuth(out), auth, auth.type)
  }
  const jwt = exportAuth(cases[3]).auth.jwt
  assert.equal(jwt.find(f => f.key === 'addTokenTo').value, 'queryParam')
  assert.ok(jwt.some(f => f.key === 'privateKey') && !jwt.some(f => f.key === 'secret'))
  const oauth = exportAuth(cases[7]).auth.oauth2
  assert.equal(oauth.find(f => f.key === 'grant_type').value, 'authorization_code_with_pkce')

  const literal = {...cases[6], secret: 'visible', password: 'visible'}
  assert.ok(!JSON.stringify([exportAuth(literal), cleanAuth(literal)]).includes('visible'))
  const r = request('x', 'GET', 'https://x')
  r.auth = {...newAuth('awsv4'), user: 'id', secret: 'visible', sessionToken: 'visible'}
  assert.ok(!JSON.stringify(storable(r)).includes('visible'))
  const c = {id: '1', name: 'c', items: [], auth: r.auth, folderAuth: {f: r.auth}}
  assert.ok(!JSON.stringify(storableCollection(c)).includes('visible'))
  assert.equal(c.auth.secret, 'visible')
  // Un token pegado en Postman sin dirección de renovación se usa como Bearer.
  const pasted = {type: 'oauth2', oauth2: [{key: 'accessToken', value: '{{t}}'}]}
  assert.deepEqual(importAuth(pasted), {...newAuth('bearer'), secret: '{{t}}'})
  assert.equal(importAuth({type: 'kerberos'}), undefined)
})

test('cURL importa y exporta Digest y AWS Signature, y deja sitio para los tokens calculados', () => {
  const digest = importCurl("curl --digest -u 'ana:cl:ave' https://x.pe/a").r
  assert.deepEqual([digest.auth.type, digest.auth.user, digest.auth.secret], ['digest', 'ana', 'cl:ave'])
  const aws = importCurl(
    "curl https://x.pe/a --aws-sigv4 'aws:amz:sa-east-1:lambda' -u id:sec -H 'X-Amz-Security-Token: ses'"
  ).r
  assert.equal(aws.auth.type, 'awsv4')
  assert.deepEqual([aws.auth.region, aws.auth.service, aws.auth.sessionToken], ['sa-east-1', 'lambda', 'ses'])
  assert.deepEqual(aws.headers, [])
  for (const r of [digest, aws]) assert.deepEqual(importCurl(curl(prepare(r, {vars: []}, 5))).r.auth, r.auth)
  assert.equal(importCurl('curl --oauth2-bearer abc https://x.pe').r.auth.secret, 'abc')
  assert.match(curl(wire(client({}))), /-H 'Authorization: Bearer '"\$TOKEN"/)
})
