import test from 'node:test'
import assert from 'node:assert/strict'
import {check, runtime, sarif} from '../tools/audit-node.js'

const schedule = {v22: {end: '2027-04-30'}}
const releases = [
  {version: 'v22.22.3', security: false},
  {version: 'v24.4.0', security: true},
  {version: 'v22.25.0', security: false},
  {version: 'v22.24.0', security: true}
]
const notice = {
  vulnerable: '22.x || 24.x',
  patched: '^22.24.0 || ^24.4.0',
  cve: ['CVE-2026-12345'],
  affectedEnvironments: ['all']
}
const scan = (version, db) => check(version, releases, schedule, db, '2026-12-18')

test('la auditoría obtiene la versión exacta y su línea sin ejecutar el script', () => {
  const build = '# build\nruntime=v22.24.0\n'
  assert.deepEqual(runtime(build), {version: '22.24.0', line: 2})
  for (const invalid of ['', 'runtime=$(node -v)', 'runtime=v22.x', build + build])
    assert.throws(() => runtime(invalid))
})

test('el parche de seguridad se detecta aun si el aviso todavía no figura para macOS', () => {
  const db = {1: {...notice, affectedEnvironments: ['win32']}}
  assert.deepEqual(
    scan('22.22.3', db).map(x => x.id),
    ['node-security-release']
  )
  assert.deepEqual(scan('22.24.0', db), [])
})

test('el informe identifica la CVE aplicable y se limpia al actualizar el paquete', () => {
  const db = {42: {...notice, affectedEnvironments: ['darwin']}}
  const results = sarif(6, scan('22.22.3', db)).runs[0].results
  assert.equal(results.length, 2)
  assert.match(results[1].message.text, /CVE-2026-12345/)
  assert.equal(results[1].locations[0].physicalLocation.region.startLine, 6)
  assert.deepEqual(sarif(6, scan('22.24.0', db)).runs[0].results, [])
})

test('se alerta del fin de soporte aunque no haya parches pendientes', () => {
  const alerts = check('22.24.0', releases, schedule, {1: notice}, '2027-04-30')
  assert.equal(alerts[0].id, 'node-eol')
})

test('los catálogos incompletos no generan una auditoría limpia', () => {
  assert.throws(() => scan('22.24.0', {}))
  assert.throws(() => scan('22.24.0', {1: {...notice, patched: '???'}}))
  assert.throws(() => check('22.24.0', [], schedule, {1: notice}))
  assert.throws(() => check('22.24.0', releases, {}, {1: notice}))
})
