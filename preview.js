// Vista previa de respuestas HTML, imagen o PDF. Cada una se sirve en una dirección propia, sin scripts y sin
// acceso a CuyMan. Vive en memoria y las más antiguas se descartan.
import {randomBytes} from 'node:crypto'
import {responseKind} from './public/response-view.js'
import {t} from './public/i18n.js'

const MiB = 1024 * 1024
const isolated = list =>
  `sandbox; default-src 'none'; base-uri http: https:; style-src 'unsafe-inline' ${list}` +
  ['img-src', 'font-src', 'media-src'].map(name => `; ${name} ${list}`).join('')

// Los enlaces relativos parten de la dirección de la respuesta. Con target=_blank el aislamiento los deja sin efecto.
function withBase(bytes, url) {
  if ([0xfeff, 0xfffe].includes(bytes.length > 1 ? bytes.readUInt16BE() : 0)) return bytes
  const text = bytes.toString('latin1')
  const href = /^https?:/i.test(url ?? '') ? ` href="${new URL(url).href.replaceAll('"', '%22')}"` : ''
  const start = text.match(/^[\s\S]{0,4096}?<head(?:\s[^>]*)?>|^\s*(?:<!doctype[^>]*>)?\s*(?:<html(?:\s[^>]*)?>)?/i)[0]
  return Buffer.from(`${start}<base target="_blank"${href}>${text.slice(start.length)}`, 'latin1')
}

export function previewStore(limit = 64 * MiB) {
  const items = new Map()
  function add({type = '', data, url, external}) {
    const bytes = Buffer.from(String(data), 'base64')
    const {kind, mime} = responseKind(String(type), bytes)
    if (!['html', 'image', 'pdf'].includes(kind)) throw Error(t('Esta respuesta no tiene vista previa.'))
    const charset = String(type).match(/;\s*charset="?([\w.:-]+)/i)?.[1]
    const id = randomBytes(16).toString('hex')
    items.set(id, {
      kind,
      type: mime + (charset ? '; charset=' + charset : ''),
      bytes: kind === 'html' ? withBase(bytes, url) : bytes,
      external: external === true
    })
    let total = 0
    for (const [key, item] of [...items].reverse()) {
      total += item.bytes.length
      if (total > limit && key !== id) items.delete(key)
    }
    return {path: '/preview/' + id}
  }
  // `ancestors` son las páginas que pueden mostrarla en un marco.
  function serve(id, res, ancestors) {
    const item = items.get(id)
    if (!item) return false
    // Sin permiso no se carga nada de internet: abrir una respuesta no debe avisar a terceros.
    const policy =
      item.kind === 'pdf'
        ? "default-src 'self' 'unsafe-inline'; script-src 'none'"
        : isolated(item.external ? 'data: http: https:' : 'data:')
    res.setHeader('Content-Security-Policy', policy + '; frame-ancestors ' + ancestors)
    res.writeHead(200, {'Content-Type': item.type, 'Content-Length': item.bytes.length})
    res.end(item.bytes)
    return true
  }
  return {add, serve}
}
