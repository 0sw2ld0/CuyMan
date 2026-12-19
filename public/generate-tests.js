import {t} from './i18n.js'

// Se infieren tipos y presencia, nunca valores literales de las respuestas.
const typeOf = value => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value)
const maxRules = 300

export function inferShape(value) {
  let fields = 0,
    visits = 0
  function collect(values, depth) {
    visits += values.length
    if (depth > 12 || ++fields > maxRules || visits > 30000)
      throw Error(t('Usa una muestra más pequeña para inferir las pruebas.'))
    const types = [...new Set(values.map(typeOf))]
    const rule = {types}
    const objects = values.filter(v => typeOf(v) === 'object')
    if (objects.length) {
      const properties = new Map()
      for (const obj of objects) {
        for (const [key, v] of Object.entries(obj)) {
          if (!properties.has(key)) properties.set(key, [])
          properties.get(key).push(v)
        }
      }
      rule.fields = Array.from(properties, ([key, rows]) => ({
        key,
        required: rows.length === objects.length,
        rule: collect(rows, depth + 1)
      }))
    }
    const elements = values.filter(Array.isArray).flat()
    if (elements.length) rule.items = collect(elements, depth + 1)
    return rule
  }
  return collect([value], 0)
}

// Función autónoma para el script portable. No depende del entorno de CuyMan.
function validate(value, rule, path) {
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value
  const valid =
    !rule.types.length || rule.types.includes(type) || (rule.types.includes('integer') && Number.isInteger(value))
  if (!valid) throw Error(path + ' esperaba ' + rule.types.join(' o ') + ', recibió ' + type)
  if (type === 'null') return
  for (const part of rule.all ?? []) validate(value, part, path)
  if (type === 'object') {
    for (const field of rule.fields ?? []) {
      const key = field.key
      const next = path + '[' + JSON.stringify(key) + ']'
      if (Object.prototype.hasOwnProperty.call(value, key)) validate(value[key], field.rule, next)
      else if (field.required) throw Error('Falta ' + next)
    }
  }
  if (type === 'array' && rule.items) value.forEach((item, i) => validate(item, rule.items, path + '[' + i + ']'))
  if (type === 'number' || type === 'array' || type === 'string') {
    const n = type === 'number' ? value : type === 'array' ? value.length : Array.from(value).length
    if (n < rule.min || n > rule.max) throw Error('Fuera de rango en ' + path)
  }
}

export function generateTests({status, json = false, rule, thresholdMs, contentType = false}) {
  if (!Number.isInteger(status) || status < 100 || status > 599) throw Error(t('Indica un estado HTTP de 100 a 599.'))
  const tests = [`pm.test("HTTP ${status}", () => pm.response.to.have.status(${status}))`]
  if (thresholdMs !== undefined) {
    if (!Number.isInteger(thresholdMs) || thresholdMs < 1 || thresholdMs > 120000)
      throw Error(t('Usa un tiempo de 1 a 120000 ms.'))
    tests.push(`pm.test("${t('Hasta {ms} ms', {ms: thresholdMs})}", () => {
  pm.expect(pm.response.responseTime).to.be.at.most(${thresholdMs})
})`)
  }
  if (json) {
    if ([204, 205, 304].includes(status)) throw Error(t('Este estado HTTP no admite un cuerpo JSON.'))
    if (contentType)
      tests.push(`pm.test("${t('Contenido JSON')}", () => {
  pm.expect(pm.response.headers.get("Content-Type") || "").to.match(/[/+]json(?:\\s*;|$)/i)
})`)
    if (rule) {
      const schema = JSON.stringify(rule, null, 2)
      if (schema.length > 64000) throw Error(t('La estructura es demasiado grande. Reduce la muestra.'))
      tests.push(`pm.test("${t('Estructura JSON')}", () => {
  ${validate.toString().replaceAll('\n', '\n  ')}
  const schema = ${schema.replaceAll('\n', '\n  ')}
  validate(pm.response.json(),schema,"$")
})`)
    } else tests.push(`pm.test("${t('JSON válido')}", () => { pm.response.json() })`)
  }
  return tests.join('\n\n')
}

export function appendTests(events, code) {
  if (events.some(e => e.listen === 'test' && !e.disabled && e.code.trim() === code.trim())) return false
  events.push({listen: 'test', code})
  return true
}
