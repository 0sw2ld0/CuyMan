import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {importCollection, exportCollection, prepare, pair, scriptGroups} from '../public/model.js'
import {withAuth} from '../public/auth.js'
import {runCollection, select} from '../client.js'
import {runScripts} from '../scripts.js'

const doc = (...item) => ({info: {name: 'Compatibilidad', description: 'Colección'}, item})
const event = (listen, code) => ({listen, script: {exec: [code]}})
const item = (name, pre = '', after = '') => ({
  name,
  id: 'id-' + name,
  request: {method: 'GET', url: '{{base}}/' + name},
  event: [event('prerequest', pre), event('test', after)]
})
const copy = c => JSON.parse(JSON.stringify(exportCollection(c)))
async function execute(t, source, options = {}, name) {
  const hits = [],
    rows = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', c => (body += c))
    req.on('end', () => {
      hits.push({url: req.url, headers: req.headers, body})
      res.writeHead(200, {'content-type': 'application/json'}).end('{"list":[42]}')
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const {collection} = select(source, name)
  const original = copy(collection)
  const ok = await runCollection(
    collection,
    {vars: {base: 'http://127.0.0.1:' + server.address().port}, scripts: true, ...options},
    r => rows.push(r)
  )
  assert.deepEqual(copy(collection), original)
  return {ok, hits, rows}
}

test('colecciones v2 conservan carpetas homónimas, descripciones, cabeceras de texto e ID de Postman', () => {
  const group = value => ({
    name: 'Grupo',
    description: {type: 'text/markdown', content: value},
    event: [event('test', value)],
    item: [
      {
        id: value,
        name: 'Enviar',
        request: {
          description: 'Solicitud',
          method: 'post',
          url: 'https://example.org',
          header: 'X-A: a:b\r\nX-B: b',
          body: {mode: 'raw', raw: '<ok/>', options: {raw: {language: 'xml'}}}
        }
      }
    ]
  })
  const {collection} = importCollection(doc(group('uno'), group('dos')))
  const json = copy(collection)
  assert.equal(json.info.description, 'Colección')
  assert.deepEqual(
    json.item.map(g => g.description.content),
    ['uno', 'dos']
  )
  const r = json.item[1].item[0]
  assert.equal(r.id, 'dos')
  assert.equal(r.request.description, 'Solicitud')
  assert.equal(r.request.body.options.raw.language, 'xml')
  assert.equal(r.request.header[0].value, 'a:b')
  const c = importCollection(json).collection
  assert.deepEqual(
    c.items.map(r => scriptGroups(r, c)[1].events[0].code),
    ['uno', 'dos']
  )
})

test('variables de ruta, query repetida, formulario, desactivados y ediciones desde QuickJS', async t => {
  const r = item(
    'A',
    `
    pm.expect(pm.request.url.getPath()).to.equal('/personas/:id')
    pm.expect(pm.request.url.variables.get('id')).to.equal('{{persona}}')
    pm.request.url.query.upsert({key:'q',value:'uno y dos'})
    pm.request.removeQueryParams('borrar')
    pm.request.addQueryParams('q=otro+valor')
    pm.request.body.urlencoded.add({key:'clave',value:'a&b'})
    pm.request.body.urlencoded.upsert({key:'nombre',value:'América Sur'})
    pm.request.headers.add({key:'X-Request',value:pm.info.requestId})
  `,
    `
    pm.expect(pm.request.url.toString()).to.include('/personas/a%2Fb')
    pm.expect(pm.request.url.query.count()).to.equal(3)
    pm.test("Id",()=>pm.response.to.have.jsonBody('list[0]',42))
  `
  )
  r.request = {
    method: 'POST',
    url: {raw: '{{base}}/personas/:id?q=x&borrar=1&flag', variable: [{key: 'id', value: '{{persona}}'}]},
    body: {
      mode: 'urlencoded',
      urlencoded: [
        {key: 'nombre', value: 'Ana'},
        {key: 'x', value: '{{ausente}}', disabled: true},
        {key: 'clave', value: '1'}
      ]
    }
  }
  const input = doc(r)
  input.variable = [{key: 'persona', value: 'a/b'}]
  const exported = copy(importCollection(input).collection)
  assert.equal(exported.item[0].request.url.variable[0].key, 'id')
  assert.equal(exported.item[0].request.body.urlencoded[1].disabled, true)
  const {ok, rows, hits} = await execute(t, exported)
  assert.ok(ok, JSON.stringify(rows))
  assert.equal(hits[0].url, '/personas/a%2Fb?q=uno%20y%20dos&flag&q=otro%20valor')
  assert.equal(hits[0].body, 'nombre=Am%C3%A9rica+Sur&clave=1&clave=a%26b')
  assert.equal(hits[0].headers['content-type'], 'application/x-www-form-urlencoded')
  assert.equal(hits[0].headers['x-request'], 'id-A')
})

test('GraphQL en la petición principal y pm.sendRequest valida el JSON de variables', async t => {
  const r = item(
    'graph',
    `
    const res=await pm.sendRequest({url:'{{base}}/segundo',method:'POST',body:{mode:'graphql',graphql:{query:'{ saludo }'}}})
    pm.expect(res.code).to.equal(200)
    pm.request.body.graphql.variables={id:42}
  `
  )
  const graphql = {
    query: 'query Persona($id:ID!) { persona(id:$id){nombre} }',
    variables: '{"id":1}',
    operationName: 'Persona'
  }
  Object.assign(r.request, {method: 'POST', body: {mode: 'graphql', graphql}})
  const {collection, warnings} = importCollection(doc(r))
  assert.deepEqual(warnings, [])
  const exported = copy(collection)
  assert.deepEqual(exported.item[0].request.body.graphql, graphql)
  const {ok, hits, rows} = await execute(t, exported)
  assert.ok(ok, JSON.stringify(rows))
  assert.equal(hits[0].headers['content-type'], 'application/json')
  assert.deepEqual(JSON.parse(hits[0].body), {query: '{ saludo }', variables: {}})
  assert.deepEqual(JSON.parse(hits[1].body), {...graphql, variables: {id: 42}})
  const request = withAuth(collection.items[0], collection)
  request.graphVars = '['
  assert.throws(() => prepare(request, {vars: [pair('base', 'https://example.org')]}), /GraphQL/)
})

test('salta por ID, omite sin enviar y termina con null, manteniendo el ámbito local', async t => {
  const {ok, hits, rows} = await execute(
    t,
    doc(
      item('a', 'pm.variables.set("local","hola")', 'pm.execution.setNextRequest("id-c")'),
      item('b'),
      item('c', 'pm.execution.skipRequest(); throw Error("no ejecutar")', 'throw Error("no ejecutar")'),
      item('d', 'pm.expect(pm.variables.get("local")).to.equal("hola")', 'pm.execution.setNextRequest(null)'),
      item('e')
    )
  )
  assert.ok(ok, JSON.stringify(rows))
  assert.deepEqual(
    hits.map(h => h.url),
    ['/a', '/d']
  )
  assert.deepEqual(
    rows.map(r => r.name),
    ['a', 'c', 'd']
  )
  assert.equal(rows[1].skipped, true)
  assert.equal(rows[1].status, undefined)
})

test('una selección individual no puede activar otra solicitud y omitir scripts mantiene el orden', async t => {
  const c = doc(item('a', '', 'postman.setNextRequest("c")'), item('b', 'pm.execution.skipRequest()'), item('c'))
  const only = await execute(t, c, {}, 'a')
  assert.ok(only.ok)
  assert.deepEqual(
    only.hits.map(h => h.url),
    ['/a']
  )
  const all = await execute(t, c, {scripts: false})
  assert.deepEqual(
    all.hits.map(h => h.url),
    ['/a', '/b', '/c']
  )
})

test('detiene ciclos y destinos ambiguos antes de enviar otra solicitud', async t => {
  const cyclic = await execute(t, doc(item('a', '', 'pm.execution.setNextRequest(pm.info.requestId)')))
  assert.equal(cyclic.ok, false)
  assert.equal(cyclic.hits.length, 10)
  assert.match(cyclic.rows.at(-1).error, /Límite/)
  const ambiguous = await execute(t, doc(item('a', '', 'pm.execution.setNextRequest("b")'), item('b'), item('b')))
  assert.equal(ambiguous.hits.length, 1)
  assert.match(ambiguous.rows[0].error, /ambiguo/)
})

test('variables dinámicas y scripts heredados funcionan sin dependencias de Postman', async () => {
  const out = await runScripts({
    scopes: {},
    phase: 'test',
    request: {headers: []},
    response: {status: 201, headers: [], ms: 9, text: '{}'},
    scripts: [
      {
        code: `
      postman.setEnvironmentVariable('original','valor')
      tests["lectura"] = postman.getEnvironmentVariable('original')==='valor'
      tests["respuesta"] = responseTime===9 && responseCode.code===201
      pm.test("creado",()=>pm.response.to.be.created)
      console.log(pm.variables.replaceIn('{{$guid}} {{$randomUUID}} {{$isoTimestamp}} {{$randomBoolean}} {{$randomInt}} {{$timestamp}}'))
    `
      }
    ]
  })
  assert.equal(out.error, undefined)
  assert.deepEqual(
    out.tests.map(t => t.ok),
    [true, true, true]
  )
  assert.match(out.logs[0], /^[a-f0-9-]{36} [a-f0-9-]{36} \d{4}-\S+Z (true|false) \d{1,4} \d+$/)
  assert.match(
    prepare({url: 'https://example.org/{{$guid}}', method: 'GET', headers: [], auth: {type: 'none'}}).url,
    /\/[a-f0-9-]{36}$/
  )
})
