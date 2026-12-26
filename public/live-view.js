// Lista de mensajes de una conexión en vivo. Añade los nuevos al final sin repintar los anteriores.
import {clockTime} from './live.js'
import {formatBytes} from './response-view.js'
import {html} from './html.js'
import {icon} from './icons.js'
import {t} from './i18n.js'

const maxPreview = 400
const maxDetail = 250000
const pretty = text => {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}
const hex = base64 => {
  const bytes = atob(base64.slice(0, 5464))
  const lines = []
  for (let i = 0; i < Math.min(bytes.length, 4096); i += 16) {
    const part = [...bytes.slice(i, i + 16)].map(c => c.charCodeAt(0))
    const codes = part.map(code => code.toString(16).padStart(2, '0')).join(' ')
    const text = part.map(code => (code > 31 && code < 127 ? String.fromCharCode(code) : '·')).join('')
    lines.push(i.toString(16).padStart(6, '0') + '  ' + codes.padEnd(48) + ' ' + text)
  }
  return lines.join('\n') + (bytes.length > 4096 ? '\n…' : '')
}
const matches = (row, words) =>
  !words ||
  row.kind === 'note' ||
  [row.name, row.tag, row.id, row.binary ? '' : row.data].join('\n').toLowerCase().includes(words)
const directions = {in: ['arrowDown', t('Recibido')], out: ['arrowUp', t('Enviado')], note: ['terminal', t('Aviso')]}

// `reuse(row)` añade a los mensajes enviados un botón para volver a editarlos.
export function liveList(root, log, {copy, empty, unit, reuse}) {
  root.innerHTML = html`<div class="liveTools"><input type="search" aria-label="${t('Filtrar mensajes')}" placeholder="${t('Filtrar')}" spellcheck="false" autocomplete="off" value="${log.filter}">
    <span role="status"></span><span class="grow"></span><button type="button" class="outline" data-live="latest" hidden>${t('Ir al final')}</button></div>
    <div class="liveRows" tabindex="0" role="group" aria-label="${t('Mensajes')}"></div>`
  const list = root.querySelector('.liveRows')
  const status = root.querySelector('[role=status]')
  const latest = root.querySelector('[data-live=latest]')
  const filter = root.querySelector('input')
  let last = 0
  let shown = 0
  let follow = log.follow ?? true

  function detail(row) {
    const text = row.binary ? hex(row.data) : pretty(row.data)
    return html`<div class="liveDetail"><pre>${text.slice(0, maxDetail)}${text.length > maxDetail ? '\n…' : ''}</pre>
      <div class="liveActions">${row.id ? html`<small>id ${row.id}</small>` : ''}<span class="grow"></span>
      ${reuse && row.kind === 'out' && !row.binary ? html`<button type="button" class="outline" data-live="reuse">${t('Editar y reenviar')}</button>` : ''}
      ${row.binary ? '' : html`<button type="button" class="outline" data-live="copy">${t('Copiar')}</button>`}</div></div>`
  }
  function draw(row) {
    const [glyph, label] = directions[row.kind]
    const line = document.createElement('div')
    line.className = 'liveItem ' + row.kind + (row.failed ? ' failed' : '')
    line.dataset.n = row.n
    const time = row.at ? html`<time>${clockTime(row.at)}</time>` : ''
    if (row.kind === 'note') {
      line.innerHTML = html`<div class="liveRow">${icon(row.failed ? 'close' : 'terminal', 14)}${time}<span>${row.data}</span></div>`
      return line
    }
    const open = log.open.has(row.n)
    const preview = row.binary ? t('Binario') : row.data.slice(0, maxPreview).replace(/\s+/g, ' ')
    line.innerHTML = html`<button type="button" class="liveRow" aria-expanded="${open}"><span class="way" title="${label}">${icon(glyph, 14)}</span><span class="hiddenText">${label}</span>${time}
      ${row.name ? html`<b>${row.name}</b>` : ''}<code class="clip">${preview}</code>${row.partial ? html`<em>${t('incompleto')}</em>` : ''}${row.tag ? html`<em>${row.tag}</em>` : ''}<small>${formatBytes(row.size)}</small></button>${open ? detail(row) : ''}`
    return line
  }
  function count() {
    const {total, dropped} = log
    status.textContent = log.filter
      ? t('{n} de {total}', {n: shown, total})
      : total === 0
        ? ''
        : unit(total) + (dropped ? ' · ' + t('se conservan los últimos {n}', {n: log.rows.length}) : '')
    const blank = list.querySelector('.empty')
    if (list.querySelector('.liveItem')) blank?.remove()
    else if (!blank)
      list.innerHTML = html`<div class="empty">${icon('clock', 30)}${log.total ? t('Sin resultados') : empty()}</div>`
    else blank.lastChild.textContent = log.total ? t('Sin resultados') : empty()
  }
  const toEnd = () => {
    list.scrollTop = list.scrollHeight
  }
  function update() {
    const oldest = log.rows[0]?.n ?? Infinity
    for (let line; (line = list.querySelector('.liveItem')) && Number(line.dataset.n) < oldest;) {
      if (!line.classList.contains('note')) shown--
      line.remove()
    }
    const words = log.filter.toLowerCase()
    const added = document.createDocumentFragment()
    for (const row of log.rows) {
      if (row.n <= last || !matches(row, words)) continue
      if (row.kind !== 'note') shown++
      added.append(draw(row))
    }
    last = log.rows.at(-1)?.n ?? last
    list.append(added)
    count()
    if (follow) toEnd()
    latest.hidden = follow
  }
  function redraw() {
    last = shown = 0
    list.replaceChildren()
    update()
  }
  filter.oninput = () => {
    log.filter = filter.value.trim()
    redraw()
  }
  // Si la persona sube a leer, los mensajes nuevos no mueven la lista.
  list.onscroll = () => {
    follow = list.scrollHeight - list.scrollTop - list.clientHeight < 24
    latest.hidden = follow
    Object.assign(log, {follow, top: list.scrollTop})
  }
  latest.onclick = () => {
    follow = true
    latest.hidden = true
    toEnd()
  }
  list.onclick = e => {
    const line = e.target.closest('.liveItem')
    const row = line && log.rows.find(row => row.n === Number(line.dataset.n))
    if (!row || row.kind === 'note') return
    const action = e.target.closest('[data-live]')?.dataset.live
    if (action === 'copy') return copy(row.data)
    if (action === 'reuse') return reuse(row)
    if (!e.target.closest('.liveRow')) return
    log.open.has(row.n) ? log.open.delete(row.n) : log.open.add(row.n)
    const fresh = draw(row)
    line.replaceWith(fresh)
    fresh.querySelector('button').focus()
    fresh.scrollIntoView({block: 'nearest'})
  }
  log.onchange = () => {
    if (!root.isConnected) log.onchange = undefined
    else if (log.rows.length && log.rows[0].n > last && last) redraw()
    else if (!log.rows.length) redraw()
    else update()
  }
  const {top} = log
  redraw()
  if (!follow) list.scrollTop = top
  return {
    focusFilter(select = true) {
      filter.focus()
      filter.setSelectionRange(select ? 0 : filter.value.length, filter.value.length)
    }
  }
}
