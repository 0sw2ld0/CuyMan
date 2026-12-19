// Comparación por rutas JSON, con orden de claves indiferente y arrays por posición.
export function differences(left, right, limit = 250) {
  const rows = []
  let truncated = false,
    remaining = 100000
  if (left === right) return {rows, truncated}
  function walk(a, b, path, depth) {
    if (--remaining < 0 || rows.length >= limit) {
      truncated = true
      return
    }
    if (a === b) return
    if (
      depth < 32 &&
      a &&
      b &&
      typeof a === 'object' &&
      typeof b === 'object' &&
      Array.isArray(a) === Array.isArray(b)
    ) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const suffix = Array.isArray(a)
          ? '[' + key + ']'
          : /^[\w$]+$/.test(key)
            ? '.' + key
            : '[' + JSON.stringify(key) + ']'
        walk(
          Object.hasOwn(a, key) ? a[key] : undefined,
          Object.hasOwn(b, key) ? b[key] : undefined,
          path + suffix,
          depth + 1
        )
        if (truncated) break
      }
    } else
      rows.push({path, left: a, right: b, kind: a === undefined ? 'Añadido' : b === undefined ? 'Eliminado' : 'Cambio'})
  }
  try {
    walk(JSON.parse(left), JSON.parse(right), '$', 0)
  } catch {
    rows.length = 0
    rows.push({path: 'Cuerpo', left, right, kind: 'Cambio'})
  }
  return {rows, truncated}
}
