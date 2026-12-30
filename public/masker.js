// Oculta credenciales en textos y datos antes de guardarlos o exportarlos. Lo usan el historial de los flujos y los
// informes en Markdown.
import {sensitive} from './flow-vars.js'

export const hidden = '***'
const plain = /^(?:true|false|null|bearer|basic|\*+|\s*)$/i
// Nombres de campo, como access_token, que a veces son el valor de una variable.
const fieldName = /^(?:[a-z]+[-_])*(?:token|key|password|secret|authorization)$/
const word = '[\\w.$-]{0,40}'
// «clave: valor», "clave": "valor", clave=valor y el JSON escapado dentro de un texto.
const pair = new RegExp(
  `(\\\\*["']?)(${word}(?:${sensitive.source})${word})\\1(\\s*[:=]\\s*)` +
    `(\\\\+"[^"\\\\]*(?:\\\\+")?|"(?:\\\\.|[^"\\\\])*"?|'[^'\\n]*'?|[^\\s&,;<>"'{}[\\]\\\\]+)`,
  'gi'
)
const element = new RegExp(`(<(${word}(?:${sensitive.source})${word})(?:\\s[^<>]*)?>)([^<]+)(?=</)`, 'gi')

// Oculta por nombre, y también donde se repitan, los secretos que encuentra y los de `variables`.
export function masker(variables = []) {
  const secrets = new Set()
  function learn(value, min = 8) {
    if (typeof value !== 'string' || secrets.size >= 500) return
    const secret = value.replace(/^(?:bearer|basic)\s+/i, '').trim()
    if (secret.length < min || plain.test(secret) || fieldName.test(secret) || /^https?:|{{/i.test(secret)) return
    secrets.add(secret)
  }
  for (const {key, value, type} of variables) if (type === 'secret' || sensitive.test(key)) learn(value, 4)

  function seal(text) {
    for (const secret of [...secrets].sort((a, b) => b.length - a.length))
      for (const form of new Set([secret, JSON.stringify(secret).slice(1, -1), encodeURIComponent(secret)])) {
        if (!text.includes(form)) continue
        // Uno corto también puede ser parte de una palabra cualquiera.
        if (form.length >= 8) text = text.replaceAll(form, hidden)
        else
          text = text.replace(
            new RegExp('(^|\\W)' + form.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '(?!\\w)', 'g'),
            (match, before) => before + hidden
          )
      }
    return text
  }
  function text(value) {
    return value
      .replace(/\beyJ[\w-]{5,}\.[\w-]+(?:\.[\w-]*)?/g, hidden)
      .replace(/\b(bearer|basic)\s+[\w=./+~-]{6,}/gi, '$1 ' + hidden)
      .replace(element, (match, open, name, secret) => {
        learn(secret)
        return open + hidden
      })
      .replace(pair, (match, quote, name, separator, secret) => {
        const [mark = ''] = /^\\*["']/.exec(secret) ?? []
        const inside = secret.slice(mark.length, mark && secret.endsWith(mark) ? -mark.length : undefined)
        if (plain.test(inside) || /^{{[^{}]+}}$/.test(inside)) return match
        learn(inside)
        return quote + name + quote + separator + mark + hidden + mark
      })
  }
  // Un objeto o una lista bajo un nombre sensible se ocultan enteros.
  function data(value, key = '') {
    if (sensitive.test(key) && value !== null && value !== '' && typeof value !== 'boolean') {
      learn(value)
      return hidden
    }
    if (Array.isArray(value)) return value.map(item => data(item))
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, data(v, k)]))
    return typeof value === 'string' ? text(value) : value
  }
  function header(name, value, credentials = []) {
    if (!sensitive.test(name) && !credentials.some(key => key.toLowerCase() === name.toLowerCase())) return text(value)
    learn(value)
    return /^(?:bearer|basic)\s/i.exec(value)?.[0].concat(hidden) ?? hidden
  }
  const url = (value, credentials = []) =>
    text(
      value
        .replace(/^(\w+:\/\/)[^/?#]*@/, '$1')
        .replace(/([?&#])([^=?&#]+)=([^&#]*)/g, (match, separator, key, secret) => {
          let name = key
          try {
            name = decodeURIComponent(key)
          } catch {}
          if (!secret || (!sensitive.test(name) && !credentials.includes(name))) return match
          learn(secret)
          return separator + key + '=' + hidden
        })
    )
  return {data, header, seal, text, url}
}
