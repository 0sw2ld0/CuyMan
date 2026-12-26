// Carpetas de una colección. `items` sigue siendo la lista plana que se ejecuta y `layout` guarda la forma
// del árbol: identificadores de solicitudes y carpetas {key, name, items}. Cada solicitud recuerda sus
// carpetas en `folders` (nombres) y `folderKeys` (claves).
export const folderKeys = r =>
  (r.folders ?? []).map((_, i) => r.folderKeys?.[i] ?? JSON.stringify(r.folders.slice(0, i + 1)))

const idOf = node => node.r?.id ?? node.key

// Árbol de nodos {r} y {key, name, items}. Lo que `layout` no menciona se añade al final de su carpeta.
export function outline(c) {
  const pending = new Map(c.items.map(r => [r.id, r]))
  const index = new Map()
  const build = nodes =>
    nodes.flatMap(node => {
      if (typeof node === 'string') {
        const r = pending.get(node)
        pending.delete(node)
        return r ? [{r}] : []
      }
      const folder = {key: node.key, name: node.name, items: build(node.items)}
      index.set(node.key, folder)
      return [folder]
    })
  const root = build(c.layout ?? [])
  for (const r of pending.values()) {
    let list = root
    for (const [i, key] of folderKeys(r).entries()) {
      if (!index.has(key)) {
        index.set(key, {key, name: r.folders[i], items: []})
        list.push(index.get(key))
      }
      list = index.get(key).items
    }
    list.push({r})
  }
  return root
}

// Guarda el árbol: ordena `items` como se ve y actualiza las carpetas de cada solicitud.
export function arrange(c, root = outline(c)) {
  const items = []
  const walk = (nodes, names, keys) =>
    nodes.map(node => {
      if (!node.r) {
        const {key, name} = node
        return {key, name, items: walk(node.items, [...names, name], [...keys, key])}
      }
      node.r.folders = names
      node.r.folderKeys = keys
      items.push(node.r)
      return node.r.id
    })
  c.layout = walk(root, [], [])
  c.items.splice(0, c.items.length, ...items)
}

function find(root, id, parent = '') {
  for (const [index, node] of root.entries()) {
    if (idOf(node) === id) return {node, list: root, index, parent}
    const found = node.items && find(node.items, id, node.key)
    if (found) return found
  }
}
const listOf = (root, key) => (key ? find(root, key)?.node.items : root)
const requestsIn = nodes => nodes.flatMap(node => (node.r ? [node.r] : requestsIn(node.items)))

// Todas las carpetas en orden, con su ruta «A / B» y sus solicitudes, también las de subcarpetas.
export function folderList(c) {
  const visit = (nodes, path, parents) =>
    nodes
      .filter(node => !node.r)
      .flatMap(node => {
        const {key, name, items} = node
        const names = [...path, name]
        const keys = [...parents, key]
        const folder = {key, name, names, keys, path: names.join(' / '), nested: nestedKeys(node)}
        return [{...folder, requests: requestsIn(items)}, ...visit(items, names, keys)]
      })
  return visit(outline(c), [], [])
}

export const orderedItems = c => requestsIn(outline(c))
export const parentOf = (c, id) => find(outline(c), id)?.parent ?? ''

export function addFolder(c, name, parent = '') {
  const root = outline(c)
  const key = crypto.randomUUID()
  ;(listOf(root, parent) ?? root).push({key, name, items: []})
  arrange(c, root)
  return key
}

export function renameFolder(c, key, name) {
  const root = outline(c)
  find(root, key).node.name = name
  arrange(c, root)
}

const nestedKeys = node => [node.key, ...node.items.filter(n => !n.r).flatMap(nestedKeys)]

// Quita la carpeta con lo que contiene y devuelve los identificadores de sus solicitudes.
export function removeFolder(c, key) {
  const root = outline(c)
  const {node, list, index} = find(root, key)
  list.splice(index, 1)
  for (const nested of nestedKeys(node))
    for (const field of ['folderEvents', 'folderMeta', 'folderAuth']) delete c[field]?.[nested]
  arrange(c, root)
  return requestsIn([node]).map(r => r.id)
}

// Mueve una solicitud o carpeta a otra carpeta, delante de `before` o al final. Devuelve false si no se puede.
export function place(c, id, {parent = '', before} = {}) {
  const root = outline(c)
  const from = find(root, id)
  if (!from || id === before || (!from.node.r && nestedKeys(from.node).includes(parent))) return false
  const target = listOf(root, parent)
  if (!target) return false
  from.list.splice(from.index, 1)
  const at = before === undefined ? -1 : target.findIndex(node => idOf(node) === before)
  target.splice(at < 0 ? target.length : at, 0, from.node)
  arrange(c, root)
  return true
}

// Vecinos de la misma carpeta, para subir o bajar un puesto.
export function step(c, id, delta) {
  const root = outline(c)
  const {node, list, index} = find(root, id)
  const next = index + delta
  if (next < 0 || next >= list.length) return false
  list.splice(index, 1)
  list.splice(next, 0, node)
  arrange(c, root)
  return true
}
