// Errores de uso, salida en texto y limpieza de la terminal de la CLI.
import {test, before, after} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {mkdtemp, writeFile, mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer} from '../server.js'

const app = createServer()
const cli = fileURLToPath(new URL('../cli.js', import.meta.url))
let baseUrl, dir

// Devuelve siempre {code, stdout, stderr}, también cuando la CLI termina con error.
const run = (...args) =>
  new Promise(resolve =>
    execFile(
      process.execPath,
      [cli, ...args],
      {cwd: dir, env: {...process.env, NO_COLOR: '1'}},
      (error, stdout, stderr) => resolve({code: error?.code ?? 0, stdout, stderr})
    )
  )

before(async () => {
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  baseUrl = 'http://127.0.0.1:' + app.address().port + '/api'
  dir = await mkdtemp(join(tmpdir(), 'cm-cli-'))
})
after(() => app.close())

test('ayuda y versión', async () => {
  const help = await run('--help')
  assert.equal(help.code, 0)
  assert.match(help.stdout, /cuyman/)
  assert.deepEqual(await run(), {...help})
  const version = await run('--version')
  assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/)
})

test('rechaza combinaciones de opciones inválidas con código 2 y un mensaje claro', async () => {
  const cases = [
    [['mcp', 'extra'], /Uso: cuyman mcp/],
    [['serve', 'extra'], /Uso: cuyman serve/],
    [['mcp', '--port', '4178'], /--saved-flows/],
    [[baseUrl + '/uuid', '--agent', 'qa'], /requieren el comando mcp/],
    [[baseUrl + '/uuid', '--allow-bash'], /requieren un flujo o el servidor MCP/],
    [[baseUrl + '/uuid', '--port', '9000'], /Usa --port y --open con cuyman serve/],
    [[baseUrl + '/uuid', '--scripts', '--skip-scripts'], /Elige --scripts o --skip-scripts/],
    [[baseUrl + '/uuid', '-r', 'algo'], /Usa -r con cuyman run/],
    [['GET', baseUrl + '/uuid', 'sobra'], /Uso: cuyman \[MÉTODO\] URL/],
    [['run'], /Indica un archivo de colección/],
    [['discover'], /Uso: cuyman discover/],
    [['flow', 'borrar'], /cuyman flow list o cuyman flow describe/],
    [['flow', 'list', '-X', 'POST'], /Opción no válida para flujos/],
    [['background', 'borrar'], process.platform === 'darwin' ? /Uso: cuyman background/ : /requiere macOS/]
  ]
  for (const [args, message] of cases) {
    const out = await run(...args)
    assert.equal(out.code, 2, args.join(' '))
    assert.match(out.stderr, message, args.join(' '))
    assert.match(out.stderr, /^CuyMan · /)
  }
  // Con --json el error también sale como JSON.
  const json = await run('run', '--json')
  assert.deepEqual(JSON.parse(json.stdout), {ok: false, error: 'Indica un archivo de colección Postman.'})
})

test('-i muestra estado y cabeceras, y un 404 termina con código 1', async () => {
  const ok = await run(baseUrl + '/uuid', '-i')
  assert.equal(ok.code, 0)
  assert.match(ok.stdout, /^200 OK\n/)
  assert.match(ok.stdout, /content-type: application\/json/i)
  assert.match(ok.stdout, /"uuid"/)

  const missing = await run(baseUrl + '/usuarios/999')
  assert.equal(missing.code, 1)
  assert.match(missing.stderr, /✕ GET .* 404/)
})

test('-F valida las rutas de archivo antes de enviar', async () => {
  await mkdir(join(dir, 'carpeta'), {recursive: true})
  const empty = await run('POST', baseUrl + '/eco', '-F', 'adjunto=@')
  assert.match(empty.stderr, /Falta la ruta del archivo/)
  const folder = await run('POST', baseUrl + '/eco', '-F', 'adjunto=@carpeta')
  assert.match(folder.stderr, /archivo regular/)
  const absent = await run('POST', baseUrl + '/eco', '-F', 'adjunto=@no-existe.txt')
  assert.equal(absent.code, 2)
})

