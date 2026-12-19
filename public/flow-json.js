import {pair, prepare, request} from './model.js'
import {
  destinations,
  dependencies,
  requirements,
  resolveInputs,
  pathLabel,
  readList,
  loopField,
  listLabel,
  defaultLoopLimit,
  maxConcurrency,
  maxRetries,
  maxRetryDelay,
  sensitive
} from './flow-vars.js'

const $ = selector => document.querySelector(selector)
const isGroup = value => value !== null && typeof value === 'object'
const pathFor = keys => (keys.every(k => k && k.trim() === k && !k.includes('.')) ? keys.join('.') : keys)

export function loopControls(host, loop, change) {
  host.innerHTML = `<label>Ejecución<select class="loopMode">
    <option value="sequential">Secuencial</option><option value="parallel">En paralelo</option>
    </select></label><label>Simultáneas<input type="number" min="2" max="${maxConcurrency}" step="1" required class="loopConcurrency"></label>
    <div class="retryControls">
      <label>Reintentos<input type="number" min="0" max="${maxRetries}" step="1" required class="loopRetries"></label>
      <label>Espera (ms)<input type="number" min="0" max="${maxRetryDelay}" step="1" required class="loopDelay"></label>
      <p></p>
    </div>`
  const mode = host.querySelector('select'),
    input = host.querySelector('input')
  const retries = host.querySelector('.loopRetries'),
    delay = host.querySelector('.loopDelay')
  retries.value = loop.retries ?? 0
  delay.value = loop.retryDelayMs ?? 1000
  const updateRetry = () => {
    delay.disabled = retries.valueAsNumber === 0
    if (
      delay.disabled &&
      (!Number.isInteger(delay.valueAsNumber) || delay.valueAsNumber < 0 || delay.valueAsNumber > maxRetryDelay)
    )
      delay.value = 1000
    host.querySelector('.retryControls p').textContent = delay.disabled
      ? 'Sin reintentos automáticos.'
      : retries.validity.valid && delay.validity.valid
        ? 'Hasta ' +
          (1 + retries.valueAsNumber) +
          ' intentos por elemento. Comprueba que repetir la operación sea seguro.'
        : 'Usa entre 0 y ' + maxRetries + ' reintentos y una espera de 0 a ' + maxRetryDelay + ' ms.'
  }
  updateRetry()
  retries.oninput = delay.oninput = () => {
    updateRetry()
    change({
      retries: retries.validity.valid ? retries.valueAsNumber : -1,
      retryDelayMs: delay.validity.valid ? delay.valueAsNumber : -1
    })
  }
  const initial = loop.concurrency ?? 1
  mode.value = initial === 1 ? 'sequential' : 'parallel'
  input.value = initial === 1 ? 4 : initial || ''
  function sync() {
    const sequential = mode.value === 'sequential'
    input.disabled = sequential
    input.parentElement.hidden = sequential
    host.classList.toggle('parallel', !sequential)
  }
  sync()
  mode.onchange = () => {
    sync()
    change({concurrency: input.disabled ? 1 : input.validity.valid ? input.valueAsNumber : 0})
  }
  input.oninput = () => change({concurrency: input.validity.valid ? input.valueAsNumber : 0})
}

// Probar una petición no ejecuta los demás pasos ni activa el cron.
export function previewRequest(flow, n, samples) {
  const {needs, missing} = dependencies(flow).get(n.id)
  if (missing.length) throw new Error('Completa primero ' + missing.map(i => i.key).join(', '))
  const parents = flow.nodes.filter(p => destinations(p).includes(n.id))
  const previous = parents.length === 1 ? samples.get(parents[0].id) : null
  for (const i of needs) {
    if ((i.automatic && !previous) || (i.binding?.from && !samples.has(i.binding.from))) {
      throw new Error('Prueba antes el origen de ' + i.key + ' o ejecuta el flujo completo.')
    }
  }
  const batch = n.forEach ? readList(n.forEach, samples) : null
  if (batch && !batch.items.length) throw new Error('La lista está vacía. No se envió la solicitud.')
  const vars = resolveInputs(needs, samples, previous, batch)
  const r = request(n.name, n.method, n.url)
  const headers = JSON.parse(n.headers || '{}')
  if (
    !headers ||
    typeof headers !== 'object' ||
    Array.isArray(headers) ||
    Object.values(headers).some(v => typeof v !== 'string')
  ) {
    throw new Error('Revisa las cabeceras JSON del servicio.')
  }
  r.headers = Object.entries(headers).map(([k, v]) => pair(k, v))
  if (n.body && !['GET', 'HEAD'].includes(n.method)) {
    r.body = n.body
    try {
      JSON.parse(r.body)
      r.format = 'JSON'
    } catch {
      r.format = 'Texto'
    }
  }
  return prepare(r, {vars: Object.entries(vars).map(([k, v]) => pair(k, v))}, Math.min(flow.timeout, 120))
}

