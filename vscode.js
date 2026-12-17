import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { access } from 'node:fs/promises'
import { promisify } from 'node:util'

export const packagePath = fileURLToPath(new URL('./dist/CuyMan.vsix', import.meta.url))
const code = '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code'
const run = promisify(execFile)

// Solo se instala el paquete de esta distribución. El navegador no elige rutas ni argumentos.
export async function installExtension() {
  try { await access(code) } catch { throw new Error('No se encontró Visual Studio Code en Aplicaciones. Descarga el VSIX y usa «Instalar desde VSIX» en VS Code.') }
  try { await access(packagePath) } catch { throw new Error('Falta dist/CuyMan.vsix. Genera el paquete con npm run vsix.') }
  try {
    await run(code, ['--install-extension', packagePath], {timeout:60000})
    const {stdout} = await run(code, ['--list-extensions'], {timeout:30000})
    if (!stdout.split(/\r?\n/).some(s => s.trim().toLowerCase() === 'cuycoders.cuyman')) throw new Error()
    return { installed:true }
  } catch {
    throw new Error('VS Code no confirmó la instalación. Descarga el paquete y usa «Extensiones → Instalar desde VSIX».')
  }
}
