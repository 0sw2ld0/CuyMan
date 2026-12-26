// Qué es una respuesta según su Content-Type o, si no lo dice, sus primeros bytes.
const images = ['png', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'svg+xml', 'x-icon', 'vnd.microsoft.icon']
const signatures = [
  ['application/pdf', '%PDF-'],
  ['image/png', '\x89PNG\r\n'],
  ['image/jpeg', '\xff\xd8\xff'],
  ['image/gif', 'GIF8']
]
export function responseKind(type, bytes) {
  let mime = type.split(';')[0].trim().toLowerCase()
  if (['', 'application/octet-stream', 'binary/octet-stream'].includes(mime)) {
    const start = String.fromCharCode(...bytes.slice(0, 12))
    mime = signatures.find(([, text]) => start.startsWith(text))?.[0] ?? mime
    if (/^RIFF....WEBP/s.test(start)) mime = 'image/webp'
  }
  const kind = ['text/html', 'application/xhtml+xml'].includes(mime)
    ? 'html'
    : mime === 'text/event-stream'
      ? 'events'
      : mime === 'application/pdf'
        ? 'pdf'
        : images.includes(mime.replace(/^image\//, '')) && mime.startsWith('image/')
          ? 'image'
          : undefined
  return {kind, mime}
}

export const formatBytes = n =>
  n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(2) + ' MB' : n >= 1024 ? (n / 1024).toFixed(2) + ' KB' : n + ' B'

const extensions = {
  'image/jpeg': 'jpg',
  'image/svg+xml': 'svg',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'application/xhtml+xml': 'xhtml',
  'text/javascript': 'js',
  'application/javascript': 'js',
  'text/markdown': 'md',
  'application/gzip': 'gz',
  'application/x-yaml': 'yaml'
}
const known = 'html css csv xml yaml pdf zip png gif webp avif bmp mp4 webm mpeg ogg wav rtf'.split(' ')
export function fileExtension({mime, json, isText}) {
  if (json) return 'json'
  const name = mime.split('/')[1]?.replace(/^.*\+/, '')
  return extensions[mime] ?? (known.includes(name) ? name : isText ? 'txt' : 'bin')
}

// Resalta las apariciones de un texto dentro de los bloques de código y devuelve sus marcas, agrupadas por
// aparición: el coloreado puede repartir una entre varios elementos.
export function markMatches(root, query, limit) {
  const pattern = new RegExp(query.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'), 'giu')
  const found = []
  for (const block of root.querySelectorAll('.line code, pre')) {
    const ranges = []
    for (const match of block.textContent.matchAll(pattern)) {
      if (found.length === limit) break
      const marks = []
      found.push(marks)
      ranges.push({from: match.index, to: match.index + match[0].length, marks})
    }
    if (!ranges.length) continue
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    const nodes = []
    while (walker.nextNode()) nodes.push(walker.currentNode)
    let start = 0
    for (const node of nodes) {
      const text = node.data
      const pieces = []
      let at = 0
      while (ranges.length && ranges[0].from < start + text.length) {
        const {from, to, marks} = ranges[0]
        const mark = document.createElement('mark')
        const [a, b] = [Math.max(from - start, 0), Math.min(to - start, text.length)]
        mark.textContent = text.slice(a, b)
        pieces.push(text.slice(at, a), mark)
        marks.push(mark)
        at = b
        if (to > start + text.length) break
        ranges.shift()
      }
      if (pieces.length) node.replaceWith(...pieces, text.slice(at))
      start += text.length
    }
    if (found.length === limit) break
  }
  return found
}
