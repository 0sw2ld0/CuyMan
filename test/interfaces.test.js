import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {createServer} from '../server.js'
import {mkdtemp, writeFile, mkdir, symlink, readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const app = createServer()
const cli = fileURLToPath(new URL('../cli.js', import.meta.url))
const collection = 'Pruebas.postman_collection.json'
const environment = 'Local.postman_environment.json'
const request = 'Peticiones asíncronas'
const run = (...args) => promisify(execFile)(process.execPath, [cli, ...args])
let baseUrl
before(async () => {
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  baseUrl = 'http://127.0.0.1:' + app.address().port + '/api'
})
after(() => app.close())

test('CLI admite cuerpo, cabeceras, multipart y exportación Postman', async () => {
  const raw = await run(baseUrl + '/eco', '-H', 'X-Test: ok', '-d', '{"id":1}')
  const echo = JSON.parse(raw.stdout)
  assert.equal(echo.cabeceras['x-test'], 'ok')
  assert.equal(echo.metodo, 'POST')
  const form = await run('POST', baseUrl + '/eco', '-F', 'titulo=prueba', '-F', 'adjunto=@package.json')
  assert.equal(JSON.parse(form.stdout).archivos[0].nombre, 'package.json')
  const output = await run('export', 'POST', baseUrl + '/eco', '-F', 'adjunto=@/privado/ejemplo.png')
  assert.equal(JSON.parse(output.stdout).item[0].request.body.formdata[0].src, 'ejemplo.png')
})
test('CLI selecciona una solicitud, distingue errores y respeta activación de scripts', async () => {
  const args = [
    'run',
    'ejemplos/' + collection,
    '-r',
    request,
    '-e',
    'ejemplos/' + environment,
    '--var',
    'baseUrl=' + baseUrl,
    '--json'
  ]
  await assert.rejects(run(...args), err => err.code === 2 && err.stdout.includes('--scripts'))
  const {stdout} = await run(...args, '--scripts')
  const result = JSON.parse(stdout).results[0]
  assert.equal(result.status, 200)
  assert.deepEqual(
    result.tests.map(t => t.ok),
    [true, true]
  )
  await assert.rejects(
    run(baseUrl + '/usuarios/999', '--json'),
    err => err.code === 1 && JSON.parse(err.stdout).status === 404
  )
})
async function connect(t, ...args) {
  const client = new Client({name: 'cuyman-test', version: '1.0.0'})
  const transport = new StdioClientTransport({command: process.execPath, args: [cli, 'mcp', ...args]})
  await client.connect(transport)
  t.after(() => client.close())
  return (name, params = {}) => client.callTool({name: 'cuyman_' + name, arguments: params})
}
const value = reply => {
  assert.ok(!reply.isError, reply.content[0].text)
  return JSON.parse(reply.content[0].text)
}
test('MCP con SDK real lista, describe, ejecuta scripts y exporta sin enviar', async t => {
  const call = await connect(t, '--allow-scripts')
  const catalog = value(await call('list'))
  assert.ok(catalog.collections.includes(collection))
  assert.ok(catalog.environments.includes(environment))
  const info = value(await call('describe', {collection}))
  assert.ok(info.items.some(i => i.name === request && i.scripts === 2))
  const result = value(await call('run', {collection, environment, request, variables: {baseUrl}, scripts: true}))
  assert.deepEqual(
    result.results[0].tests.map(t => t.ok),
    [true, true]
  )
  const url = baseUrl + '/uuid'
  assert.equal(value(await call('request', {url})).results[0].status, 200)
  const upload = value(
    await call('run', {
      collection,
      environment,
      request: 'Subir archivos',
      variables: {baseUrl},
      scripts: true,
      form: [{key: 'archivo', filename: 'ejemplo.txt', base64: 'aG9sYQ=='}]
    })
  )
  assert.equal(JSON.parse(upload.results[0].body).archivos[0].bytes, 4)
  assert.equal(value(await call('export_postman', {url})).item[0].request.url.raw, url)
  const file = {filename: 'datos.txt', base64: 'aG9sYQ==', mime: 'text/x-prueba'}
  const sent = JSON.parse(value(await call('request', {method: 'POST', url: baseUrl + '/eco', file})).results[0].body)
  assert.equal(sent.cuerpo, 'hola')
  assert.equal(sent.cabeceras['content-type'], 'text/x-prueba')
})
test('MCP deniega rutas externas y scripts sin habilitación', async t => {
  const call = await connect(t)
  assert.ok((await call('describe', {collection: '../' + collection})).isError)
  assert.ok((await call('run', {collection, request, scripts: true})).isError)
  assert.ok((await call('run', {collection, request})).isError)
})

async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'cuyman-cli-'))
  const file = 'Prueba.cuyman.flow.json'
  const doc = JSON.parse(await readFile('ejemplos/UUID.cuyman.flow.json', 'utf8'))
  for (const n of doc.flow.nodes) n.url = n.url.replace('http://127.0.0.1:4177/api', '{{baseUrl}}')
  const save = () => writeFile(join(dir, file), JSON.stringify(doc))
  await save()
  return {dir, file, doc, save}
}
test('CLI y MCP ejecutan el mismo flujo manual con variables, respuestas enlazadas y salidas opcionales', async t => {
  const {dir, file} = await fixture()
  await writeFile(
    join(dir, environment),
    JSON.stringify({name: 'test', values: [{key: 'baseUrl', value: 'http://example.invalid'}]})
  )
  const path = join(dir, file)
  const info = JSON.parse((await run('flow', 'describe', path, '--json')).stdout)
  assert.deepEqual(info.missing, ['baseUrl'])
  const args = ['--var', 'baseUrl=' + baseUrl, '--var', 'uuid=no-reemplazar', '-e', join(dir, environment), '--json']
  const report = JSON.parse((await run('flow', 'run', path, ...args, '--outputs')).stdout)
  assert.equal(report.counts.success, 2)
  assert.equal(report.results[1].output.parametros[0][1], report.results[0].output.uuid)
  assert.equal(JSON.parse((await run('run', path, ...args)).stdout).results[0].output, undefined)
  const call = await connect(t, '--dir', dir)
  assert.deepEqual(value(await call('list_flows')).files, [file])
  assert.equal(value(await call('describe_flow', {flow: file})).steps.length, 2)
  assert.ok((await call('run_flow', {flow: file})).isError)
  const options = {flow: file, environment, variables: {baseUrl}}
  const hidden = value(await call('run_flow', options))
  assert.equal(hidden.results[0].output, undefined)
  const data = value(await call('run_flow', {...options, includeOutput: true}))
  assert.equal(data.results[1].output.parametros[0][1], data.results[0].output.uuid)
  assert.equal(data.state, 'success')
})
test('un error HTTP sigue su ruta y produce el código de salida 1 e isError en MCP', async t => {
  const {dir, file, doc, save} = await fixture()
  const [a, b] = doc.flow.nodes
  a.url = baseUrl + '/usuarios/999'
  a.error = b.id
  a.success = ''
  b.url = baseUrl + '/eco?status={{previousStatus}}'
  await save()
  await assert.rejects(
    run('flow', 'run', join(dir, file), '--json'),
    e => e.code === 1 && JSON.parse(e.stdout).counts.error === 1
  )
  const call = await connect(t, '--dir', dir)
  const reply = await call('run_flow', {flow: file, includeOutput: true})
  assert.equal(reply.isError, true)
  const report = JSON.parse(reply.content[0].text)
  assert.equal(report.results[0].status, 404)
  assert.equal(report.results[1].output.parametros[0][1], '404')
})
test('los flujos MCP rechazan enlaces, rutas externas, acceso privado y Bash sin ambos permisos', async t => {
  const {dir, file, doc, save} = await fixture()
  doc.flow.nodes = [{type: 'bash', id: doc.flow.entry, x: -2, y: 3, command: 'printf ok', name: 'Prueba'}]
  await save()
  const link = 'link.cuyman.flow.json'
  await symlink(join(dir, file), join(dir, link))
  await assert.rejects(
    run('flow', 'run', join(dir, file), '--json'),
    e => e.code === 2 && e.stdout.includes('--allow-bash')
  )
  assert.equal(
    JSON.parse((await run('flow', 'run', join(dir, file), '--allow-bash', '--json', '--outputs')).stdout).results[0]
      .output,
    'ok'
  )
  const restricted = await connect(t, '--dir', dir, '--allow-scripts')
  for (const ref of ['../' + file, link, 'privado', file])
    assert.ok((await restricted('run_flow', {flow: ref, bash: true})).isError)
  const call = await connect(t, '--dir', dir, '--allow-bash')
  assert.ok((await call('run_flow', {flow: file})).isError)
  assert.equal(value(await call('run_flow', {flow: file, bash: true})).ok, true)
})
test('los flujos guardados se leen por nombre o ID sin sobrescribir cron, estado ni historial', async t => {
  const {dir, doc} = await fixture()
  const flow = {...doc.flow, id: 'guardado', enabled: true, zone: 'America/Lima', cron: '* * * * *', mac: true}
  const file = join(dir, '.cuyman', 'flows-4178.json')
  const original = JSON.stringify({flows: [flow], events: [{secret: 'no-mostrar'}]})
  await mkdir(join(dir, '.cuyman'))
  await writeFile(file, original)
  const env = {...process.env, HOME: dir}
  const local = (...args) =>
    promisify(execFile)(process.execPath, [cli, 'flow', ...args, '--port', '4178', '--json'], {env})
  assert.equal(JSON.parse((await local('list')).stdout).saved[0].id, flow.id)
  assert.equal(JSON.parse((await local('run', flow.name, '--var', 'baseUrl=' + baseUrl)).stdout).ok, true)
  const client = new Client({name: 'test', version: '1'})
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [cli, 'mcp', '--saved-flows', '--port', '4178'],
      env: {HOME: dir}
    })
  )
  t.after(() => client.close())
  const report = value(
    await client.callTool({name: 'cuyman_run_flow', arguments: {flow: flow.id, variables: {baseUrl}}})
  )
  assert.equal(report.ok, true)
  assert.equal(await readFile(file, 'utf8'), original)
  await writeFile(file, JSON.stringify({flows: [flow, {...flow, id: 'repetido'}]}))
  await assert.rejects(local('run', flow.name), e => e.code === 2 && e.stdout.includes('ambiguo'))
})

