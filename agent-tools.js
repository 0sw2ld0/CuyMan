import {homedir} from 'node:os'
import {join, resolve} from 'node:path'
import {lstat, mkdir, readFile, readdir, writeFile} from 'node:fs/promises'
import {sourceFile, discover, generateCollection} from './public/discovery.js'
import {exportCollection} from './public/model.js'
import {manageAccess} from './agent-access.js'
import {t} from './public/i18n.js'

export async function scanProject(folder, base) {
  const files = []
  let size = 0
  async function walk(relative) {
    const path = resolve(folder, relative || '.')
    if (!(await lstat(path)).isDirectory()) throw Error(t('Elige una carpeta local sin enlaces.'))
    for (const entry of await readdir(path, {withFileTypes: true})) {
      const name = join(relative, entry.name)
      if (entry.isDirectory() && sourceFile(name + '/test.js')) await walk(name)
      else if (entry.isFile() && sourceFile(name)) {
        const filename = join(folder, name)
        const stat = await lstat(filename)
        if (!stat.isFile()) continue
        size += stat.size
        if (files.length >= 1000 || stat.size > 512000 || size > 10000000)
          throw Error(t('Selecciona una carpeta de código más pequeña.'))
        files.push({name, text: await readFile(filename, 'utf8')})
      }
    }
  }
  await walk('')
  const {routes, warnings} = discover(files)
  return {collection: exportCollection(generateCollection(routes, base)), warnings}
}

const skills = ['cuyman-discover', 'cuyman-impact', 'cuyman-verify']
const clients = {codex: '.codex', claude: '.claude', agents: '.agents'}
async function safeDir(dir) {
  await mkdir(dir, {mode: 0o700}).catch(e => {
    if (e.code !== 'EEXIST') throw e
  })
  if (!(await lstat(dir)).isDirectory()) throw Error(t('La instalación requiere una carpeta real sin enlaces.'))
}
async function install(client, home) {
  if (!Object.hasOwn(clients, client)) throw Error(t('Agente desconocido.'))
  let folder = join(home, clients[client])
  await safeDir(folder)
  folder = join(folder, 'skills')
  await safeDir(folder)
  const installed = [],
    unchanged = [],
    conflicts = []
  for (const name of skills) {
    const text = await readFile(new URL('./skills/' + name + '/SKILL.md', import.meta.url), 'utf8')
    const directory = join(folder, name)
    await safeDir(directory)
    const target = join(directory, 'SKILL.md')
    try {
      await writeFile(target, text, {flag: 'wx', mode: 0o600})
      installed.push(name)
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      const stat = await lstat(target)
      if (stat.isFile() && stat.size === Buffer.byteLength(text) && (await readFile(target, 'utf8')) === text)
        unchanged.push(name)
      else conflicts.push(name)
    }
  }
  return {installed, unchanged, conflicts}
}
export function agentTools(cmd, home = homedir()) {
  if (cmd.action === 'install') return install(cmd.client, home)
  return manageAccess(cmd, home)
}
