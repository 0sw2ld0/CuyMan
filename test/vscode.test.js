import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {extensionManager, packagePath} from '../vscode.js'
import {createServer} from '../server.js'
import pkg from '../package.json' with {type: 'json'}

async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), 'cuyman-vscode-'))
  t.after(() => rm(dir, {recursive: true, force: true}))
  return dir
}

async function fixture(t, installed) {
  const dir = await directory(t)
  const calls = []
  const editor = {installed, apply: true, calls, dir}
  const run = async (file, args) => {
    assert.equal(file, '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code')
    calls.push(args)
    if (editor.error) throw editor.error
    if (args[0] === '--list-extensions') {
      assert.deepEqual(args, ['--list-extensions', '--show-versions'])
      return {
        stdout:
          'cuycoders.cuyman-other@0.0.1\r\n' + (editor.installed ? 'CuyCoders.CuyMan@' + editor.installed + '\r\n' : '')
      }
    }
    assert.deepEqual(args, ['--install-extension', packagePath, ...(editor.installed ? ['--force'] : [])])
    if (editor.apply) editor.installed = pkg.version
  }
  editor.start = () => extensionManager({run, dir})
  return editor
}

test('sin extensión no instala nada hasta que el usuario lo pide', async t => {
  const editor = await fixture(t, null)
  assert.equal((await editor.start().sync()).state, 'absent')
  assert.equal(editor.calls.length, 1)
  assert.equal((await editor.start().install()).state, 'installed')
  assert.equal(editor.installed, pkg.version)
})

test('al actualizar la app se verifica el VSIX una vez y se respeta una desinstalación', async t => {
  const editor = await fixture(t, '0.9.9')
  const marker = join(editor.dir, 'vscode-checked')
  await writeFile(marker, '0.9.9')
  assert.deepEqual(await editor.start().sync(), {state: 'updated', version: pkg.version, installed: true})
  assert.equal(editor.calls.length, 3)
  assert.equal((await editor.start().sync()).state, 'checked')
  assert.equal(editor.calls.length, 3)
  editor.installed = null
  await writeFile(marker, '0.9.9')
  assert.equal((await editor.start().sync()).state, 'absent')
  assert.equal(editor.calls.length, 4)
})

test('no reinstala ni rebaja versiones y rechaza resultados ambiguos', async t => {
  for (const [version, state] of [
    [pkg.version, 'current'],
    ['100.0.0', 'newer']
  ]) {
    const editor = await fixture(t, version)
    assert.equal((await editor.start().sync()).state, state)
    assert.equal((await editor.start().install()).state, state)
    assert.equal(editor.calls.length, 2)
  }
  const editor = await fixture(t, 'desconocida')
  await assert.rejects(editor.start().sync(), /no confirmó/)
  assert.equal(editor.calls.length, 1)
})

test('reintenta al abrir si VS Code falta o la instalación no se confirmó', async t => {
  const editor = await fixture(t, '0.1.0')
  editor.error = Object.assign(new Error(), {code: 'ENOENT'})
  assert.equal((await editor.start().sync()).state, 'unavailable')
  await assert.rejects(editor.start().install(), /No se encontró/)
  editor.error = null
  editor.apply = false
  await assert.rejects(editor.start().sync(), /no confirmó/)
  editor.apply = true
  const manager = editor.start()
  await Promise.all([manager.sync(), manager.install()])
  assert.equal(editor.installed, pkg.version)
  assert.equal(editor.calls.filter(args => args[0] === '--install-extension').length, 2)
})

test('solo el servidor de escritorio sincroniza al iniciar y el navegador solo lee el resultado', async t => {
  for (const [syncVSCode, embedKey, state] of [
    [false, null, 'inactive'],
    [true, 'editor', 'inactive'],
    [true, null, 'failed']
  ]) {
    let count = 0
    const extensions = {
      async sync() {
        count++
        throw Error('detalle privado')
      }
    }
    const app = createServer({syncVSCode, embedKey, extensions, workflowOptions: {dir: await directory(t)}})
    app.listen(0, '127.0.0.1')
    await once(app, 'listening')
    try {
      const origin = 'http://127.0.0.1:' + app.address().port
      const token = (await (await fetch(origin)).text()).match(/name="cuyman" content="([a-f0-9]+)"/)[1]
      const status = async () =>
        (
          await fetch(origin + '/vscode-status', {
            method: 'POST',
            body: '{}',
            headers: {Origin: origin, 'Content-Type': 'application/json', 'X-CuyMan': token}
          })
        ).json()
      assert.deepEqual(await status(), {state})
      assert.deepEqual(await status(), {state: 'inactive'})
      assert.equal(count, state === 'failed' ? 1 : 0)
    } finally {
      app.close()
    }
  }
})