test('CLI y MCP ejecutan el ejemplo paralelo con 401, unión y condición sin divulgar el token', async t => {
  const flow = 'Renovar-401.cuyman.flow.json'
  const call = await connect(t, '--dir', 'ejemplos')
  const fromMcp = value(await call('run_flow', {flow, variables: {baseUrl}, includeOutput: true}))
  const fromCli = JSON.parse(
    (await run('flow', 'run', 'ejemplos/' + flow, '--json', '--outputs', '--var', 'baseUrl=' + baseUrl)).stdout
  )
  for (const report of [fromMcp, fromCli]) {
    assert.equal(report.ok, true)
    assert.equal(report.counts.recovered, 1)
    assert.equal(report.counts.error, 0)
    assert.equal(report.results.filter(r => r.type === 'join').length, 1)
    assert.equal(report.results.at(-1).name, 'Confirmar')
    assert.doesNotMatch(JSON.stringify(report), /cuyman-demo/)
  }
})

test('CLI y MCP describen todas las ramas y ejecutan la guía anidada', async t => {
  const flow = 'Paralelo-anidado.cuyman.flow.json'
  const call = await connect(t, '--dir', 'ejemplos')
  const options = {flow, variables: {baseUrl}}
  const info = value(await call('describe_flow', options))
  assert.deepEqual(Object.keys(info.steps[0].branches), ['A', 'B', 'C'])
  assert.equal(info.steps[0].concurrency, 2)
  const mcp = value(await call('run_flow', {...options, includeOutput: true}))
  const cli = JSON.parse(
    (await run('flow', 'run', 'ejemplos/' + flow, '--json', '--outputs', '--var', 'baseUrl=' + baseUrl)).stdout
  )
  for (const report of [mcp, cli]) {
    assert.equal(report.ok, true)
    const joins = report.results.filter(r => r.type === 'join')
    assert.deepEqual(
      joins.map(j => j.name),
      ['Unión de C', 'Unión de A, B y C']
    )
    assert.equal(joins[1].output.C.ok, true)
    assert.equal(report.results.at(-1).name, 'Confirmar')
  }
})

test('CLI y MCP ejecutan el ejemplo de compatibilidad con el mismo orden y respetan las omisiones', async t => {
  const collection = 'Compatibilidad.postman_collection.json'
  const args = ['run', 'ejemplos/' + collection, '--var', 'baseUrl=' + baseUrl, '--json']
  const call = await connect(t, '--allow-scripts')
  const cliResult = JSON.parse((await run(...args, '--scripts')).stdout)
  const mcpResult = value(await call('run', {collection, variables: {baseUrl}, scripts: true}))
  for (const {results} of [cliResult, mcpResult]) {
    assert.deepEqual(
      results.map(r => r.status),
      [200, 200, 200]
    )
    assert.ok(results.every(r => r.tests.length && r.tests.every(test => test.ok)))
  }
  const single = JSON.parse((await run(...args, '-r', 'Omitir antes de enviar', '--scripts')).stdout)
  assert.equal(single.results[0].skipped, true)
  assert.equal(single.results[0].status, undefined)
  assert.equal(JSON.parse((await run(...args, '--skip-scripts')).stdout).results.length, 4)
})
