// Resalta las {{variables}} de los campos y muestra su valor y su origen al pasar el ratón.
import {fieldMirror} from './autocomplete.js'
import {html} from './html.js'
import {t} from './i18n.js'

// Un cuerpo enorme se puede editar igual, pero medirlo en cada movimiento bloquearía la interfaz.
const maxLength = 200_000
const maxValue = 2000

// Separa el texto de las referencias: [{text}, {text: '{{id}}', key: 'id', start: 9}…]
export function splitReferences(text) {
  let start = 0
  return text
    .split(/({{[^{}]+}})/)
    .map((part, i) => {
      const row = {text: part, start}
      start += part.length
      if (i % 2) row.key = part.slice(2, -2).trim()
      return row
    })
    .filter(row => row.text)
}
export const paintReferences = (text, find) =>
  html`${splitReferences(text).map(({text, key}) =>
    key === undefined ? html`${text}` : html`<mark class="${find(key) ? '' : 'missing'}">${text}</mark>`
  )}`

// Campo de una línea con una capa detrás que repite el texto en color. Se ve mientras no se edita.
export const variableField = input =>
  html`<div class="varField"><div class="varPaint" aria-hidden="true"><span></span></div>${input}</div>`

// `lookup(field)` devuelve una función clave → {value, scope, secret, dynamic}, o nada si el campo no usa variables.
export function paintFields(root, lookup) {
  for (const box of root.querySelectorAll('.varField')) {
    const input = box.querySelector('input')
    const text = input.type === 'password' ? '' : input.value
    const find = text.includes('{{') ? lookup(input) : undefined
    box.classList.toggle('painted', !!find)
    box.firstElementChild.firstElementChild.innerHTML = find ? paintReferences(text, find) : ''
    box.firstElementChild.scrollLeft = input.scrollLeft
  }
}

