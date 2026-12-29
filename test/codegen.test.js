// Código generado, variables dinámicas y sugeridas, archivo binario y vista previa.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import http from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {runCollection, select} from '../client.js'
import {previewStore} from '../preview.js'
import {newAuth} from '../public/auth.js'
import {openReference, suggest} from '../public/autocomplete.js'
import {paintReferences, splitReferences} from '../public/variable-values.js'
import {generateCode} from '../public/codegen.js'
import {importCurl} from '../public/curl-import.js'
import {dynamicNames, dynamicValue} from '../public/dynamic.js'
import {
  binaryFile,
  exportCollection,
  importCollection,
  pair,
  part,
  prepare,
  request,
  storable
} from '../public/model.js'
import {fileExtension, responseKind} from '../public/response-view.js'
import {runScripts} from '../scripts.js'

const run = promisify(execFile)
const make = (method, url, extra) => ({...request('Prueba', method, url), ...extra})
const code = (language, r, extra) => generateCode(language, {...prepare(r, {vars: []}, 5), redirects: true, ...extra})

async function echo(t) {
  const seen = []
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    seen.push({method: req.method, url: req.url, headers: req.headers, body})
    res.end('{"ok":true}')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const dir = await mkdtemp(join(tmpdir(), 'cuyman-codigo-'))
  t.after(() => rm(dir, {recursive: true, force: true}))
  return {base: 'http://127.0.0.1:' + server.address().port, seen, dir}
}

test('el código de JavaScript envía lo mismo que CuyMan', async t => {
  const {base, seen, dir} = await echo(t)
  const bytes = Buffer.from([0, 255, 13, 10])
  await writeFile(join(dir, 'foto.png'), bytes)
  const file = new File([bytes], 'foto.png', {type: 'image/png'})
  const json = '{"texto": "ñ \\"x\\" 😀", "lista": [1.5, true, null]}'
  const exact = '{"id": 12345678901234567890, "precio": 1.0}'
  const send = async (r, extra) => {
    await writeFile(join(dir, 'c.mjs'), code('js', r, extra))
    await run(process.execPath, ['c.mjs'], {cwd: dir, env: {...process.env, TOKEN: 'a+b'}})
    return seen.at(-1)
  }
  const headers = [pair('X-Uno', 'a "b"'), pair('X-Dos', '1'), pair('X-Dos', '2')]
  const plain = await send(make('GET', base + '/a?x=1', {headers}))
  assert.equal(plain.url, '/a?x=1')
  assert.deepEqual([plain.headers['x-uno'], plain.headers['x-dos']], ['a "b"', '1, 2'])
  const sent = await send(make('POST', base + '/j', {format: 'JSON', body: json}))
  assert.deepEqual(JSON.parse(sent.body), JSON.parse(json))
  assert.equal(sent.headers['content-type'], 'application/json')
  // JSON.stringify cambiaría estos números, así que el cuerpo va como texto.
  assert.equal(String((await send(make('PUT', base + '/j', {format: 'JSON', body: exact}))).body), exact)
  const encoded = [pair('a', 'ñ & b'), pair('a', '2')]
  assert.equal(
    String((await send(make('POST', base + '/f', {format: 'urlencoded', encoded}))).body),
    'a=%C3%B1+%26+b&a=2'
  )
  const upload = await send(make('PUT', base + '/b', {format: 'binary', file: binaryFile('', [file])}))
  assert.deepEqual(upload.body, bytes)
  assert.equal(upload.headers['content-type'], 'image/png')
  const parts = [part('titulo', 'text', 'Hola'), {...part('adjunto', 'file'), files: [file]}]
  const form = String((await send(make('POST', base + '/m', {format: 'form-data', parts}))).body)
  assert.match(form, /name="titulo"\r\n\r\nHola\r\n/)
  assert.match(form, /name="adjunto"; filename="foto.png"\r\nContent-Type: image\/png/)
  const jwt = {...newAuth('jwt'), secret: 's'}
  assert.equal((await send(make('GET', base + '/t', {auth: jwt}))).headers.authorization, 'Bearer a+b')
  assert.equal((await send(make('GET', base + '/t', {auth: {...jwt, place: 'query'}}))).url, '/t?token=a%2Bb')
})