// Se guarda la referencia al campo. La muestra nunca forma parte del flujo.
export function bindFields(source, target, items) {
  const next = structuredClone(target)
  const needs = requirements(target).filter(i => !i.automatic)
  const used = new Set()
  for (const {keys, mode, key} of items) {
    if (!key || used.has(key)) throw new Error('Elige una variable distinta para cada campo.')
    used.add(key)
    if (mode === 'existing') {
      if (!needs.some(i => i.key === key)) throw new Error('Elige una variable del destino.')
    } else {
      if (target.type !== 'http' || !['query', 'header'].includes(mode) || !/^[\w.-]+$/.test(key))
        throw new Error('Usa letras, números, puntos, guiones o guiones bajos.')
      if (['previousOutput', 'previousStatus'].includes(key) || needs.some(i => i.key === key))
        throw new Error('Ya existe la variable ' + key + '. Elígela en la lista.')
      const token = '{{' + key + '}}'
      if (mode === 'query') {
        const [url, ...fragment] = next.url.split('#')
        const params = new URLSearchParams(url.slice(url.indexOf('?') + 1))
        if (url.includes('?') && params.has(key)) throw new Error('Ya existe el parámetro ' + key + '.')
        next.url =
          url +
          (!url.includes('?') ? '?' : /[?&]$/.test(url) ? '' : '&') +
          key +
          '=' +
          token +
          (fragment.length ? '#' + fragment.join('#') : '')
      } else {
        const headers = JSON.parse(next.headers || '{}')
        if (Array.isArray(headers) || !headers || typeof headers !== 'object')
          throw new Error('Revisa las cabeceras del destino.')
        if (Object.keys(headers).some(k => k.toLowerCase() === key.toLowerCase()))
          throw new Error('Ya existe la cabecera ' + key + '.')
        next.headers = JSON.stringify({...headers, [key]: token}, null, 2)
      }
    }
    const binding = {from: source.id, field: 'json', path: pathFor(keys)}
    if (mode === 'query' || (mode === 'existing' && next.bindings?.[key]?.encodeQuery)) binding.encodeQuery = true
    next.bindings = {...next.bindings, [key]: binding}
  }
  return next
}