export function variableValues(lookup, containers) {
  const card = document.createElement('div')
  card.id = 'variableValue'
  card.setAttribute('role', 'tooltip')
  card.hidden = true
  let shown, timer, measured

  // Zonas que ocupa cada referencia, desde la esquina del campo y sin contar el desplazamiento.
  function areas(field) {
    const {value, offsetWidth, offsetHeight} = field
    const same = measured?.field === field && measured.value === value
    if (same && measured.offsetWidth === offsetWidth && measured.offsetHeight === offsetHeight) return measured.list
    const mirror = fieldMirror(field)
    const marks = []
    for (const {text, key, start} of splitReferences(value)) {
      if (key === undefined) mirror.append(text)
      else {
        const mark = document.createElement('span')
        mark.textContent = text
        mirror.append(mark)
        marks.push({mark, key, start, end: start + text.length})
      }
    }
    document.body.append(mirror)
    // Una referencia larga puede ocupar dos líneas.
    const list = marks.map(({mark, ...row}) => ({...row, rects: [...mark.getClientRects()]}))
    mirror.remove()
    measured = {field, value, offsetWidth, offsetHeight, list}
    return list
  }
  function place(field, rect) {
    const box = field.getBoundingClientRect()
    if (field.tagName !== 'TEXTAREA')
      return {left: box.left + rect.left - field.scrollLeft, top: box.top, bottom: box.bottom}
    const top = box.top + rect.top - field.scrollTop
    return {left: box.left + rect.left - field.scrollLeft, top, bottom: top + rect.height}
  }
  function referenceAt(field, x, y) {
    for (const row of areas(field))
      for (const rect of row.rects) {
        const {left, top, bottom} = place(field, rect)
        if (x >= left && x <= left + rect.width && y >= top && y <= bottom) return {...row, rect}
      }
  }

  function hide() {
    clearTimeout(timer)
    timer = undefined
    if (!shown) return
    if (shown.field.getAttribute('aria-describedby') === card.id) shown.field.removeAttribute('aria-describedby')
    shown = undefined
    card.hidden = true
    card.replaceChildren() // Un valor secreto no se queda en la página.
  }
  // Da tiempo a llevar el ratón hasta la tarjeta.
  function later(action, delay) {
    clearTimeout(timer)
    timer = setTimeout(action, delay)
  }
  function content(key, found, visible) {
    if (!found)
      return html`<strong>${key}</strong><p>${t('No está en el entorno activo, la colección ni las globales. Un script puede definirla antes de enviar.')}</p>`
    const text = String(found.value ?? '')
    const value = found.secret && !visible ? '••••••' : text.length > maxValue ? text.slice(0, maxValue) + '…' : text
    return html`<strong>${key}</strong><dl>
      ${
        found.vault
          ? ''
          : html`<dt>${found.dynamic ? t('Ejemplo') : t('Valor')}</dt><dd>${text ? html`<code>${value}</code>` : html`<em>${t('Vacío')}</em>`}
        ${found.secret && text ? html`<button type="button">${visible ? t('Ocultar') : t('Mostrar')}</button>` : ''}</dd>`
      }
      <dt>${t('Origen')}</dt><dd>${found.scope}</dd></dl>
      ${found.dynamic ? html`<p>${t('Cambia en cada envío.')}</p>` : ''}`
  }
  function show(field, reference) {
    clearTimeout(timer)
    timer = undefined
    const same = shown?.field === field && shown.start === reference.start && shown.key === reference.key
    if (same) return
    hide()
    const find = lookup(field)
    if (!find || document.querySelector('#variableList:not([hidden])')) return
    const found = find(reference.key)
    shown = {field, ...reference}
    const draw = visible => {
      card.innerHTML = content(reference.key, found, visible)
      card.classList.toggle('missing', !found)
      const toggle = card.querySelector('button')
      if (toggle)
        toggle.onclick = () => {
          draw(!visible)
          card.querySelector('button').focus()
        }
      const {left, top, bottom} = place(field, reference.rect)
      const above = bottom + card.offsetHeight + 8 > innerHeight && top - card.offsetHeight - 4 > 0
      card.style.left = Math.max(8, Math.min(left, innerWidth - card.offsetWidth - 8)) + 'px'
      card.style.top = (above ? top - card.offsetHeight - 4 : bottom + 4) + 'px'
    }
    // Dentro de un diálogo modal solo se ve lo que está en él.
    const host = field.closest('dialog') ?? document.body
    if (card.parentElement !== host) host.append(card)
    card.hidden = false
    field.setAttribute('aria-describedby', card.id)
    draw(false)
  }

  const usable = target =>
    (target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && target.type === 'text')) &&
    target.value.length < maxLength &&
    target.value.includes('{{') &&
    !!lookup(target)
  function point(e) {
    if (card.contains(e.target)) return clearTimeout(timer)
    const reference = !e.buttons && usable(e.target) && referenceAt(e.target, e.clientX, e.clientY)
    if (reference) {
      if (shown) show(e.target, reference)
      else later(() => e.target.isConnected && show(e.target, reference), 120)
    } else if (shown) later(hide, 220)
    else hide()
  }
  document.addEventListener('pointermove', point)
  document.addEventListener('click', point) // En una pantalla táctil no hay movimiento previo.
  document.documentElement.addEventListener('pointerleave', hide)
  // Con el teclado, al mover el cursor dentro de una referencia. En los campos de varias líneas taparía el texto.
  document.addEventListener('keyup', e => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || e.shiftKey) return
    if (!(e.target instanceof HTMLInputElement) || !usable(e.target)) return
    const caret = e.target.selectionStart
    const reference = areas(e.target).find(row => caret > row.start && caret < row.end)
    if (reference) show(e.target, {...reference, rect: reference.rects[0]})
    else hide()
  })
  document.addEventListener(
    'keydown',
    e => {
      if (e.key !== 'Escape' || !shown) return
      hide()
      e.preventDefault()
      e.stopPropagation()
    },
    true
  )
  document.addEventListener('input', e => {
    hide()
    const box = e.target.closest?.('.varField')
    if (box) paintFields(box.parentElement, lookup)
  })
  document.addEventListener('focusout', e => shown?.field === e.target && !card.matches(':hover') && hide())
  document.addEventListener(
    'scroll',
    e => {
      if (card.contains(e.target)) return
      hide()
      // Un texto largo se desplaza al editarlo y vuelve al principio al salir del campo.
      if (e.target.parentElement?.matches('.varField') && e.target.tagName === 'INPUT')
        e.target.previousElementSibling.scrollLeft = e.target.scrollLeft
    },
    true
  )
  addEventListener('resize', hide)

  // Cada editor vuelve a crear sus campos, así que se pintan al aparecer.
  const observer = new MutationObserver(records => {
    const added = records.some(r => [...r.addedNodes].some(node => node.querySelector?.('.varField')))
    if (added) for (const container of containers) paintFields(container, lookup)
    if (shown && !shown.field.isConnected) hide()
  })
  for (const container of containers) observer.observe(container, {childList: true, subtree: true})
}
