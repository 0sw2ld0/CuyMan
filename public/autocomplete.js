// Sugiere variables al escribir {{ en cualquier campo de una solicitud.
import {html} from './html.js'
import {t} from './i18n.js'

const limit = 60
// Texto entre las llaves abiertas y el cursor, o undefined si no se está escribiendo una variable.
export function openReference(text, caret) {
  const start = text.lastIndexOf('{{', caret - 1)
  if (start < 0 || start + 2 > caret) return
  const query = text.slice(start + 2, caret)
  if (/[{}\n]/.test(query)) return
  // Lo que ya hubiera hasta }} se sustituye entero.
  const rest = text.slice(caret).match(/^[^{}\n]*?}}/)?.[0]
  return {start, query: query.trimStart(), end: caret + (rest?.length ?? 0)}
}
// Primero las que empiezan por lo escrito y después las que lo contienen.
export function suggest(items, query) {
  const text = query.toLowerCase()
  const rank = ({key}) => {
    const name = key.toLowerCase()
    return name.startsWith(text) || name.replace(/^\$(random)?/, '').startsWith(text) ? 0 : name.includes(text) ? 1 : 2
  }
  return items
    .map(item => ({item, order: rank(item)}))
    .filter(row => row.order < 2)
    .sort((a, b) => a.order - b.order)
    .map(row => row.item)
}

const copied =
  'font letter-spacing line-height text-indent text-transform tab-size word-break overflow-wrap padding border box-sizing'
// Elemento invisible con la misma letra y el mismo ancho que un campo, para medir dónde cae su texto.
export function fieldMirror(field) {
  const area = field.tagName === 'TEXTAREA'
  const style = getComputedStyle(field)
  const mirror = document.createElement('div')
  for (const name of copied.split(' ')) mirror.style.setProperty(name, style.getPropertyValue(name))
  Object.assign(mirror.style, {
    position: 'fixed',
    visibility: 'hidden',
    top: 0,
    left: 0,
    // Sin la barra de desplazamiento, que en algunos sistemas quita sitio al texto.
    width: area
      ? field.clientWidth + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth) + 'px'
      : 'max-content',
    whiteSpace: area ? 'pre-wrap' : 'pre'
  })
  return mirror
}
// Posición del cursor en la ventana.
function caretPosition(field, index) {
  const area = field.tagName === 'TEXTAREA'
  const mirror = fieldMirror(field)
  const mark = document.createElement('span')
  mark.textContent = '{{'
  mirror.append(field.value.slice(0, index), mark)
  document.body.append(mirror)
  const {left, top} = mark.getBoundingClientRect()
  const height = mark.offsetHeight
  mirror.remove()
  const box = field.getBoundingClientRect()
  return {
    left: Math.min(Math.max(box.left + left - field.scrollLeft, box.left), box.right - 20),
    top: area ? Math.min(box.top + top - field.scrollTop + height, box.bottom) : box.bottom
  }
}

// `variables(field)` devuelve [{key, value, scope, secret}] o nada si el campo no usa variables.
export function variableSuggestions(variables) {
  const list = document.createElement('div')
  list.id = 'variableList'
  list.setAttribute('role', 'listbox')
  list.setAttribute('aria-label', t('Variables'))
  list.hidden = true
  let field, found, reference, selected

  function close() {
    if (list.hidden) return
    list.hidden = true
    for (const name of ['aria-controls', 'aria-expanded', 'aria-activedescendant', 'aria-autocomplete'])
      field?.removeAttribute(name)
    field = undefined
  }
  function select(index) {
    selected = index
    for (const [i, row] of [...list.children].entries()) row.setAttribute('aria-selected', i === index)
    list.children[index].scrollIntoView({block: 'nearest'})
    field.setAttribute('aria-activedescendant', 'variable-' + index)
  }
  function open(target) {
    reference = openReference(target.value, target.selectionStart)
    const items = reference && target.selectionStart === target.selectionEnd && variables(target)
    found = items ? suggest(items, reference.query).slice(0, limit) : []
    // Con el nombre completo ya escrito no hay nada que sugerir.
    const complete = found.length === 1 && found[0].key === reference.query && target.value[reference.end - 1] === '}'
    if (!found.length || complete) return close()
    if (field && field !== target) close()
    field = target
    list.innerHTML = html`${found.map(
      ({key, value, scope, secret}, i) =>
        html`<div role="option" id="variable-${i}" data-index="${i}"><strong>${key}</strong><span>${secret ? '••••••' : value}</span><small>${scope}</small></div>`
    )}`
    // Dentro de un diálogo modal solo se puede usar lo que está en él.
    const host = target.closest('dialog') ?? document.body
    if (list.parentElement !== host) host.append(list)
    list.hidden = false
    const {left, top} = caretPosition(target, reference.start)
    const height = list.offsetHeight
    const above = top + height + 8 > innerHeight
    list.style.left = Math.max(8, Math.min(left, innerWidth - list.offsetWidth - 8)) + 'px'
    list.style.top = (above ? Math.max(8, top - height - 30) : top + 4) + 'px'
    target.setAttribute('aria-autocomplete', 'list')
    target.setAttribute('aria-controls', list.id)
    target.setAttribute('aria-expanded', 'true')
    select(0)
  }
  function accept(index) {
    const {start, end} = reference
    const target = field
    const text = '{{' + found[index].key + '}}'
    close()
    target.setRangeText(text, start, end, 'end')
    target.dispatchEvent(new Event('input', {bubbles: true}))
    target.focus()
  }

  const editable = target =>
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && ['text', 'search', 'url', 'password'].includes(target.type))
  document.addEventListener('input', e => {
    if (!editable(e.target) || e.target.readOnly) return
    if (e.isTrusted) open(e.target)
  })
  document.addEventListener(
    'keydown',
    e => {
      if (list.hidden || e.target !== field || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
      const move = {ArrowDown: 1, ArrowUp: -1}[e.key]
      if (move) select((selected + move + found.length) % found.length)
      else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) accept(selected)
      else if (e.key === 'Escape') close()
      else {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) close()
        return
      }
      e.preventDefault()
      e.stopPropagation()
    },
    true
  )
  list.addEventListener('pointerdown', e => {
    e.preventDefault() // El campo conserva el foco.
    const row = e.target.closest('[data-index]')
    if (row) accept(Number(row.dataset.index))
  })
  document.addEventListener('focusout', close)
  document.addEventListener('scroll', e => e.target !== list && close(), true)
  addEventListener('resize', close)
}
