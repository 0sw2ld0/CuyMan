import {loopField, requirements} from './flow-vars.js'
import {bulkEditor} from './retry-bulk.js'
import {html, joinHtml} from './html.js'
import {t} from './i18n.js'

const $ = selector => document.querySelector(selector)
const pretty = value => JSON.stringify(value, null, 2)
const formatCode = status => (status == null ? '—' : status === -1 ? t('Error') : String(status))

export function retryEditor({groups, preferred, flow, api, apply, dialog, esc, time, option, notify, modeLabel}) {
  const drafts = new Map()
  let group,
    rows = [],
    selected = new Set(),
    active,
    version = 0,
    busy = false
  dialog(
    t('Reejecutar fallidos'),
    html`<label>${t('Servicio y ejecución')}<select id="wfBatch">
    ${joinHtml(groups.map(g => option(g.id, g.name + ' · ' + time(g.time) + ' · ' + t(g.count === 1 ? '{n} fallido' : '{n} fallidos', {n: g.count}), preferred)))}
    </select></label>
    <div id="wfBatchInfo"></div>
    <div id="retryEditor">
      <section class="retryList"><label><input type="checkbox" id="retryAll">${t('Seleccionar todos')}<span id="retryCount"></span></label>
        <button type="button" id="retryBulk" disabled>${t('Editar en lote')}</button>
        <div id="retryRows"></div></section>
      <section id="retryDetail"></section>
    </div>
    <section id="bulkPanel" hidden></section>
    <p id="retryHint">${t('Solo se enviarán las filas marcadas, con sus cambios. Las demás seguirán pendientes con sus datos anteriores. Revisa que la operación se pueda repetir.')}</p>`,
    t('Reejecutar selección'),
    () => {
      send()
      return false
    }
  )
  const modal = $('#modal'),
    form = $('#dialogForm'),
    submit = form.querySelector('.primary')
  const select = $('#wfBatch'),
    all = $('#retryAll'),
    list = $('#retryRows'),
    detail = $('#retryDetail')
  const bulk = $('#retryBulk'),
    panel = $('#bulkPanel'),
    hint = $('#retryHint'),
    editor = $('#retryEditor')
  const defaultHint = hint.textContent
  form.addEventListener('input', () => {
    form.querySelector('.dialogError').hidden = true
  })
  const current = v => v === version && modal.open && form.isConnected
  const draft = pos => drafts.get(group.id)?.get(pos)
  function counts() {
    all.disabled = !rows.length || busy
    all.checked = !!rows.length && selected.size === rows.length
    all.indeterminate = !!selected.size && selected.size < rows.length
    $('#retryCount').textContent = selected.size + '/' + rows.length
    bulk.disabled = selected.size < 2 || busy
    bulk.title = selected.size < 2 ? t('Marca al menos dos elementos') : t('Editar un campo de los elementos marcados')
    submit.disabled = !selected.size || busy || !panel.hidden
    submit.textContent = busy ? t('Enviando…') : t('Reejecutar selección') + ' (' + selected.size + ')'
  }
  function rowState(position) {
    const el = list.querySelector('[data-row="' + position + '"]')
    const d = draft(position)
    const marker = el.querySelector('small')
    marker.textContent = d?.invalid
      ? t('JSON inválido')
      : d
        ? t('Editado')
        : el.hasAttribute('data-incomplete')
          ? t('Faltan datos')
          : ''
    marker.hidden = !marker.textContent
    marker.classList.toggle('invalid', !!d?.invalid)
  }
  function renderRows() {
    list.innerHTML = joinHtml(
      rows.map(
        r => html`<div data-row="${r.position}" ${r.incomplete ? 'data-incomplete' : ''}>
      <input type="checkbox" aria-label="${t('Seleccionar elemento {n}', {n: r.position})}" ${selected.has(r.position) ? 'checked' : ''}>
      <button type="button"><span>${t('Elemento {n}', {n: r.position})}</span><b>${formatCode(r.status)}</b>
        <small hidden></small></button></div>`
      )
    )
    for (const r of rows) if (r.incomplete || draft(r.position)) rowState(r.position)
    counts()
  }
  all.onchange = () => {
    selected = new Set(all.checked ? rows.map(r => r.position) : [])
    list.querySelectorAll('input').forEach(input => {
      input.checked = all.checked
    })
    counts()
  }
  list.onchange = e => {
    const pos = Number(e.target.closest('[data-row]').dataset.row)
    if (e.target.checked) selected.add(pos)
    else selected.delete(pos)
    counts()
  }
  list.onclick = e => {
    const button = e.target.closest('button')
    if (button) show(Number(button.closest('[data-row]').dataset.row))
  }
  function bulkMode(open) {
    panel.hidden = !open
    editor.hidden = select.disabled = submit.closest('.actions').hidden = open
    form.querySelector('.dialogError').hidden = true
    hint.textContent = open
      ? t(
          'La vista previa incluye tus ediciones individuales. Aplicar cambios solo actualiza los borradores. Podrás revisarlos antes de reejecutar.'
        )
      : defaultHint
    counts()
  }
  bulk.onclick = async () => {
    if (busy || selected.size < 2) return
    const positions = rows.filter(r => selected.has(r.position)).map(r => r.position)
    const invalid = positions.find(pos => draft(pos)?.invalid)
    if (invalid) {
      await show(invalid)
      return notify(t('Corrige el JSON del elemento {n} antes de editar en lote.', {n: invalid}))
    }
    const v = ++version
    bulkMode(true)
    panel.textContent = t('Cargando elementos…')
    const back = position => {
      panel.replaceChildren()
      bulkMode(false)
      show(position)
    }
    try {
      const {items} = await api('failures', {id: flow.id, group: group.id, positions})
      if (!current(v)) return
      if (items.length !== positions.length || items.some(r => !Object.hasOwn(r, 'item'))) {
        throw new Error(t('Actualiza el agente de CuyMan para editar en lote.'))
      }
      const originals = new Map(items.map(r => [r.position, r.item]))
      for (const row of items) {
        const d = draft(row.position)
        if (d) row.item = JSON.parse(d.text)
      }
      bulkEditor(
        panel,
        items,
        () => back(active),
        changes => {
          const updates = changes.map(({position, after}) => [
            position,
            JSON.stringify(after) === JSON.stringify(originals.get(position))
              ? null
              : {text: pretty(after), invalid: false}
          ])
          for (const [position, d] of updates) {
            if (d) drafts.get(group.id).set(position, d)
            else drafts.get(group.id).delete(position)
            rowState(position)
          }
          back(changes[0].position)
        }
      )
    } catch (e) {
      if (current(v)) {
        back(active)
        notify(e.message)
      }
    }
  }
  async function show(position) {
    active = position
    const v = ++version
    list.querySelector('.active')?.classList.remove('active')
    const row = list.querySelector('[data-row="' + position + '"]')
    row.classList.add('active')
    row.scrollIntoView({block: 'nearest'})
    detail.textContent = t('Cargando elemento…')
    try {
      const {failure: f, item, editable} = await api('failures', {id: flow.id, group: group.id, position})
      if (!current(v)) return
      const n = flow.nodes.find(n => n.id === group.node)
      const bindings = n
        ? requirements(n)
            .map(i => loopField(n.bindings?.[i.key], n.forEach))
            .filter(Boolean)
        : []
      const initial = pretty(item)
      detail.innerHTML = html`<div class="retryTitle"><strong>${t('Elemento {n} de {total}', {n: position, total: group.total})}</strong>
        ${f ? html`<b>${formatCode(f.status)}</b><span>${f.ms} ms · ${t('Intento {n}', {n: f.attempt})}</span>` : ''}</div>
        <p class="retryReason">${f?.message || t('Este lote anterior no conserva el detalle del fallo.')}</p>
        <nav><button type="button" data-view="item">${t('JSON del elemento')}</button>
          <button type="button" data-view="request">${t('Solicitud')}</button><button type="button" data-view="response">${t('Respuesta')}</button></nav>
        <div class="retryInput">
          ${
            editable
              ? html`<textarea id="retryJson" aria-label="${t('JSON del elemento {n}', {n: position})}" spellcheck="false"></textarea>
            <div class="retryTools"><span id="retryValidation" role="status"></span>
            <button type="button" id="retryFormat">${t('Formatear')}</button><button type="button" id="retryReset">${t('Restaurar')}</button></div>
            <p>${bindings.length ? t('Campos vinculados · {fields}.', {fields: bindings.join(', ')}) : t('Este paso no usa campos individuales del elemento.')} ${initial.includes('"***"') ? t('Conserva los valores ocultos con ***.') : ''}</p>`
              : html`<p>${t('Este lote permite repetir las entradas originales, pero no contiene el JSON para editarlo.')}</p>`
          }
        </div><pre id="retryRead" hidden></pre>`
      const read = $('#retryRead')
      const views = detail.querySelectorAll('[data-view]')
      for (const b of views)
        b.onclick = () => {
          for (const other of views) other.setAttribute('aria-pressed', String(other === b))
          const key = b.dataset.view
          detail.querySelector('.retryInput').hidden = key !== 'item'
          read.hidden = key === 'item'
          read.textContent = key === 'item' ? '' : (pretty(f?.[key]) ?? t('No hay datos guardados.'))
        }
      views[0].click()
      if (!editable) return
      const input = $('#retryJson'),
        validation = $('#retryValidation')
      input.value = draft(position)?.text ?? initial
      input.oninput = () => {
        const text = input.value
        let invalid = false
        try {
          JSON.parse(text)
        } catch {
          invalid = true
        }
        const changes = drafts.get(group.id)
        if (initial === text) changes.delete(position)
        else changes.set(position, {text, invalid})
        validation.textContent = invalid ? t('JSON inválido') : initial === text ? t('Sin cambios') : t('JSON válido')
        validation.classList.toggle('invalid', invalid)
        rowState(position)
        $('#retryReset').disabled = initial === text
        $('#retryFormat').disabled = invalid
      }
      $('#retryReset').onclick = () => {
        input.value = initial
        input.dispatchEvent(new Event('input', {bubbles: true}))
      }
      $('#retryFormat').onclick = () => {
        input.value = pretty(JSON.parse(input.value))
        input.oninput()
      }
      input.oninput()
    } catch (e) {
      if (current(v)) detail.textContent = e.message
    }
  }
  select.onchange = async () => {
    const v = ++version
    group = groups.find(g => g.id === select.value)
    if (!drafts.has(group.id)) drafts.set(group.id, new Map())
    selected = new Set()
    rows = []
    renderRows()
    const n = flow.nodes.find(n => n.id === group.node)
    const loop = n?.forEach
    $('#wfBatchInfo').innerHTML =
      html`<b>${t('{n} de {total} elementos', {n: group.count, total: group.total})}</b>${group.volatile ? ' · ' + t('Solo en memoria') : ''}
      ${loop ? html`<span>${modeLabel(loop.concurrency)} · ${t('Reintentos automáticos')} · ${loop.retries ?? 0}${loop.retries ? ' · ' + t('Espera {ms} ms', {ms: loop.retryDelayMs ?? 1000}) : ''}</span>` : ''}
      <code>${n?.type === 'bash' ? n.command : n ? n.method + ' ' + n.url : t('Paso no disponible')}</code>`
    detail.textContent = t('Cargando fallidos…')
    try {
      const {items} = await api('failures', {id: flow.id, group: group.id})
      if (!current(v)) return
      rows = items
      if (rows.length === 1) selected.add(rows[0].position)
      renderRows()
      if (rows.length) show(rows[0].position)
    } catch (e) {
      if (current(v)) detail.textContent = e.message
    }
  }
  async function send() {
    if (busy || !selected.size || !panel.hidden) return
    const selection = []
    for (const {position} of rows) {
      if (!selected.has(position)) continue
      const d = draft(position)
      if (d?.invalid) {
        if (active !== position) await show(position)
        $('#retryJson')?.focus()
        return notify(t('Corrige el JSON del elemento {n} antes de enviar.', {n: position}))
      }
      selection.push(d ? {position, item: JSON.parse(d.text)} : {position})
    }
    busy = true
    counts()
    select.disabled = true
    $('#retryEditor').inert = true
    try {
      const data = await api('retry', {id: flow.id, group: group.id, selection})
      if (form.isConnected) modal.close()
      apply(data)
    } catch (e) {
      busy = false
      if (form.isConnected && modal.open) {
        select.disabled = false
        $('#retryEditor').inert = false
        counts()
        notify(e.message)
      }
    }
  }
  modal.addEventListener(
    'close',
    () => {
      if (!modal.open && form.isConnected) form.remove()
    },
    {once: true}
  )
  select.onchange()
}
