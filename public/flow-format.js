// Formato legible de los flujos compartidos. Dentro de CuyMan, las cabeceras y los cuerpos de cada paso
// son texto. En el archivo .cuyman.flow.json, el JSON válido va como objeto para que la vista previa,
// Git y los diffs muestren claves y valores en vez de comillas y saltos de línea escapados.

// Quita los espacios fuera de las cadenas para comparar dos textos JSON por contenido.
const minified = text => text.replace(/"(?:\\.|[^"\\])*"|\s+/g, m => (m[0] === '"' ? m : ''))

// Solo convierte si el objeto vuelve exactamente al mismo contenido. Así no se pierden números
// grandes, claves repetidas, escapes ni ceros como 1.0, que JSON.parse alteraría.
export function asObject(text) {
  if (typeof text !== 'string' || !/^\s*[[{]/.test(text)) return text
  try {
    const value = JSON.parse(text)
    return JSON.stringify(value) === minified(text) ? value : text
  } catch {
    return text
  }
}

export const asText = value => (value !== null && typeof value === 'object' ? JSON.stringify(value, null, 2) : value)

function convert(node, change) {
  if (!node || typeof node !== 'object') return node
  const copy = {...node}
  for (const key of ['headers', 'body']) if (Object.hasOwn(copy, key)) copy[key] = change(copy[key])
  return copy
}

// Paso con cabeceras y cuerpo legibles, para el archivo y las vistas previas.
export const readableNode = node => convert(node, asObject)
// Paso con cabeceras y cuerpo como texto, como los guarda CuyMan. Acepta los dos formatos.
export const storedNode = node => convert(node, asText)
