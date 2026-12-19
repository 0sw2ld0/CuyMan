import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {access, mkdir, readFile, writeFile} from 'node:fs/promises'
import {constants} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'
import pkg from './package.json' with {type: 'json'}
import {isNewer} from './updates.js'
import {t} from './public/i18n.js'

export const packagePath = fileURLToPath(new URL('./dist/CuyMan.vsix', import.meta.url))
const code = '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code'
const missingCode = () =>
  t('No se encontró Visual Studio Code en Aplicaciones. Descarga el VSIX y usa «Instalar desde VSIX» en VS Code.')
const failed = () =>
  t('VS Code no confirmó la instalación. Descarga el paquete y usa «Extensiones → Instalar desde VSIX».')

// Solo el proceso de escritorio inicia la sincronización. Los argumentos y el
// paquete local son fijos, nunca proceden de la página ni de una solicitud HTTP.
export function extensionManager({run = promisify(execFile), dir = join(homedir(), '.cuyman')} = {}) {
  const marker = join(dir, 'vscode-checked')
  const version = pkg.version
  async function installedVersion() {
    const {stdout} = await run(code, ['--list-extensions', '--show-versions'], {timeout: 30000})
    const rows = stdout
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => /^cuycoders\.cuyman(?:@|$)/i.test(line))
    if (!rows.length) return null
    if (rows.length !== 1 || !/^cuycoders\.cuyman@\d+\.\d+\.\d+$/i.test(rows[0])) throw new Error(failed())
    return rows[0].split('@')[1]
  }

  async function install(automatic) {
    let current
    try {
      current = await installedVersion()
    } catch (e) {
      if (e.code === 'ENOENT') {
        if (automatic) return {state: 'unavailable'}
        throw new Error(missingCode(), {cause: e})
      }
      throw new Error(failed(), {cause: e})
    }
    if (!current && automatic) return {state: 'absent'}
    if (current && !isNewer(version, current)) {
      return {installed: true, state: current === version ? 'current' : 'newer', version: current}
    }
    try {
      await access(packagePath)
    } catch {
      throw new Error(t('Falta dist/CuyMan.vsix. Genera el paquete con npm run vsix.'))
    }
    try {
      const args = ['--install-extension', packagePath]
      if (current) args.push('--force')
      await run(code, args, {timeout: 60000})
      if ((await installedVersion()) !== version) throw new Error(failed())
      return {installed: true, state: current ? 'updated' : 'installed', version}
    } catch {
      throw new Error(failed())
    }
  }

  // Si se pulsa Instalar durante el arranque, esperar y volver a leer la versión.
  let queue = Promise.resolve()
  function enqueue(automatic) {
    const result = queue.then(() => install(automatic))
    queue = result.catch(() => {})
    return result
  }
  async function sync() {
    const checked = await readFile(marker, 'utf8').catch(() => null)
    if (checked === version) return {state: 'checked'}
    const result = await enqueue(true)
    // Una instalación fallida queda pendiente para el siguiente inicio.
    if (result.state !== 'unavailable') {
      try {
        await mkdir(dir, {recursive: true, mode: 0o700})
        const flag = constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW
        await writeFile(marker, version, {flag, mode: 0o600})
      } catch {
        /* Se repetirá la comprobación sin reinstalar la misma versión. */
      }
    }
    return result
  }
  return {sync, install: () => enqueue(false)}
}
