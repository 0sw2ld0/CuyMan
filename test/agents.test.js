import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, writeFile, readFile, symlink, rm, stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {discover, generateCollection} from '../public/discovery.js'
import {importCollection, prepare, request} from '../public/model.js'
import {agentTools} from '../agent-tools.js'
import {manageAccess, agentSession, agentSend} from '../agent-access.js'
import {contextGraph, shape, impact} from '../public/context.js'

async function folder(t) {
  const root = await mkdtemp(join(tmpdir(), 'cuyman-agents-'))
  t.after(() => rm(root, {recursive: true, force: true}))
  return root
}
test('escaneo local de los cuatro frameworks, rutas parametrizadas y comentarios', () => {
  const {routes, warnings} = discover([
    {
      name: 'A.java',
      text: '@RequestMapping("/api")\nclass A {\n@GetMapping(value = "/orders/{id}")\n void find() {} }'
    },
    {name: 'B.ts', text: "@Controller('users')\nexport class B {\n@Post() create(){}\n@Delete(':id') remove(){}\n}"},
    {
      name: 'C.js',
      text: "app.use('/v1',router)\nrouter.put('/things/:id', handler)\n// app.delete('/ignore',x)\n/*app.post('/ignore',x)*/"
    },
    {
      name: 'D.py',
      text: "router = APIRouter(prefix='/people')\n@router.get('/{user_id}')\ndef get(): pass\n# @router.delete('/ignore')"
    },
    {name: 'node_modules/E.ts', text: 'app.get("/ignored",h)'},
    {name: 'E.ts', text: 'app.get("/api/orders/:id",h)'}
  ])
  assert.deepEqual(
    routes.map(r => r.method + ' ' + r.path),
    ['GET /api/orders/:id', 'POST /users', 'DELETE /users/:id', 'PUT /v1/things/:id', 'GET /people/:user_id']
  )
  assert.equal(warnings.length, 1)
  const c = generateCollection(routes, 'http://localhost:9191')
  const local = {vars: [...c.vars, {key: 'baseUrl', enabled: true, value: 'https://other.invalid'}]}
  assert.equal(prepare(c.items[0], local, 2).url, 'http://localhost:9191/api/orders/1')
  assert.throws(() => generateCollection(routes, 'http://a:pass@example.com'))
})
test('CLI discover genera una colección importable sin ejecutar código ni seguir enlaces', async t => {
  const dir = await folder(t)
  await writeFile(join(dir, 'api.ts'), "throw Error('No ejecutar')\napp.get('/x/:id',handler)")
  await symlink('api.ts', join(dir, 'otro.ts'))
  const result = await promisify(execFile)(process.execPath, [
    'cli.js',
    'discover',
    dir,
    '--base-url',
    'http://localhost:9999'
  ])
  const {collection} = importCollection(JSON.parse(result.stdout))
  assert.equal(result.stderr, '')
  assert.equal(collection.items.length, 1)
  assert.equal(prepare(collection.items[0], collection, 5).url, 'http://localhost:9999/x/1')
})
test('instalador idempotente sin sobrescribir skills propias ni seguir enlaces', async t => {
  const root = await folder(t)
  const install = client => agentTools({action: 'install', client}, root)
  for (const client of ['codex', 'claude', 'agents']) {
    assert.equal((await install(client)).installed.length, 3)
    assert.equal((await install(client)).unchanged.length, 3)
  }
  const file = join(root, '.codex/skills/cuyman-impact/SKILL.md')
  await writeFile(file, 'personalizada')
  assert.deepEqual((await install('codex')).conflicts, ['cuyman-impact'])
  assert.equal(await readFile(file, 'utf8'), 'personalizada')
  await assert.rejects(install('../otro'))
  const linked = await folder(t)
  await symlink(root, join(linked, '.agents'))
  await assert.rejects(agentTools({action: 'install', client: 'agents'}, linked), /enlaces/)
})
test('mapa e impacto detectan listas, scripts, rutas con puntos, consumidores transitivos y ciclos', () => {
  const user = request('Usuarios', 'GET', '{{base}}/users')
  user.events = [{listen: 'test', code: 'const data = pm.response.json(); pm.environment.set("user", data.rows[0].id)'}]
  const next = request('Destino', 'POST', '{{base}}/{{user}}')
  next.body = 'secreto-privado'
  const graph = contextGraph(
    [{name: 'Demo', items: [user, next]}],
    [
      {
        name: 'Flujo',
        nodes: [
          {id: 'a', name: 'Consulta', type: 'http', method: 'GET', url: user.url, headers: '{}', success: 'b'},
          {
            id: 'b',
            name: 'Copia',
            type: 'http',
            method: 'GET',
            url: '{{id}}',
            headers: '{}',
            success: 'c',
            forEach: {from: 'a', path: ['rows']},
            bindings: {id: {from: 'a', field: 'json', path: ['rows', '0', 'a.b']}}
          },
          {id: 'c', name: 'Notifica', type: 'bash', command: 'echo secreto-privado', success: 'a'}
        ]
      }
    ]
  )
  assert.ok(!JSON.stringify(graph).includes('secreto-privado'))
  const old = shape({rows: [{id: 1, 'a.b': 'dato'}]})
  assert.ok(!JSON.stringify(old).includes('dato'))
  const result = impact(graph, 'c0.0', old, shape({rows: [{id: '1'}]}))
  assert.equal(result.changes.length, 2)
  assert.ok(result.direct.some(e => e.label === 'Script posterior'))
  assert.ok(result.direct.some(e => e.label === '{{id}}'))
  assert.ok(result.indirect.includes('f0.2'))
  assert.ok(result.indirect.includes('c0.1'))
  assert.deepEqual(impact(graph, 'c0.0', old, old).direct, [])
})
test('política obligatoria, caducidad y comprobación del envío final', async t => {
  const home = await folder(t)
  const rule = {agent: 'qa', url: 'https://example.org/api', method: 'GET', minutes: 5}
  const run = () =>
    agentSession({home, agent: 'qa', required: true, tool: 'request'}, () =>
      agentSend({...rule, headers: []}, () => assert.fail('No se debe enviar'))
    )
  await assert.rejects(run(), /bloqueado/)
  await manageAccess({...rule, action: 'grant'}, home)
  const file = join(home, '.cuyman/agents/policy.json')
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  const policy = JSON.parse(await readFile(file))
  policy[0].expires = Date.now() - 1
  await writeFile(file, JSON.stringify(policy))
  await assert.rejects(run(), /bloqueado/)
  await assert.rejects(manageAccess({...rule, url: 'http://example.org/api', action: 'grant'}, home))
  await assert.rejects(manageAccess({...rule, url: rule.url + '?key=TOKEN', action: 'grant'}, home))
  await writeFile(file, '{')
  await assert.rejects(run())
})
async function mcp(t, dir) {
  const client = new Client({name: 'test', version: '1'})
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['cli.js', 'mcp', '--dir', dir, '--agent', 'qa', '--require-policy', '--allow-scripts', '--allow-bash'],
      env: {HOME: dir, CUYMAN_AGENT_TOKEN_DEMO: 'test-hidden-value'}
    })
  )
  t.after(() => client.close())
  return (name, args) => client.callTool({name: 'cuyman_' + name, arguments: args})
}
test('MCP real controla solicitudes, colecciones, flujos y credenciales sin revelar el token', async t => {
  const dir = await folder(t),
    received = []
  const server = createServer((req, res) => {
    received.push(req.headers.authorization)
    res.setHeader('X-Echo', req.headers.authorization ?? '')
    res.end(req.headers.authorization ?? 'ok')
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port + '/data'
  const collection = 'Test.postman_collection.json',
    environment = 'Local.postman_environment.json',
    flow = 'Test.cuyman.flow.json'
  await writeFile(
    join(dir, collection),
    JSON.stringify({
      info: {name: 'Test'},
      item: [
        {
          name: 'GET',
          request: {method: 'GET', url},
          event: [{listen: 'test', script: {exec: ['pm.response.json().id']}}]
        }
      ]
    })
  )
  await writeFile(join(dir, environment), JSON.stringify({name: 'Local', values: []}))
  await writeFile(
    join(dir, flow),
    JSON.stringify({
      format: 'cuyman.flow',
      version: 1,
      flow: {
        name: 'Test',
        entry: 'x',
        timeout: 10,
        nodes: [
          {
            id: 'x',
            type: 'http',
            method: 'GET',
            url,
            name: 'Leer',
            x: 0,
            y: 0,
            headers: '{}',
            body: '',
            success: '',
            error: '',
            recordBody: true,
            slowAsError: false
          }
        ]
      }
    })
  )
  const call = await mcp(t, dir)
  const rule = {action: 'grant', url, method: 'GET', environment, agent: 'qa', minutes: 10, token: 'DEMO'}
  const status = () => manageAccess({action: 'status'}, dir)
  const options = {url, environment}
  const graph = JSON.parse((await call('context', {collection, flow})).content[0].text)
  assert.ok(graph.edges.some(e => e.kind === 'alias'))
  const report = JSON.parse(
    (await call('impact', {collection, source: 'c0.0', before: '{"id":1}', after: '{}'})).content[0].text
  )
  assert.equal(report.direct[0].label, 'Script posterior')
  assert.ok((await call('request', options)).isError)
  await manageAccess(rule, dir)
  for (const change of [
    {environment: undefined},
    {url: url + '/other'},
    {method: 'DELETE'},
    {headers: {Authorization: 'xxx'}},
    {url: url + '?a=2'}
  ]) {
    assert.ok((await call('request', {...options, ...change})).isError)
  }
  assert.ok((await call('run', {environment, collection, scripts: true})).isError)
  assert.equal(received.length, 0)
  for (const [name, args] of [
    ['request', options],
    ['run', {environment, collection, scripts: false}],
    ['run_flow', {environment, flow, includeOutput: true}]
  ]) {
    const reply = await call(name, args)
    assert.ok(!reply.isError, reply.content[0].text)
    assert.ok(!JSON.stringify(reply).includes('test-hidden-value'))
  }
  assert.deepEqual(received, Array(3).fill('Bearer test-hidden-value'))
  const {rules, audit} = await status()
  assert.equal(audit.filter(e => e.action === 'response').length, 3)
  assert.ok(!JSON.stringify(audit).includes('test-hidden-value'))
  await manageAccess({action: 'revoke', id: rules[0].id}, dir)
  assert.ok((await call('run_flow', {environment, flow})).isError)
  assert.equal(received.length, 3)
})

test('las reglas se activan en caliente por agente y se aplican a cada reintento', async t => {
  const home = await folder(t),
    url = 'https://example.org/usuarios'
  const payload = {url, method: 'GET', headers: []}
  const grant = () => manageAccess({action: 'grant', agent: 'qa', url, method: 'GET', minutes: 1}, home)
  const sent = []
  const send = () =>
    agentSend(payload, () => {
      sent.push('GET')
      return {status: 200, ms: 1}
    })
  await grant()
  await assert.rejects(agentSession({home, agent: 'otro', tool: 'request'}, send), /bloqueado/)
  await assert.rejects(agentSession({home, agent: 'qa', tool: 'run_flow', executable: true}, send), /Bash/)
  await agentSession({home, agent: 'qa', tool: 'run_flow'}, async () => {
    await send()
    await manageAccess({action: 'lock'}, home)
    await assert.rejects(send(), /bloqueado/)
  })
  assert.deepEqual(sent, ['GET'])
})

test('la administración de skills y permisos exige origen, sesión y contexto local', async t => {
  const home = await folder(t)
  const {createServer: local} = await import('../server.js')
  const app = local({agentHome: home, workflowOptions: {dir: home}})
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  t.after(() => app.close())
  const base = 'http://127.0.0.1:' + app.address().port
  const html = await (await fetch(base)).text()
  const token = html.match(/name="cuyman" content="([^"]+)"/)[1]
  const post = (cmd, site) =>
    fetch(base + '/agents', {
      method: 'POST',
      body: JSON.stringify(cmd),
      headers: {
        Origin: base,
        'X-CuyMan': token,
        'Content-Type': 'application/json',
        'Sec-Fetch-Site': site
      }
    })
  assert.equal((await post({action: 'lock'}, 'cross-site')).status, 403)
  assert.equal((await (await post({action: 'status'}, 'same-origin')).json()).enabled, false)
  assert.equal((await (await post({action: 'install', client: 'codex'}, 'same-origin')).json()).installed.length, 3)
  assert.equal((await post({action: 'lock'}, 'same-origin')).status, 200)
  assert.equal((await (await post({action: 'status'}, 'same-origin')).json()).enabled, true)
})
