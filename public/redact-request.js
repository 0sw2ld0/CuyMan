// Sustituye por variables los valores privados de una solicitud antes de compartirla. Lo usan los flujos y el espacio
// de trabajo.
import {sensitive} from './flow-vars.js'
import {t} from './i18n.js'

const variable = /^(?:(?:Bearer|Basic)\s+)?{{[^{}]+}}$/i

// `used` son los nombres de variables que ya tiene la solicitud. `onHide` recibe la clave de cada valor oculto.
export function redactor(used, onHide) {
  function placeholder(key) {
    const base = 'local_' + key.replace(/[^a-zA-Z0-9_]/g, '_')
    let name = base,
      i = 0
    while (used.has(name)) name = base + ++i
    used.add(name)
    return '{{' + name + '}}'
  }
  function hide(key, value) {
    if (!sensitive.test(key) || value == null || value === '' || (typeof value === 'string' && variable.test(value)))
      return value
    onHide?.(key)
    const prefix = typeof value === 'string' ? value.match(/^(Bearer|Basic)\s+/i)?.[0] : ''
    return (prefix || '') + placeholder(key)
  }
  const params = (match, sep, key, value) => {
    let decoded = key
    try {
      decoded = decodeURIComponent(key)
    } catch {}
    return sep + key + '=' + hide(decoded, value)
  }
  return {
    hide,
    rows(lists) {
      for (const rows of lists)
        for (const row of rows ?? []) {
          row.value = hide(row.key, row.value)
          delete row.raw
        }
    },
    url: text => text.replace(/^(https?:\/\/)[^/?#]*@/i, '$1').replace(/([?&])([^=?&#]+)=([^&#]*)/g, params),
    body(text) {
      if (!text) return text
      let changed = false
      try {
        const body = JSON.parse(text, (k, v) => {
          const safe = hide(k, v)
          if (safe !== v) changed = true
          return safe
        })
        return changed ? JSON.stringify(body) : text
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw new Error(t('Revisa la profundidad del JSON.'), {cause: error})
        return text.replace(/(^|&)([^=&\s]+)=([^&]*)/g, params)
      }
    }
  }
}