test('los nombres con secuencias de escape no llegan a la terminal', async () => {
  const evil = '\u001b[2J\u001b]8;;http://ejemplo\u0007Rojo\u001b[0m\r'
  await writeFile(
    join(dir, 'escape.postman_collection.json'),
    JSON.stringify({
      info: {name: 'Escape', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'},
      item: [{name: evil, request: {method: 'GET', url: baseUrl + '/usuarios/999'}}]
    })
  )
  const list = await run('list', 'escape.postman_collection.json')
  const out = await run('run', 'escape.postman_collection.json')
  for (const text of [list.stdout, out.stderr]) {
    // eslint-disable-next-line no-control-regex -- Busca a propósito caracteres de control en la salida.
    assert.doesNotMatch(text, /[\u0000-\u0008\u000b-\u001f\u007f]/, JSON.stringify(text))
    assert.match(text, /Rojo/)
  }
  assert.equal(out.code, 1)
})

test('los flujos se listan, describen y ejecutan en texto', async () => {
  const flow = {
    format: 'cuyman.flow',
    version: 1,
    flow: {
      name: 'Consulta',
      entry: 'a',
      timeout: 10,
      nodes: [
        {
          id: 'a',
          type: 'http',
          x: 0,
          y: 0,
          name: 'UUID',
          success: 'b',
          error: '',
          method: 'GET',
          url: baseUrl + '/uuid',
          headers: '{}',
          body: ''
        },
        {
          id: 'b',
          type: 'http',
          x: 300,
          y: 0,
          name: 'Usuario {{id}}',
          success: '',
          error: '',
          method: 'GET',
          url: baseUrl + '/usuarios/{{id}}',
          headers: '{}',
          body: ''
        }
      ]
    }
  }
  await writeFile(join(dir, 'consulta.cuyman.flow.json'), JSON.stringify(flow))
  const list = await run('flow', 'list', '--dir', dir, '--port', '4999')
  assert.match(list.stdout, /consulta\.cuyman\.flow\.json/)

  const describe = await run('flow', 'describe', 'consulta.cuyman.flow.json', '--dir', dir)
  assert.match(describe.stdout, /Consulta · Inicio a/)
  assert.match(describe.stdout, /a {2}GET {2}UUID · Éxito → b · Error → Fin/)
  assert.match(describe.stdout, /Faltan variables · id/)

  const missing = await run('flow', 'run', 'consulta.cuyman.flow.json', '--dir', dir)
  assert.notEqual(missing.code, 0)

  const ok = await run('flow', 'run', 'consulta.cuyman.flow.json', '--dir', dir, '--var', 'id=2')
  assert.equal(ok.code, 0, ok.stderr)
  assert.match(ok.stdout, /success {2}GET {2}UUID {2}200/)
  assert.match(ok.stdout, /Consulta · success · \d+ ms/)

  // cuyman list/run con un archivo de flujo equivalen a describe/run.
  assert.equal((await run('list', 'consulta.cuyman.flow.json', '--dir', dir)).stdout, describe.stdout)
})

test('un flujo con Bash no se ejecuta sin --allow-bash', async () => {
  const flow = {
    format: 'cuyman.flow',
    version: 1,
    flow: {
      name: 'Shell',
      entry: 'a',
      timeout: 10,
      nodes: [
        {id: 'a', type: 'bash', x: 0, y: 0, name: 'Tocar', success: '', error: '', command: 'touch hecho', cwd: dir}
      ]
    }
  }
  await writeFile(join(dir, 'shell.cuyman.flow.json'), JSON.stringify(flow))
  const denied = await run('flow', 'run', 'shell.cuyman.flow.json', '--dir', dir)
  assert.equal(denied.code, 2)
  assert.match(denied.stderr, /Bash/)
  const {existsSync} = await import('node:fs')
  assert.ok(!existsSync(join(dir, 'hecho')))
  const allowed = await run('flow', 'run', 'shell.cuyman.flow.json', '--dir', dir, '--allow-bash')
  assert.equal(allowed.code, 0, allowed.stderr)
  assert.ok(existsSync(join(dir, 'hecho')))
})
