// Datos para repetir una colección: un CSV con cabecera o una lista JSON de objetos.
import {maxIterations} from './run-steps.js'
import {pair} from './model.js'
import {t} from './i18n.js'

// CSV con comillas según RFC 4180. Excel en español separa con punto y coma.
function readCsv(text) {
  const separator = [',', ';', '\t']
    .map(mark => [
      mark,
      text
        .split(/\r?\n/, 1)[0]
        .replace(/"[^"]*"/g, '')
        .split(mark).length
    ])
    .sort((a, b) => b[1] - a[1])[0][0]
  const rows = [['']]
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    const row = rows.at(-1)
    if (quoted) {
      if (c !== '"') row[row.length - 1] += c
      else if (text[i + 1] === '"') {
        row[row.length - 1] += c
        i++
      } else quoted = false
    } else if (c === '"' && row.at(-1) === '') quoted = true
    else if (c === separator) row.push('')
    else if (c === '\n') rows.push([''])
    else if (c !== '\r' || text[i + 1] !== '\n') row[row.length - 1] += c
  }
  if (quoted) throw Error(t('El CSV tiene unas comillas sin cerrar.'))
  const [header, ...body] = rows.filter(row => row.length > 1 || row[0].trim())
  const columns = (header ?? []).map(name => name.trim())
  if (!columns.length || columns.some(name => !name) || new Set(columns).size !== columns.length)
    throw Error(t('La primera fila del CSV debe tener un nombre distinto en cada columna.'))
  return body.map((row, i) => {
    if (row.length !== columns.length)
      throw Error(
        t('La fila {row} del CSV tiene {n} columnas y se esperaban {expected}.', {
          row: i + 2,
          n: row.length,
          expected: columns.length
        })
      )
    return Object.fromEntries(columns.map((name, k) => [name, row[k]]))
  })
}

// Devuelve {columns, rows} con cada fila lista para usarse como variables.
export function readData(source) {
  let list = source
  if (typeof source === 'string') {
    const text = source.replace(/^\uFEFF/, '')
    if (/^\s*[[{]/.test(text)) {
      try {
        list = JSON.parse(text)
      } catch (cause) {
        throw new Error(t('JSON inválido. {error}', {error: cause.message}), {cause})
      }
    } else list = readCsv(text)
  }
  if (!Array.isArray(list) || !list.length || list.some(row => !row || typeof row !== 'object' || Array.isArray(row)))
    throw Error(t('Usa un CSV con cabecera o una lista JSON de objetos con al menos una fila.'))
  if (list.length > maxIterations) throw Error(t('Usa de 1 a {n} iteraciones.', {n: maxIterations}))
  const value = v => (typeof v === 'string' ? v : v === undefined ? '' : JSON.stringify(v))
  return {
    columns: [...new Set(list.flatMap(Object.keys))],
    rows: list.map(row => Object.entries(row).map(([key, v]) => pair(key, value(v))))
  }
}
