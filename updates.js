import {readFileSync} from 'node:fs'
import {t} from './public/i18n.js'

const current = JSON.parse(readFileSync(new URL('./package.json', import.meta.url))).version
const repo = '0sw2ld0/CuyMan'
export function isNewer(candidate, installed) {
  const parts = installed.split('.').map(Number)
  const diff = candidate
    .split('.')
    .map((v, i) => Number(v) - parts[i])
    .find(v => v !== 0)
  return diff > 0
}

export function releaseInfo(data, installed = current) {
  if (!/^v\d+\.\d+\.\d+$/.test(data.tag_name) || data.draft || data.prerelease)
    throw new Error(t('Versión publicada no válida.'))
  const latest = data.tag_name.slice(1)
  const asset = data.assets?.find(a => a.name === 'CuyMan.dmg' && a.state === 'uploaded')
  return {
    installed,
    latest,
    available: isNewer(latest, installed),
    download: asset ? 'https://github.com/' + repo + '/releases/download/v' + latest + '/CuyMan.dmg' : null
  }
}

export async function checkUpdates() {
  const res = await fetch('https://api.github.com/repos/' + repo + '/releases/latest', {
    headers: {'User-Agent': 'CuyMan/' + current, Accept: 'application/vnd.github+json'},
    signal: AbortSignal.timeout(10000),
    redirect: 'error'
  })
  if (!res.ok) throw new Error(t('GitHub respondió HTTP {status}. Inténtalo más tarde.', {status: res.status}))
  return releaseInfo(await res.json())
}
