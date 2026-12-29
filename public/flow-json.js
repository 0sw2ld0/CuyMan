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
import {html} from './html.js'
import {language, t} from './i18n.js'

const $ = selector => document.querySelector(selector)
const isGroup = value => value !== null && typeof value === 'object'
const pathFor = keys => (keys.every(k => k && k.trim() === k && !k.includes('.')) ? keys.join('.') : keys)

export function loopControls(host, loop, change) {
  host.innerHTML = html`<label>${t('Ejecución')}<select class="loopMode">
    <option value="sequential">${t('Secuencial')}</option><option value="parallel">${t('En paralelo')}</option>
    </select></label><label>${t('Simultáneas')}<input type="number" min="2" max="${maxConcurrency}" step="1" required class="loopConcurrency"></label>
    <div class="retryControls">
      <label>${t('Reintentos')}<input type="number" min="0" max="${maxRetries}" step="1" required class="loopRetries"></label>
      <label>${t('Espera (ms)')}<input type="number" min="0" max="${maxRetryDelay}" step="1" required class="loopDelay"></label>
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
      ? t('Sin reintentos automáticos.')
      : retries.validity.valid && delay.validity.valid
        ? t('Hasta {n} intentos por elemento. Comprueba que repetir la operación sea seguro.', {
            n: 1 + retries.valueAsNumber
          })
        : t('Usa entre 0 y {max} reintentos y una espera de 0 a {delay} ms.', {max: maxRetries, delay: maxRetryDelay})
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
// Valores de las variables vinculadas del paso, a partir de las respuestas de prueba de los anteriores.
export function previewInputs(flow, n, samples) {
  const {needs, missing} = dependencies(flow).get(n.id)
  if (missing.length) throw new Error(t('Completa primero {keys}', {keys: missing.map(i => i.key).join(', ')}))
  const parents = flow.nodes.filter(p => destinations(p).includes(n.id))
  const previous = parents.length === 1 ? samples.get(parents[0].id) : null
  for (const i of needs) {
    if ((i.automatic && !previous) || (i.binding?.from && !samples.has(i.binding.from))) {
      throw new Error(t('Prueba antes el origen de {key} o ejecuta el flujo completo.', {key: i.key}))
    }
  }
  const batch = n.forEach ? readList(n.forEach, samples) : null
  if (batch && !batch.items.length) throw new Error(t('La lista está vacía. No se envió la solicitud.'))
  return resolveInputs(needs, samples, previous, batch)
}
export function previewRequest(flow, n, samples) {
  const vars = previewInputs(flow, n, samples)
  const r = request(n.name, n.method, n.url)
  const headers = JSON.parse(n.headers || '{}')
  if (
    !headers ||
    typeof headers !== 'object' ||
    Array.isArray(headers) ||
    Object.values(headers).some(v => typeof v !== 'string')
  ) {
    throw new Error(t('Revisa las cabeceras JSON del servicio.'))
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
    if (!key || used.has(key)) throw new Error(t('Elige una variable distinta para cada campo.'))
    used.add(key)
    if (mode === 'existing') {
      if (!needs.some(i => i.key === key)) throw new Error(t('Elige una variable del destino.'))
    } else {
      if (target.type !== 'http' || target.request || !['query', 'header'].includes(mode) || !/^[\w.-]+$/.test(key))
        throw new Error(t('Usa letras, números, puntos, guiones o guiones bajos.'))
      if (['previousOutput', 'previousStatus'].includes(key) || needs.some(i => i.key === key))
        throw new Error(t('Ya existe la variable {key}. Elígela en la lista.', {key}))
      const token = '{{' + key + '}}'
      if (mode === 'query') {
        const [url, ...fragment] = next.url.split('#')
        const params = new URLSearchParams(url.slice(url.indexOf('?') + 1))
        if (url.includes('?') && params.has(key)) throw new Error(t('Ya existe el parámetro {key}.', {key}))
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
          throw new Error(t('Revisa las cabeceras del destino.'))
        if (Object.keys(headers).some(k => k.toLowerCase() === key.toLowerCase()))
          throw new Error(t('Ya existe la cabecera {key}.', {key}))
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
  const caption = n =>
    n.name + (source.success === n.id ? ' · ' + t('Éxito') : source.error === n.id ? ' · ' + t('Error') : '')
  const label = sample.test ? t('Prueba individual') : t('Historial')
  const info = html`<div class="jsonMeta"><b>${source.name}</b><span>${label}</span>
    <strong>${sample.status} · ${sample.ms} ms</strong><span>${new Date(sample.time).toLocaleString(language() === 'en' ? 'en-US' : 'es-PE')}</span></div>`
  const canBind = target && isGroup(sample.data) && (Array.isArray(sample.data) || Object.keys(sample.data).length > 0)
  dialog(
    t('Respuesta JSON'),
    html`${info}${html`<div id="jsonPicker">
      <section><div class="jsonTitle">${icon('braces')} ${t('Campos de la respuesta')}<span class="grow"></span>
        <button type="button" id="jsonFormat">${t('Ver JSON')}</button></div>
        <div id="jsonTree"></div><pre id="jsonText" hidden></pre></section>
      <section class="jsonDestination"><div class="jsonTitle">${icon('flow')} ${t('Vincular al servicio')}</div>
        ${
          canBind
            ? html`<select aria-label="${t('Servicio de destino')}" id="jsonTarget">${targets.map(t => html`<option value="${t.id}">${caption(t)}</option>`)}</select>
        <div id="jsonLoop" hidden></div><div id="jsonLinks"></div>`
            : html`<p>${target ? t('La respuesta no contiene campos para vincular.') : t('Conecta un servicio de destino en el canvas y vuelve a abrir esta respuesta.')}</p>`
        }
      </section>
    </div><p class="jsonNote">${t('Los campos se leen de nuevo en cada ejecución. Las claves sensibles habituales se muestran ocultas.')}</p>`}`,
    canBind ? t('Vincular campos') : t('Cerrar'),
    () => {
      if (!canBind) return
      if (!selections.size && loop === (target.forEach ?? null)) throw new Error(t('Selecciona al menos un campo.'))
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
        raw.textContent = t('No se pudo formatear la respuesta. Usa la vista de campos.')
      }
    }
    tree.hidden = !tree.hidden
    raw.hidden = !tree.hidden
    e.currentTarget.textContent = tree.hidden ? t('Ver campos') : t('Ver JSON')
  }
  function options() {
    return plan.get(target.id).needs.filter(i => !i.automatic)
  }
  function addLoopButton(row, path, array) {
    if (!canBind || source.type === 'join') return
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'jsonRepeat'
    button.setAttribute('aria-label', t('Por cada elemento de {list}', {list: listLabel(path)}))
    button.title = t('Ejecutar el destino por cada elemento de esta lista')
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
      button.textContent = (on ? '✓ ' : '↻ ') + t('Por cada elemento')
    }
    info.hidden = !loop
    info.replaceChildren()
    if (!loop) return
    const name = flow.nodes.find(n => n.id === loop.from)?.name ?? ''
    const limit = loop.limit ?? defaultLoopLimit
    info.innerHTML = html`<strong>↻ ${name} · ${listLabel(loop.path)}[*]</strong>
      <p>${
        count > limit
          ? t('Esta muestra supera el máximo de {n} elementos.', {n: limit})
          : count == null
            ? t('Una ejecución por elemento.')
            : t(count === 1 ? 'Esta muestra genera {n} ejecución.' : 'Esta muestra genera {n} ejecuciones.', {n: count})
      }
      ${t('Marca los campos de un elemento como ejemplo.')}</p>
      <div class="loopControls"></div>`
    loopControls(info.querySelector('.loopControls'), loop, changes => {
      loop = {...loop, ...changes}
      if (!selections.size) {
        save.disabled = false
        save.textContent = t('Aplicar repetición')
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
        ? t('Aplicar repetición')
        : selections.size === 1
          ? t('Vincular campo')
          : t('Vincular campos') + (selections.size ? ' (' + selections.size + ')' : '')
    box.innerHTML = ''
    if (!selections.size) {
      box.innerHTML = html`<p>${t('Selecciona campos en el árbol para asignarlos a {name}.', {name: target.name})}</p>
        ${vars.map(i => html`<code class="jsonChip">${i.key}</code>`)}
        ${!vars.length ? html`<p>${target.request ? t('Esta solicitud no usa variables. Añádelas en tu colección para vincular campos.') : target.type === 'http' ? t('Puedes crear parámetros de URL o cabeceras.') : t('Usa $CUYMAN_VAR_nombre en el comando Bash para definir entradas.')}</p>` : ''}`
      return
    }
    for (const [id, item] of selections) {
      const row = document.createElement('div')
      row.className = 'jsonMapping'
      const path = loopField({from: source.id, field: 'json', path: item.keys}, loop) || pathLabel(pathFor(item.keys))
      row.innerHTML = html`<div><code>${path}</code><button type="button" class="square" aria-label="${t('Quitar {path}', {path})}">${icon('close', 14)}</button></div>
        <select aria-label="${t('Asignar {path}', {path})}"><option value="">${t('Elige una variable')}</option>
          ${vars.map((v, i) => html`<option value="v${i}">${v.key} · ${v.fields.join(', ')}${v.binding ? ' (' + t('reemplazar') + ')' : ''}</option>`)}
          ${target.type === 'http' && !target.request ? html`<option value="query">+ ${t('Parámetro de URL')}</option><option value="header">+ ${t('Cabecera HTTP')}</option>` : ''}
        </select>
        <input aria-label="${t('Nombre para {path}', {path})}" placeholder="${t('Nombre en el destino')}">
        <p hidden>${t('Evita enviar datos sensibles en la URL.')}</p>`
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
      vars.find(i => i.key === item.keys.at(-1) && (i.optional ? !i.binding : !i.ready))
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
        row.innerHTML = html`${expand ? html`<button type="button" class="jsonToggle" aria-label="${t('Desplegar {key}', {key})}">${icon('right', 14)}</button>` : html`<i></i>`}
          <label><input type="checkbox" aria-label="${pathLabel(pathFor(parts))}" ${!canBind || child === null ? 'disabled' : ''}>
          <span class="jsonKey">${name}</span><span class="jsonValue ${typeof child}">${text.slice(0, 600)}${text.length > 600 ? '…' : ''}</span></label>`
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
          const toggle = row.querySelector('.jsonToggle')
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
        button.textContent = t('Mostrar más · {n} restantes', {n: keys.length - start})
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
    root.innerHTML = html`<b>${t('Lista raíz')} [${sample.data.length}]</b>`
    tree.append(root)
    addLoopButton(root, [], sample.data)
  }
  if (isGroup(sample.data) && Object.keys(sample.data).length) branch(tree, sample.data, [], 0)
  else if (!Array.isArray(sample.data)) tree.textContent = JSON.stringify(sample.data)
}
