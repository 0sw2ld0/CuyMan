import {t} from './public/i18n.js'
const supported = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'])

// Proyección acotada del contrato de respuesta. Las referencias se resuelven en el importador.
export function responseCases(operation, ref, warnings) {
  const cases = []
  let count = 0
  function project(input, parents) {
    const s = ref(input)
    if (parents.includes(s) || parents.length >= 12 || ++count > 300) {
      warnings.add(t('Se omitieron partes recursivas o extensas de los contratos de respuesta.'))
      return {types: []}
    }
    const branch = [...parents, s]
    const raw = s.type ?? (s.properties ? 'object' : s.items ? 'array' : undefined)
    const types = [].concat(raw ?? []).filter(type => supported.has(type))
    const rule = {types}
    if ((s.nullable || s['x-nullable']) && types.length && !types.includes('null')) types.push('null')
    if (s.oneOf || s.anyOf) warnings.add(t('Se omitieron las alternativas oneOf y anyOf de las respuestas.'))
    if (Array.isArray(s.allOf)) rule.all = s.allOf.map(part => project(part, branch))
    if (s.properties || s.required) {
      const required = new Set(Array.isArray(s.required) ? s.required : [])
      const keys = new Set([...Object.keys(s.properties ?? {}), ...required])
      rule.fields = []
      for (const key of keys) {
        if (typeof key !== 'string') continue
        const child = Object.hasOwn(s.properties ?? {}, key) ? ref(s.properties[key]) : {}
        if (!child.writeOnly) rule.fields.push({key, required: required.has(key), rule: project(child, branch)})
      }
    }
    if (s.items) rule.items = project(s.items, branch)
    const limits = types.includes('array')
      ? [s.minItems, s.maxItems]
      : types.includes('string')
        ? [s.minLength, s.maxLength]
        : [s.minimum, s.maximum]
    if (Number.isFinite(limits[0])) rule.min = limits[0]
    if (Number.isFinite(limits[1])) rule.max = limits[1]
    return rule
  }
  for (const [key, response] of Object.entries(operation.responses ?? {})) {
    if (!/^[1-5]\d\d$/.test(key)) continue
    const r = ref(response)
    const mime = Object.keys(r.content ?? {}).find(k => /[/+]json(?:\s*;|$)/i.test(k))
    const schema = mime ? r.content[mime]?.schema : r.schema
    const json =
      !!(mime || (schema && !operation.produces?.every(m => !m.includes('json')))) &&
      ![204, 205, 304].includes(Number(key))
    cases.push({status: Number(key), json, rule: json && schema ? project(schema, []) : undefined})
  }
  return cases
}