test('el código de Python y Java respeta los datos de la solicitud', () => {
  const json = make('POST', 'https://api.test/a|b?q=[1]', {
    format: 'JSON',
    body: '{\n  "si": true,\n  "nada": null,\n  "texto": "true \\/ null",\n  "id": 12345678901234567890\n}'
  })
  const python = code('python', json)
  assert.match(python, /"si": True,\n\s+"nada": None,\n\s+"texto": "true \/ null",\n\s+"id": 12345678901234567890/)
  assert.doesNotMatch(python, /Content-Type/)
  const java = code('java', json)
  assert.match(java, /URI\.create\("https:\/\/api\.test\/a%7Cb\?q=\[1\]"\)/)
  assert.match(java, /String body = """\n {12}\{\n/)
  assert.match(java, /"texto": "true \\\\\/ null"/)
  assert.match(java, /Redirect\.NORMAL/)
  assert.doesNotMatch(code('java', json, {redirects: false}), /Redirect/)
  assert.match(code('python', json, {redirects: false}), /allow_redirects=False/)
  const digest = make('GET', 'https://api.test/', {auth: {...newAuth('digest'), user: 'ana', secret: 'x"y'}})
  assert.match(code('python', digest), /auth=HTTPDigestAuth\("ana", "x\\"y"\)/)
  assert.match(code('js', digest), /^\/\/ Falta la autorización Digest/)
  const vault = make('GET', 'https://api.test/', {auth: {...newAuth('bearer'), secret: '{{vault:qa}}'}})
  for (const id of ['curl', 'js', 'python', 'java']) assert.throws(() => code(id, vault), /Llavero/)
})

test('cURL lleva el archivo, su tipo, el token en la URL y las direcciones con corchetes', () => {
  const file = new File(['x'], 'a.bin')
  const binary = make('PUT', 'https://api.test/x', {format: 'binary', file: binaryFile('', [file])})
  const command = code('curl', binary)
  assert.match(command, /--data-binary '@a\.bin'/)
  const {r, notes} = importCurl(command)
  assert.deepEqual([r.method, r.format, r.file.src], ['PUT', 'binary', 'a.bin'])
  assert.equal(notes.length, 1)
  assert.equal(importCurl('curl https://api.test --data-binary @/tmp/b.dat').r.method, 'POST')
  assert.throws(() => importCurl('curl https://api.test --data-binary @a -d b=1'), /un archivo o un cuerpo/)
  assert.throws(() => importCurl('curl https://api.test --data-binary @-'), /archivos locales/)
  const parts = [{...part('doc', 'file'), files: [file], contentType: 'text/csv'}]
  assert.match(
    code('curl', make('POST', 'https://api.test/', {format: 'form-data', parts})),
    /@"a\.bin";type=text\/csv'/
  )
  const auth = {...newAuth('jwt'), secret: 's', place: 'query'}
  assert.match(
    code('curl', make('GET', 'https://api.test/?a=1#f', {auth})),
    /'https:\/\/api\.test\/\?a=1&token='"\$TOKEN"/
  )
  assert.match(code('curl', make('GET', 'https://api.test/?a[]=1')), /^curl -g -L/)
})

test('las variables dinámicas valen en la solicitud y en los scripts', async () => {
  assert.ok(dynamicNames.length > 80)
  assert.equal(new Set(dynamicNames).size, dynamicNames.length)
  for (const name of dynamicNames)
    for (let i = 0; i < 20; i++) {
      const value = dynamicValue(name)
      assert.ok(typeof value === 'string' && value && !/undefined|NaN|\[object/.test(value), name + ' · ' + value)
    }
  for (const name of ['token', '$nada', '$constructor', '']) assert.equal(dynamicValue(name), undefined)
  const r = make('POST', 'https://api.test', {
    format: 'JSON',
    body: '{"a": "{{$randomLoremLines}}", "b": {{$randomInt}}}'
  })
  const body = JSON.parse(prepare(r, {vars: []}, 5).body)
  assert.match(body.a, /\n/)
  assert.equal(typeof body.b, 'number')
  // Los correos y las URL de prueba usan dominios reservados.
  assert.match(dynamicValue('$randomEmail'), /@example\.(com|net|org)$/)
  assert.match(dynamicValue('$randomUrl'), /\.example\.(com|net|org)$/)
  const out = await runScripts(
    {
      scripts: [{listen: 'prerequest', code: "console.log(pm.variables.replaceIn('{{$randomFullName}}|{{$nada}}'))"}],
      phase: 'prerequest',
      request: {url: 'https://api.test', method: 'GET', headers: [], query: [], pathVars: []},
      scopes: {},
      timeout: 5
    },
    new AbortController().signal
  )
  assert.match(out.logs[0], /^\w+ \w+\|{{\$nada}}$/)
})

test('detecta la variable que se está escribiendo y ordena las sugerencias', () => {
  const at = text => openReference(text.replace('|', ''), text.indexOf('|'))
  assert.deepEqual(at('{{|'), {start: 0, query: '', end: 2})
  assert.deepEqual(at('https://{{ho|'), {start: 8, query: 'ho', end: 12})
  assert.deepEqual(at('{"a": {{ho|st}}, "b": {{x}}}'), {start: 6, query: 'ho', end: 14})
  assert.deepEqual(at('{{ho|, {{x}}'), {start: 0, query: 'ho', end: 4})
  for (const text of ['|{{a}}', '{|{a', '{{a}}|', '{{a\nb|', 'a|']) assert.equal(at(text), undefined, text)
  const items = ['host', '$randomEmail', 'correoEmail', 'email'].map(key => ({key}))
  assert.deepEqual(
    suggest(items, 'EM').map(item => item.key),
    ['$randomEmail', 'email', 'correoEmail']
  )
})

test('un archivo binario se importa, se exporta sin contenido y se envía desde la CLI', async t => {
  const {base, seen, dir} = await echo(t)
  const doc = {
    info: {name: 'C'},
    item: [
      {name: 'Subir', request: {method: 'POST', url: base + '/s', body: {mode: 'file', file: {src: '/x/foto.png'}}}}
    ]
  }
  const {collection, warnings} = importCollection(doc)
  assert.deepEqual(warnings, [])
  assert.deepEqual(collection.items[0].file, {src: 'foto.png', files: []})
  collection.items[0].file.files = [new File(['secreto'], 'foto.png')]
  assert.deepEqual(storable(collection.items[0]).file, {src: 'foto.png', files: []})
  assert.deepEqual(exportCollection(collection).item[0].request.body, {mode: 'file', file: {src: 'foto.png'}})
  await assert.rejects(runCollection(select(doc).collection), /Faltan archivos adjuntos/)
  const [path, source] = [join(dir, 'col.json'), join(dir, 'datos.bin')]
  const bytes = Buffer.from([0, 200, 10])
  await writeFile(path, JSON.stringify(doc))
  await writeFile(source, bytes)
  const cli = new URL('../cli.js', import.meta.url).pathname
  await run(process.execPath, [cli, 'run', path, '--body-file', source])
  assert.deepEqual(seen.at(-1).body, bytes)
  assert.equal(seen.at(-1).headers['content-type'], 'application/octet-stream')
  await run(process.execPath, [cli, base + '/directo', '--body-file', source, '-H', 'Content-Type: image/x-prueba'])
  assert.deepEqual([seen.at(-1).method, seen.at(-1).headers['content-type']], ['POST', 'image/x-prueba'])
  await assert.rejects(run(process.execPath, [cli, base, '-d', 'x', '--body-file', source]), /otro tipo de cuerpo/)
})

test('la vista previa aísla el HTML y no carga nada de internet sin permiso', async () => {
  const png = await readFile(new URL('../public/icon.png', import.meta.url))
  const store = previewStore(png.length)
  const add = (type, text, extra) =>
    store.add({type, data: Buffer.from(text).toString('base64'), ...extra}).path.slice(9)
  const get = id => {
    const out = {headers: {}}
    const res = {
      setHeader: (key, value) => (out.headers[key] = value),
      writeHead: (status, headers) => Object.assign(out.headers, headers),
      end: body => (out.body = body)
    }
    return store.serve(id, res, "'self'") && out
  }
  const source = '<!DOCTYPE html><html><head lang="es"><title>ñ</title></head><a href="b">x</a></html>'
  const url = 'https://api.test/a/"x"'
  const id = add('text/html; charset=UTF-8', source, {url})
  const {headers, body} = get(id)
  const policy = headers['Content-Security-Policy']
  assert.match(policy, /^sandbox; default-src 'none'/)
  assert.match(policy, /frame-ancestors 'self'$/)
  assert.doesNotMatch(policy, /allow-|script-src|img-src[^;]*http/)
  assert.equal(headers['Content-Type'], 'text/html; charset=UTF-8')
  assert.ok(String(body).includes('<head lang="es"><base target="_blank" href="https://api.test/a/%22x%22"><title>ñ'))
  assert.match(
    get(add('text/html', '<p>x', {url, external: true})).headers['Content-Security-Policy'],
    /img-src data: http: https:/
  )
  assert.match(String(get(add('text/html', '<p>x')).body), /^<base target="_blank"><p>x$/)
  assert.match(get(add('application/pdf', '%PDF-1.4')).headers['Content-Type'], /^application\/pdf$/)
  assert.throws(() => add('application/json', '{}'), /no tiene vista previa/)
  // Al pasar el límite de memoria se descartan las más antiguas.
  const image = add('image/png', png)
  assert.equal(get(id), false)
  assert.deepEqual(get(image).body, png)
  assert.equal(get('no-existe'), false)
})

test('reconoce el tipo de la respuesta y propone la extensión del archivo', () => {
  const kind = (type, text = '') => responseKind(type, Buffer.from(text, 'latin1'))
  assert.deepEqual(kind('Text/HTML; charset=utf-8'), {kind: 'html', mime: 'text/html'})
  assert.equal(kind('', '\x89PNG\r\n').mime, 'image/png')
  assert.equal(kind('application/octet-stream', 'RIFF\x00\x00\x00\x00WEBP').kind, 'image')
  assert.equal(kind('application/octet-stream', '%PDF-1.7').kind, 'pdf')
  assert.equal(kind('text/png').kind, undefined)
  assert.equal(kind('image/raro').kind, undefined)
  const extension = (mime, extra) => fileExtension({mime, isText: true, ...extra})
  assert.equal(extension('application/problem+json', {json: true}), 'json')
  assert.equal(extension('image/svg+xml'), 'svg')
  assert.equal(extension('application/atom+xml'), 'xml')
  assert.equal(extension('text/plain'), 'txt')
  assert.equal(extension('application/raro', {isText: false}), 'bin')
})

test('separa las referencias de un texto, marca las que faltan y escapa el resto', () => {
  assert.deepEqual(splitReferences('Bearer {{ token }}{{id}}!'), [
    {text: 'Bearer ', start: 0},
    {text: '{{ token }}', start: 7, key: 'token'},
    {text: '{{id}}', start: 18, key: 'id'},
    {text: '!', start: 24}
  ])
  assert.deepEqual(splitReferences('{{sin cerrar'), [{text: '{{sin cerrar', start: 0}])
  assert.equal(
    String(paintReferences('<b>{{id}}{{otra}}', key => key === 'id')),
    '&lt;b&gt;<mark class="">{{id}}</mark><mark class="missing">{{otra}}</mark>'
  )
})
