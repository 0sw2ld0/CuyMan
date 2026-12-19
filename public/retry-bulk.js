import {sensitive} from './flow-vars.js'
import {html} from './html.js'

const isObject = value => value !== null && typeof value === 'object'
const segments = value => Object.keys(value).map(k => (Array.isArray(value) ? Number(k) : k))
const label = path =>
  path
    .map((k, i) =>
      typeof k === 'number' ? '[' + k + ']' : /^[\w-]+$/.test(k) ? (i ? '.' : '') + k : '[' + JSON.stringify(k) + ']'
    )
    .join('') || 'Valor del elemento'

// Conservar segmentos literales distingue las claves con puntos de las rutas anidadas.
export function bulkFields(items) {
  const fields = new Map(),
    blocked = new Set()
  function visit(value, path) {
    let protectedValue = false
    if (isObject(value)) {
      for (const key of segments(value)) {
        if (sensitive.test(key) || visit(value[key], [...path, key])) protectedValue = true
      }
    }
    const id = JSON.stringify(path)
    if (protectedValue) blocked.add(id)
    else if (path.length || !isObject(value)) {
      if (!fields.has(id)) fields.set(id, {path, label: label(path), sample: value})
    }
    return protectedValue
  }
  for (const {item} of items) visit(item, [])
  return [...fields].filter(([id]) => !blocked.has(id)).map(([, field]) => field)
}

export function bulkValue(type, text) {
  if (type === 'null') return null
  if (text === '') throw new Error('Indica el nuevo valor.')
  if (type === 'string') return text
  let value
  try {
    value = JSON.parse(text)
  } catch {
    throw new Error(type === 'number' ? 'Introduce un número válido.' : 'Revisa el valor JSON.')
  }
  if (type === 'number' && (typeof value !== 'number' || !Number.isFinite(value)))
    throw new Error('Introduce un número válido.')
  if (type === 'boolean' && typeof value !== 'boolean') throw new Error('Elige true o false.')
  JSON.stringify(value, (key, v) => {
    if (sensitive.test(key)) throw new Error('No incluyas campos protegidos en el valor.')
    if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('El número está fuera de rango.')
    return v
  })
  return value
}

export function bulkPreview(items, path, value, create = false) {
  if (path.some(key => sensitive.test(key))) throw new Error('Este campo está protegido.')
  const next = JSON.stringify(value)
  return items.map(({position, item}) => {
    let before = item
    for (const [i, key] of path.entries()) {
      if (!isObject(before) || Array.isArray(before) !== (typeof key === 'number')) {
        return {position, problem: 'Estructura incompatible'}
      }
      if (!Object.hasOwn(before, key)) {
        if (typeof key === 'number') return {position, problem: 'Índice inexistente'}
        if (i !== path.length - 1) return {position, problem: 'Falta el objeto superior'}
        if (!create) return {position, missing: true, problem: 'Falta el campo'}
      }
      before = Object.hasOwn(before, key) ? before[key] : undefined
    }
    if (!path.length && isObject(item)) return {position, problem: 'Estructura incompatible'}
    const changed = JSON.stringify(before) !== next
    // Copiar solo la rama modificada. La vista previa nunca cambia el borrador.
    function replace(source, index) {
      if (index === path.length) return value
      const k = path[index]
      const child = replace(Object.hasOwn(source, k) ? source[k] : undefined, index + 1)
      if (!Array.isArray(source)) return {...source, [k]: child}
      const copy = source.slice()
      copy[k] = child
      return copy
    }
    return {position, before, changed, missing: before === undefined, after: changed ? replace(item, 0) : item}
  })
}

