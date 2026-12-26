// Ejecución de colecciones: datos, iteraciones, carpetas, informe JUnit, CLI y MCP.
import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {runCollection, select} from '../client.js'
import {readData} from '../public/run-data.js'
import {junit} from '../public/run-report.js'

const cli = fileURLToPath(new URL('../cli.js', import.meta.url))
const file = 'datos.postman_collection.json'
let base, dir, server, doc
let hits = []
const event = (listen, code) => ({listen, script: {exec: [code]}})
const command = (...args) =>
  new Promise(resolve =>
    execFile(process.execPath, [cli, ...args], {cwd: dir}, (error, stdout, stderr) =>
      resolve({code: error?.code ?? 0, stdout, stderr})
    )
  )

before(async () => {
  server = createServer((req, res) => {
    hits.push(req.url)
    res.statusCode = req.url.includes('mal') ? 500 : 200
    res.end('{}')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = 'http://127.0.0.1:' + server.address().port
  dir = await mkdtemp(join(tmpdir(), 'cm-run-'))
  doc = {
    info: {name: 'Datos <&>'},
    variable: [
      {key: 'base', value: base},
      {key: 'id', value: 'colección'}
    ],
    item: [
      {name: 'suelta', request: {method: 'GET', url: '{{base}}/suelta'}},
      {
        name: 'Grupo',
        item: [
          {
            name: 'fila',
            event: [
              event(
                'prerequest',
                `pm.variables.set('vuelta', pm.info.iteration + 1 + '-' + pm.info.iterationCount)
                pm.environment.set('visto', (pm.environment.get('visto') ?? '') + pm.iterationData.get('id'))`
              ),
              event('test', `pm.test('id "de" fila', () => pm.expect(pm.variables.get('id')).to.equal('a'))`)
            ],
            request: {method: 'GET', url: '{{base}}/{{id}}/{{vuelta}}/{{visto}}'}
          }
        ]
      }
    ]
  }
  await writeFile(join(dir, file), JSON.stringify(doc))
  await writeFile(join(dir, 'filas.csv'), '\uFEFFid;nota\r\na;"x;y"\r\nb;"dice ""hola"""\r\n')
})
after(async () => {
  server.close()
  await rm(dir, {recursive: true, force: true})
})

test('lee CSV con comillas, punto y coma o tabulador, y listas JSON', () => {
  const plain = ({columns, rows}) => [columns, rows.map(row => Object.fromEntries(row.map(v => [v.key, v.value])))]
  assert.deepEqual(plain(readData('\uFEFFa,b\r\n1,"x, ""y""\nz"\r\n\r\n2,\r\n')), [
    ['a', 'b'],
    [
      {a: '1', b: 'x, "y"\nz'},
      {a: '2', b: ''}
    ]
  ])
  assert.deepEqual(plain(readData('"a;b";c\n1;2'))[0], ['a;b', 'c'])
  assert.deepEqual(plain(readData('a\tb\n1\t2'))[1], [{a: '1', b: '2'}])
  assert.deepEqual(plain(readData('[{"n": 1, "o": {"x": [2]}, "s": "t", "v": null}, {"z": true}]')), [
    ['n', 'o', 's', 'v', 'z'],
    [{n: '1', o: '{"x":[2]}', s: 't', v: 'null'}, {z: 'true'}]
  ])
  for (const [text, message] of [
    ['a,b\n1', /fila 2 del CSV tiene 1 columnas y se esperaban 2/],
    ['a,a\n1,2', /nombre distinto/],
    ['a\n"1', /comillas sin cerrar/],
    ['a,b', /al menos una fila/],
    ['', /nombre distinto/],
    ['[1]', /lista JSON de objetos/],
    ['{"a": 1}', /lista JSON de objetos/],
    ['[{]', /JSON inválido/],
    ['a\n' + '1\n'.repeat(1001), /1 a 1000/]
  ])
    assert.throws(() => readData(text), message, text.slice(0, 20))
})

test('cada fila es una iteración: gana a la colección y las variables pasan a la siguiente', async () => {
  hits = []
  const {collection} = select(doc, undefined, 'Grupo')
  const reports = []
  const {rows} = readData([{id: 'a'}, {id: 'b'}])
  const ok = await runCollection(collection, {scripts: true, rows}, r => reports.push(r))
  assert.equal(ok, false)
  assert.deepEqual(hits, ['/a/1-2/a', '/b/2-2/ab'])
  assert.deepEqual(
    reports.map(r => [r.name, r.iteration, r.ok]),
    [
      ['Grupo / fila', 1, true],
      ['Grupo / fila', 2, false]
    ]
  )
  await assert.rejects(
    runCollection(collection, {scripts: true, iterations: 0}, () => {}),
    /1 a 1000/
  )
  await assert.rejects(
    runCollection(collection, {scripts: true, delay: 1.5}, () => {}),
    /pausa/
  )
  assert.throws(() => select(doc, undefined, 'Nada'), /Carpeta ausente/)
})

test('la pausa entre solicitudes se puede cancelar', async () => {
  const {collection} = select(doc, 'suelta')
  const controller = new AbortController()
  const start = performance.now()
  const run = runCollection(collection, {iterations: 3, delay: 5000, signal: controller.signal}, () =>
    setTimeout(() => controller.abort(), 20)
  )
  await assert.rejects(run, {name: 'AbortError'})
  assert.ok(performance.now() - start < 2000)
})

test('el informe JUnit cuenta pruebas, fallos HTTP, errores y omitidas, y escapa el texto', () => {
  const xml = junit('A <b> & "c"', [
    {name: 'bien', method: 'GET', status: 200, ms: 1500, ok: true, logs: [], tests: [{name: 't1', ok: true}]},
    {
      name: 'mal',
      iteration: 2,
      method: 'GET',
      status: 404,
      ms: 10,
      logs: [],
      tests: [
        {name: 't\u00012', ok: false, error: 'esperaba <1>'},
        {name: 't3', skipped: true}
      ]
    },
    {name: 'rota', method: 'POST', logs: [], tests: [], error: 'sin conexión'},
    {name: 'saltada', method: 'GET', logs: [], tests: [], ok: true, skipped: true}
  ])
  assert.match(
    xml,
    /^<\?xml version="1.0" encoding="UTF-8"\?>\n<testsuites name="A &lt;b&gt; &amp; &quot;c&quot;" tests="7" failures="2" errors="1" skipped="2" time="1.510">/
  )
  assert.match(xml, /<testsuite name="mal \[2\]" tests="3" failures="2" errors="0" skipped="1" time="0.010">/)
  assert.match(
    xml,
    /<testcase name="t2" classname="mal \[2\]" time="0.000">\s+<failure message="esperaba &lt;1&gt;"\/>/
  )
  assert.match(xml, /<error message="sin conexión"\/>/)
  assert.equal(xml.match(/<testcase /g).length, 7)
})

test('la CLI ejecuta una carpeta con un CSV y guarda el informe JUnit', async () => {
  hits = []
  const args = [
    'run',
    file,
    '--folder',
    'Grupo',
    '--scripts',
    '--iteration-data',
    'filas.csv',
    '--junit',
    'informe.xml'
  ]
  const out = await command(...args)
  assert.equal(out.code, 1)
  assert.match(out.stderr, /\[1\] ✓ GET Grupo \/ fila 200/)
  assert.match(out.stderr, /\[2\] ✕ GET Grupo \/ fila 200/)
  assert.deepEqual(hits, ['/a/1-2/a', '/b/2-2/ab'])
  const xml = await readFile(join(dir, 'informe.xml'), 'utf8')
  assert.match(xml, /<testsuites name="Datos &lt;&amp;&gt;" tests="4" failures="1"/)
  if (process.platform === 'darwin')
    await new Promise((resolve, reject) =>
      execFile('xmllint', ['--noout', join(dir, 'informe.xml')], error => (error ? reject(error) : resolve()))
    )

  hits = []
  const repeated = await command('run', file, '-r', 'suelta', '--iterations', '3', '--delay-ms', '1', '--json')
  assert.equal(repeated.code, 0, repeated.stdout)
  assert.deepEqual(
    JSON.parse(repeated.stdout).results.map(r => r.iteration),
    [1, 2, 3]
  )
  for (const [extra, message] of [
    [['run', file, '--iterations', '0'], /1 a 1000/],
    [['run', file, '--iterations', '2', '--iteration-data', 'filas.csv'], /cada fila es una iteración/],
    [['run', file, '--folder', 'Grupo', '-r', 'x'], /Elige -r o --folder/],
    [[base, '--junit', 'x.xml'], /son para cuyman run/]
  ]) {
    const failed = await command(...extra)
    assert.equal(failed.code, 2)
    assert.match(failed.stderr, message)
  }
})

test('MCP ejecuta una carpeta con filas de datos', async t => {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, 'mcp', '--dir', dir, '--allow-scripts'],
    stderr: 'ignore'
  })
  const client = new Client({name: 'pruebas', version: '1'})
  await client.connect(transport)
  t.after(() => client.close())
  hits = []
  const call = args => client.callTool({name: 'cuyman_run', arguments: {collection: file, scripts: true, ...args}})
  const {content} = await call({folder: 'Grupo', data: [{id: 'a'}, {id: 7}]})
  const {ok, results} = JSON.parse(content[0].text)
  assert.equal(ok, false)
  assert.deepEqual(
    results.map(r => r.iteration),
    [1, 2]
  )
  assert.deepEqual(hits, ['/a/1-2/a', '/7/2-2/a7'])
  const both = await call({folder: 'Grupo', request: 'fila'})
  assert.match(both.content[0].text, /Elige request o folder/)
})
