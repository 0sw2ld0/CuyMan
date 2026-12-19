// Plantillas HTML que escapan solas. Todo valor interpolado en html`…` se escapa salvo que ya sea
// HTML seguro: otra plantilla html, una lista de ellas o raw() para marcado fijo y revisado.
// Así basta con usar html`…` para que un nombre, una URL o una respuesta no puedan inyectar HTML.

const SAFE = Symbol('html seguro')

export class SafeHtml {
  constructor(text) {
    this[SAFE] = text
  }
  toString() {
    return this[SAFE]
  }
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

// Solo para marcado escrito en el propio código, nunca para datos.
export const raw = text => new SafeHtml(String(text ?? ''))

export const isSafe = value => value instanceof SafeHtml

// Con globalThis.cuymanHtmlDebug activo, avisa cuando se escapa marcado de la propia interfaz o un texto
// que ya estaba escapado. Las pruebas lo usan para detectar HTML que se quedó fuera de html`…`.
// Solo mira las etiquetas que usa CuyMan, para que los datos de prueba con <img> o <script> no avisen.
const OWN_MARKUP =
  /<\/?(?:svg|path|button|span|div|label|input|select|option|textarea|p|b|strong|small|i|pre|code|details|summary|table|thead|tbody|tr|td|th|ul|li|section|article|mark|kbd|progress|nav|h[1-6]|em)\b[^>]*>/i
function warn(text) {
  if (!globalThis.cuymanHtmlDebug) return
  if (OWN_MARKUP.test(text) || /&(?:amp|lt|gt|quot|#39);/.test(text)) {
    console.error('CuyMan html: se escapó un texto con marcado · ' + text.slice(0, 120))
  }
}

function render(value) {
  if (value == null || value === false || value === true) return ''
  if (value instanceof SafeHtml) return value[SAFE]
  if (Array.isArray(value)) return value.map(render).join('')
  const text = String(value)
  warn(text)
  return escapeHtml(text)
}

export function html(strings, ...values) {
  let out = strings[0]
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1]
  return new SafeHtml(out)
}

// Une fragmentos como lo haría .join(), conservando que el resultado es HTML seguro. Una lista vacía da
// '' para que `joinHtml(lista) || alternativa` siga funcionando.
export function joinHtml(items, separator = '') {
  const out = items.map(render).join(render(separator))
  return out ? raw(out) : ''
}