export function bulkEditor(host, items, back, apply) {
  const fields = bulkFields(items)
  if (!fields.length) throw new Error('La selección no contiene campos editables.')
  host.innerHTML = html`<div class="retryTitle"><strong>Editar en lote</strong><span>${items.length} elementos seleccionados</span></div>
    <div class="bulkInputs">
      <label>Campo JSON<select id="bulkField"></select></label>
      <label>Tipo<select id="bulkType"><option value="string">Texto</option><option value="number">Número</option>
        <option value="boolean">Booleano</option><option value="null">Nulo</option><option value="json">JSON</option></select></label>
      <label id="bulkControl">Nuevo valor<input id="bulkValue"></label>
    </div>
    <label id="bulkCreateLabel" hidden><input type="checkbox" id="bulkCreate">Crear el campo donde falte</label>
    <div class="retryTitle"><b>Vista previa</b><span id="bulkSummary" role="status"></span></div>
    <div class="bulkTable"><table><thead><tr><th>Elemento</th><th>Antes</th><th>Después</th></tr></thead><tbody></tbody></table></div>
    <div class="bulkActions"><button type="button" class="outline" id="bulkBack">Volver sin aplicar</button>
      <button type="button" class="primary" id="bulkApply" disabled>Aplicar cambios</button></div>`
  const $ = s => host.querySelector(s)
  const field = $('#bulkField'),
    type = $('#bulkType'),
    control = $('#bulkControl'),
    create = $('#bulkCreate')
  const summary = $('#bulkSummary'),
    confirm = $('#bulkApply'),
    tbody = $('tbody')
  let preview = []
  fields.forEach((f, i) => field.add(new Option(f.label, i)))
  const chosen = () => fields[Number(field.value)]
  const display = v => (v === undefined ? 'Ausente' : JSON.stringify(v))
  function refresh() {
    confirm.disabled = true
    preview = []
    let value, error
    try {
      value = bulkValue(type.value, $('#bulkValue').value)
      if (new TextEncoder().encode(display(value)).length * items.length > 24 * 1024 * 1024) {
        error = 'El valor repetido supera los 24 MiB del lote.'
      }
    } catch (e) {
      error = e.message
    }
    const next = error ? '—' : display(value)
    const result = bulkPreview(items, chosen().path, value, create.checked)
    const problems = result.filter(r => r.problem).length
    const changes = result.filter(r => r.changed).length
    $('#bulkCreateLabel').hidden = !result.some(r => r.missing)
    tbody.replaceChildren()
    for (const row of result) {
      const tr = tbody.insertRow()
      tr.insertCell().textContent = '#' + row.position
      tr.insertCell().textContent = row.problem && !row.missing ? '—' : display(row.before)
      const td = tr.insertCell()
      td.textContent = row.problem || (error || row.changed ? next : 'Sin cambios')
      td.className = row.problem ? 'invalid' : !error && row.changed ? 'bulkNew' : ''
    }
    summary.textContent =
      error ||
      (problems ? problems + ' con problemas · Revisa la selección' : changes + ' de ' + items.length + ' con cambios')
    summary.classList.toggle('invalid', !!problems || (!!error && $('#bulkValue').value !== ''))
    if (!error && !problems && changes) {
      preview = result.filter(r => r.changed)
      confirm.disabled = false
    }
  }
  function changeType() {
    control.innerHTML = html`Nuevo valor${
      type.value === 'boolean'
        ? html`<select id="bulkValue"><option value="">Elige un valor</option><option>true</option><option>false</option></select>`
        : type.value === 'json'
          ? html`<textarea rows="2" id="bulkValue" spellcheck="false" placeholder="Valor JSON"></textarea>`
          : html`<input id="bulkValue" autocomplete="off" placeholder="Escribe el nuevo valor">`
    }`
    const input = $('#bulkValue')
    if (type.value === 'null') {
      input.value = 'null'
      input.disabled = true
    }
    input.oninput = refresh
    refresh()
  }
  field.onchange = () => {
    const v = chosen().sample
    type.value = v === null || isObject(v) ? 'json' : typeof v
    create.checked = false
    changeType()
  }
  type.onchange = changeType
  create.onchange = refresh
  $('#bulkBack').onclick = back
  confirm.onclick = () => {
    if (preview.length) apply(preview)
  }
  field.onchange()
  field.focus()
}