export function openResponse({flow, source, sample, targetId, preferred, dialog, esc, icon, apply}) {
  const plan = dependencies(flow)
  const targets = flow.nodes
    .filter(t => ['http', 'bash'].includes(t.type) && plan.get(t.id).sources.includes(source))
    .sort((a, b) => rank(a) - rank(b))
  function rank(t) {
    return t.id === targetId ? -1 : t.id === source.success ? 0 : t.id === source.error ? 1 : 2
  }
  let target = targets[0]
  let loop = target?.forEach ?? null
  const loopButtons = []
  const selections = new Map()
  const caption = t => t.name + (source.success === t.id ? ' · Éxito' : source.error === t.id ? ' · Error' : '')
  const label = sample.test ? 'Prueba individual' : 'Historial'
  const info = `<div class="jsonMeta"><b>${esc(source.name)}</b><span>${label}</span>
    <strong>${esc(sample.status)} · ${esc(sample.ms)} ms</strong><span>${esc(new Date(sample.time).toLocaleString('es-PE'))}</span></div>`
  const canBind = target && isGroup(sample.data) && (Array.isArray(sample.data) || Object.keys(sample.data).length > 0)
  dialog(
    'Respuesta JSON',
    info +
      `<div id="jsonPicker">
      <section><div class="jsonTitle">${icon('braces')} Campos de la respuesta<span class="grow"></span>
        <button type="button" id="jsonFormat">Ver JSON</button></div>
        <div id="jsonTree"></div><pre id="jsonText" hidden></pre></section>
      <section class="jsonDestination"><div class="jsonTitle">${icon('flow')} Vincular al servicio</div>
        ${
          canBind
            ? `<select aria-label="Servicio de destino" id="jsonTarget">${targets.map(t => `<option value="${esc(t.id)}">${esc(caption(t))}</option>`).join('')}</select>
        <div id="jsonLoop" hidden></div><div id="jsonLinks"></div>`
            : `<p>${target ? 'La respuesta no contiene campos para vincular.' : 'Conecta un servicio de destino en el canvas y vuelve a abrir esta respuesta.'}</p>`
        }
      </section>
    </div><p class="jsonNote">Los campos se leen de nuevo en cada ejecución. Las claves sensibles habituales se muestran ocultas.</p>`,
    canBind ? 'Vincular campos' : 'Cerrar',
    () => {
      if (!canBind) return
      if (!selections.size && loop === (target.forEach ?? null)) throw new Error('Selecciona al menos un campo.')
      const next = bindFields(source, target, [...selections.values()])
      next.forEach = loop
      apply(next)
    }
  )
  const save = $('#dialogForm .primary')
  const tree = $('#jsonTree'),
    raw = $('#jsonText')
  $('#jsonFormat').onclick = e => {
    if (!raw.textContent) {
      try {
        raw.textContent = JSON.stringify(sample.data, (k, v) => (sensitive.test(k) ? '••••••' : v), 2)
      } catch {
        raw.textContent = 'No se pudo formatear la respuesta. Usa la vista de campos.'
      }
    }
    tree.hidden = !tree.hidden
    raw.hidden = !tree.hidden
    e.currentTarget.textContent = tree.hidden ? 'Ver campos' : 'Ver JSON'
  }
  function options() {
    return plan.get(target.id).needs.filter(i => !i.automatic)
  }
  function addLoopButton(row, path, array) {
    if (!canBind || source.type === 'join') return
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'jsonRepeat'
    button.setAttribute('aria-label', 'Por cada elemento de ' + listLabel(path))
    button.title = 'Ejecutar el destino por cada elemento de esta lista'
    const active = () => loop?.from === source.id && JSON.stringify(path) === JSON.stringify(loop.path)
    button.onclick = () => {
      loop = active()
        ? null
        : {limit: defaultLoopLimit, concurrency: 1, ...(loop ?? target.forEach), from: source.id, path}
      if (loop && row.querySelector('[aria-expanded=false]')) row.querySelector('[aria-expanded=false]').click()
      links()
    }
    row.append(button)
    loopButtons.push({button, active, count: array.length})
    updateLoop()
  }
  function updateLoop() {
    const info = $('#jsonLoop')
    let count
    for (const {button, active, count: total} of loopButtons) {
      const on = active()
      if (on) count = total
      button.setAttribute('aria-pressed', String(on))
      button.textContent = on ? '✓ Por cada elemento' : '↻ Por cada elemento'
    }
    info.hidden = !loop
    info.replaceChildren()
    if (!loop) return
    const name = flow.nodes.find(n => n.id === loop.from)?.name ?? ''
    const limit = loop.limit ?? defaultLoopLimit
    info.innerHTML = `<strong>↻ ${esc(name)} · ${esc(listLabel(loop.path))}[*]</strong>
      <p>${count > limit ? 'Esta muestra supera el máximo de ' + limit + ' elementos.' : count == null ? 'Una ejecución por elemento.' : 'Esta muestra genera ' + count + (count === 1 ? ' ejecución.' : ' ejecuciones.')}
      Marca los campos de un elemento como ejemplo.</p>
      <div class="loopControls"></div>`
    loopControls(info.querySelector('.loopControls'), loop, changes => {
      loop = {...loop, ...changes}
      if (!selections.size) {
        save.disabled = false
        save.textContent = 'Aplicar repetición'
      }
    })
  }
  function links() {
    if (!canBind) return
    const box = $('#jsonLinks')
    const vars = options()
    updateLoop()
    save.disabled = !selections.size && loop === (target.forEach ?? null)
    save.textContent =
      !selections.size && !save.disabled
        ? 'Aplicar repetición'
        : selections.size === 1
          ? 'Vincular campo'
          : 'Vincular campos' + (selections.size ? ' (' + selections.size + ')' : '')
    box.innerHTML = ''
    if (!selections.size) {
      box.innerHTML = `<p>Selecciona campos en el árbol para asignarlos a ${esc(target.name)}.</p>
        ${vars.map(i => `<code class="jsonChip">${esc(i.key)}</code>`).join('')}
        ${!vars.length ? `<p>${target.type === 'http' ? 'Puedes crear parámetros de URL o cabeceras.' : 'Usa $CUYMAN_VAR_nombre en el comando Bash para definir entradas.'}</p>` : ''}`
      return
    }
    for (const [id, item] of selections) {
      const row = document.createElement('div')
      row.className = 'jsonMapping'
      const path = loopField({from: source.id, field: 'json', path: item.keys}, loop) || pathLabel(pathFor(item.keys))
      row.innerHTML = `<div><code>${esc(path)}</code><button type="button" class="square" aria-label="Quitar ${esc(path)}">${icon('close', 14)}</button></div>
        <select aria-label="Asignar ${esc(path)}"><option value="">Elige una variable</option>
          ${vars.map((v, i) => `<option value="v${i}">${esc(v.key)} · ${esc(v.fields.join(', '))}${v.ready ? ' (reemplazar)' : ''}</option>`).join('')}
          ${target.type === 'http' ? '<option value="query">+ Parámetro de URL</option><option value="header">+ Cabecera HTTP</option>' : ''}
        </select>
        <input aria-label="Nombre para ${esc(path)}" placeholder="Nombre en el destino">
        <p hidden>Evita enviar datos sensibles en la URL.</p>`
      const select = row.querySelector('select'),
        input = row.querySelector('input')
      select.value = item.mode === 'existing' ? 'v' + vars.findIndex(v => v.key === item.key) : item.mode
      const sync = () => {
        input.hidden = !['header', 'query'].includes(item.mode)
        input.value = item.key
        row.querySelector('p').hidden = item.mode !== 'query'
      }
      sync()
      select.onchange = () => {
        const v = select.value.startsWith('v') ? vars[Number(select.value.slice(1))] : null
        item.mode = v ? 'existing' : select.value
        item.key = v?.key ?? (item.mode ? item.keys.at(-1).replace(/[^\w.-]/g, '_') : '')
        sync()
      }
      input.oninput = () => {
        item.key = input.value.trim()
      }
      row.querySelector('button').onclick = () => {
        item.check.checked = false
        selections.delete(id)
        links()
      }
      box.append(row)
    }
  }
  if (canBind) {
    $('#jsonTarget').onchange = e => {
      target = targets.find(t => t.id === e.target.value)
      loop = target.forEach ?? null
      for (const item of selections.values()) choose(item)
      links()
    }
    links()
  }
  function choose(item) {
    const vars = options().filter(
      v => ![...selections.values()].some(i => i !== item && i.mode === 'existing' && i.key === v.key)
    )
    const match =
      vars.find(i => i.key === preferred && target.id === targetId) ??
      vars.find(i => i.key === item.keys.at(-1) && !i.ready)
    item.mode = match ? 'existing' : ''
    item.key = match?.key ?? ''
  }

  // Expandir bajo demanda mantiene manejables las respuestas con muchos elementos.
  function branch(container, value, path, depth) {
    const keys = Object.keys(value)
    let start = 0
    function more() {
      const stop = Math.min(start + 80, keys.length)
      for (; start < stop; start++) {
        const key = keys[start],
          child = value[key],
          parts = [...path, key]
        const group = isGroup(child),
          array = Array.isArray(child),
          hidden = sensitive.test(key)
        const name = Array.isArray(value) ? '[' + key + ']' : JSON.stringify(key)
        const text = hidden ? '••••••' : group ? (array ? '[' + child.length + ']' : '{…}') : JSON.stringify(child)
        const row = document.createElement('div')
        const expand = group && !hidden
        row.className = 'jsonRow'
        row.innerHTML = `${expand ? `<button type="button" aria-label="Desplegar ${esc(key)}">${icon('right', 14)}</button>` : '<i></i>'}
          <label><input type="checkbox" aria-label="${esc(pathLabel(pathFor(parts)))}" ${!canBind || child === null ? 'disabled' : ''}>
          <span class="jsonKey">${esc(name)}</span><span class="jsonValue ${typeof child}">${esc(text.slice(0, 600))}${text.length > 600 ? '…' : ''}</span></label>`
        container.append(row)
        const check = row.querySelector('input')
        if (array && !hidden) addLoopButton(row, parts, child)
        check.onchange = () => {
          const id = JSON.stringify(parts)
          if (check.checked) {
            const item = {keys: parts, check}
            choose(item)
            selections.set(id, item)
          } else selections.delete(id)
          links()
          if (check.checked) $('#jsonLinks').lastElementChild?.scrollIntoView({block: 'nearest'})
        }
        if (expand) {
          const children = document.createElement('div')
          children.className = 'jsonChildren'
          children.hidden = true
          container.append(children)
          const toggle = row.querySelector('button[aria-label^="Desplegar"]')
          toggle.setAttribute('aria-expanded', 'false')
          toggle.onclick = () => {
            children.hidden = !children.hidden
            toggle.setAttribute('aria-expanded', String(!children.hidden))
            if (!children.hidden && !children.childElementCount) branch(children, child, parts, depth + 1)
          }
          if ((depth === 0 && start < 3) || (depth === 1 && start === 0)) toggle.click()
        }
      }
      if (start < keys.length) {
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = 'Mostrar más · ' + (keys.length - start) + ' restantes'
        button.onclick = () => {
          button.remove()
          more()
        }
        container.append(button)
      }
    }
    more()
  }
  if (Array.isArray(sample.data)) {
    const root = document.createElement('div')
    root.className = 'jsonRow'
    root.innerHTML = `<b>Lista raíz [${sample.data.length}]</b>`
    tree.append(root)
    addLoopButton(root, [], sample.data)
  }
  if (isGroup(sample.data) && Object.keys(sample.data).length) branch(tree, sample.data, [], 0)
  else if (!Array.isArray(sample.data)) tree.textContent = JSON.stringify(sample.data)
}
