import {readFileSync, writeFileSync, appendFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import semver from 'semver'

const file = 'macos/build.sh'
const releasesUrl = 'https://nodejs.org/dist/index.json'
const scheduleUrl = 'https://raw.githubusercontent.com/nodejs/Release/main/schedule.json'
const advisoriesUrl = 'https://raw.githubusercontent.com/nodejs/security-wg/main/vuln/core/index.json'

export function runtime(build) {
  // Leer el valor literal sin ejecutar el script de compilación de una propuesta.
  const lines = build.split('\n')
  const pins = lines.filter(line => line.startsWith('runtime='))
  const version = pins[0]?.match(/^runtime=v(\d+\.\d+\.\d+)$/)?.[1]
  if (pins.length !== 1 || !semver.valid(version)) throw Error('Versión de Node.js ausente o ambigua en ' + file)
  return {version, line: lines.indexOf(pins[0]) + 1}
}

export function check(version, releases, schedule, advisories, today = new Date().toISOString().slice(0, 10)) {
  const findings = []
  const major = semver.major(version)
  const end = schedule['v' + major]?.end
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) throw Error('Calendario de soporte incompleto')
  if (today >= end)
    findings.push({id: 'node-eol', text: `Node.js ${major} dejó de recibir soporte el ${end}. Actualiza la rama.`})

  const branch = releases.filter(
    r => semver.valid(r.version) && semver.major(r.version) === major && !semver.prerelease(r.version)
  )
  if (!branch.some(r => r.version === 'v' + version) || !branch.every(r => typeof r.security === 'boolean')) {
    throw Error('Registro de versiones de Node.js incompleto para ' + version)
  }
  const latest = branch
    .filter(r => r.security)
    .map(r => r.version)
    .sort(semver.rcompare)[0]
  if (latest && semver.gt(latest, version)) {
    findings.push({
      id: 'node-security-release',
      text: `Node.js ${version} está por detrás del parche de seguridad ${latest}. Actualiza el paquete y su SHA-256.`
    })
  }

  if (!Object.keys(advisories).length || Array.isArray(advisories)) throw Error('Catálogo de avisos vacío o inválido')
  for (const [key, notice] of Object.entries(advisories)) {
    const {vulnerable, patched, affectedEnvironments: systems} = notice
    if (
      !/^\d+$/.test(key) ||
      !vulnerable ||
      !patched ||
      !semver.validRange(vulnerable) ||
      !semver.validRange(patched)
    ) {
      throw Error('Aviso de Node.js inválido en el catálogo')
    }
    if (Array.isArray(systems) && !systems.includes('all') && !systems.includes('darwin')) continue
    if (semver.satisfies(version, vulnerable) && !semver.satisfies(version, patched)) {
      const cves = notice.cve.filter(id => /^CVE-\d{4}-\d+$/.test(id)).join(', ') || 'Aviso ' + key
      findings.push({
        id: 'node-advisory-' + key,
        text: `${cves} afecta a Node.js ${version} en macOS. Versiones corregidas: ${patched}.`
      })
    }
  }
  return findings
}

export function sarif(line, findings) {
  const rules = findings.map(({id, text}) => ({
    id,
    shortDescription: {text},
    helpUri: 'https://nodejs.org/en/blog/vulnerability'
  }))
  const results = findings.map(({id, text}) => ({
    ruleId: id,
    level: 'error',
    message: {text},
    locations: [{physicalLocation: {artifactLocation: {uri: file}, region: {startLine: line}}}]
  }))
  return {version: '2.1.0', runs: [{tool: {driver: {name: 'CuyMan Node.js', rules}}, results}]}
}

async function download(url) {
  for (let i = 0; ; i++) {
    try {
      const response = await fetch(url, {signal: AbortSignal.timeout(20000)})
      if (!response.ok) throw Error('HTTP ' + response.status)
      return await response.json()
    } catch (e) {
      if (i === 2) throw Error('No se pudo consultar ' + url, {cause: e})
      await wait(1000 * (i + 1))
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {version, line} = runtime(readFileSync(new URL('../' + file, import.meta.url), 'utf8'))
  const data = await Promise.all([releasesUrl, scheduleUrl, advisoriesUrl].map(download))
  const findings = check(version, ...data)
  console.log(
    `Node.js ${version} para macOS · ${findings.length} alertas · soporte hasta ${data[1]['v' + semver.major(version)].end}`
  )
  // Un fallo de red o de formato nunca debe cerrar alertas de un análisis anterior.
  if (process.argv[2]) {
    writeFileSync(process.argv[2], JSON.stringify(sarif(line, findings)))
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'complete=true\n')
  }
  for (const {text} of findings) {
    const prefix = process.env.GITHUB_ACTIONS ? `::error file=${file},line=${line}::` : ''
    console.error(prefix + text)
  }
  if (findings.length) process.exitCode = 1
}
