import {testingDialog} from './testing.js'
import {appendTests} from './generate-tests.js'
import {agentsDialog} from './agents.js'
import {authorize, vaultDialog, compareDialog, mockDialog, toolRequest} from './tools.js'
import {activeScripts, scriptInput, applyScript, assign} from './runner.js'
import {curlDialog} from './curl-import.js'
import {draftStore} from './flow-edit.js'
import {sensitive} from './flow-vars.js'
import {setupFlows} from './flows.js'
import {
  uid,
  pair,
  request,
  initial,
  methods,
  dynamicNames,
  params,
  updateQuery,
  prepare,
  curl,
  storable,
  asyncExamples,
  importCollection,
  exportCollection,
  importEnv,
  exportEnv,
  part,
  scriptGroups
} from './model.js'
import {encodeRequest} from './transport.js'
import {icon} from './icons.js'

const $ = selector => document.querySelector(selector)
const esc = value =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const button = (act, glyph, title, id = '') =>
  `<button type="button" class="square" data-act="${act}" data-id="${id}" aria-label="${esc(title)}" title="${esc(title)}">${icon(glyph)}</button>`
const option = (value, name, selected) =>
  `<option value="${esc(value)}" ${selected === value ? 'selected' : ''}>${esc(name)}</option>`
const picker = (items, selected) => items.map(i => option(i.id, i.name, selected)).join('')
const verb = method => `<span class="verb ${method}">${method}</span>`
const key = 'cuyman.v1'
const savedData = localStorage.getItem(key) ?? localStorage.getItem('cuymain.v1')
const db = savedData ? JSON.parse(savedData) : initial(location.origin)
const collection = id => db.collections.find(c => c.id === id)
const environment = () => db.envs.find(e => e.id === db.envId)
const modal = $('#modal')
const tabs = []
const requests = draftStore('http', notify)
function saveDraft(tab) {
  const r = storable(tab.r)
  for (const h of r.headers)
    if (sensitive.test(h.key) && !/^{{[^{}]+}}$/.test(h.value)) {
      h.value = ''
      h.enabled = false
    }
  tab.draftFailed = !requests.put(r.id, {r, group: tab.group, field: tab.field})
}
function pasteCurl(initial = '') {
  curlDialog({
    dialog,
    initial,
    accept(r) {
      if (!$('#flows').hidden) $('#showHttp').click()
      openTab(r)
      changed()
    }
  })
}
const nativeUpdates = window.webkit?.messageHandlers?.cuymanUpdates
async function loadUpdatePreference() {
  const toggle = $('#autoUpdates')
  if (!toggle) return
  try {
    toggle.checked = await nativeUpdates.postMessage('status')
    toggle.disabled = false
  } catch {
    $('#updateResult').textContent = 'No se pudo consultar la preferencia de macOS.'
  }
}
async function checkUpdates() {
  const result = $('#updateResult')
  if (!result) return
  const button = $('[data-act=updates]')
  button.disabled = true
  result.textContent = 'Consultando la última versión en GitHub…'
  try {
    if (nativeUpdates) {
      await nativeUpdates.postMessage('check')
      result.textContent = ''
      return
    }
    const res = await fetch('/updates', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-CuyMan': $('meta[name=cuyman]').content},
      body: '{}'
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error)
    result.textContent = data.available
      ? 'Disponible · CuyMan ' + data.latest + '  '
      : 'Tu versión está al día · ' + data.installed
    if (data.available && data.download) {
      const link = document.createElement('a')
      link.href = data.download
      link.textContent = 'Descargar DMG para Mac'
      result.append(link)
    }
  } catch (e) {
    result.textContent = 'No se pudo comprobar la versión. ' + e.message
  } finally {
    button.disabled = false
  }
}
window.addEventListener('cuyman-updates', () => {
  if (modal.open && !$('#updateResult')) return notify('Cierra esta ventana antes de buscar actualizaciones.')
  if (!modal.open) actions.settings()
  checkUpdates()
})
const history = []
const folded = new Set(db.collections.slice(1).map(c => c.id))
let active,
  side = 'Colecciones',
  timer,
  wrap = true
let field = 'Parámetros'
let responseView = 'Cuerpo'
let responseMode = 'Formato'

function notify(message) {
  if (modal.open && $('.dialogError')) {
    $('.dialogError').textContent = message
    $('.dialogError').hidden = false
    return
  }
  clearTimeout(timer)
  $('#toast').textContent = message
  $('#toast').hidden = false
  timer = setTimeout(() => {
    $('#toast').hidden = true
  }, 3800)
}
function persist() {
  try {
    localStorage.setItem(key, JSON.stringify(db))
    return true
  } catch {
    notify('Sin espacio local. Exporta los datos antes de cerrar.')
    return false
  }
}
function dialog(title, contents, label, submit) {
  modal.innerHTML = `<form id="dialogForm">
    <div class="heading"><h2>${esc(title)}</h2>${button('dismiss', 'close', 'Cerrar')}</div>
    <div class="content">${contents}</div>
    <div class="dialogError" role="alert" hidden></div>
    ${label ? `<div class="actions"><button type="button" class="outline" data-act="dismiss">Cancelar</button><button class="primary">${esc(label)}</button></div>` : ''}
    </form>`
  $('#dialogForm').onsubmit = event => {
    event.preventDefault()
    try {
      if (label && submit?.() !== false) modal.close()
    } catch (e) {
      notify(e.message)
    }
  }
  if (!modal.open) modal.showModal()
}
function ask(title, message, callback) {
  dialog(title, `<p>${esc(message)}</p>`, 'Confirmar', callback)
}
function download(name, data, type = 'application/json') {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([data], {type}))
  link.download = name.replace(/[\\/:*?"<>|]/g, '-')
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 2000)
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    notify('Copiado al portapapeles')
  } catch {
    notify('El navegador no permitió copiar.')
  }
}

function skin() {
  document.documentElement.dataset.theme = db.dark ? 'dark' : 'light'
  $('[data-act=theme]').innerHTML = icon(db.dark ? 'sun' : 'moon', 19)
}
function renderEnv() {
  $('#env').innerHTML =
    `<span class="dot"></span><select aria-label="Entorno activo" id="environment">${picker(db.envs, db.envId)}</select>${icon('down', 14)}<span class="divider"></span>${button('env', 'sliders', 'Gestionar entornos')}`
  $('#environment').onchange = e => {
    db.envId = e.target.value
    persist()
    paintUrl()
  }
}
function renderTree() {
  $('#sideTabs').innerHTML = ['Colecciones', 'Historial']
    .map(
      (name, i) =>
        `<button data-act="side" data-id="${name}" class="${side === name ? 'selected' : ''}">${icon(i ? 'history' : 'folder')}${name}</button>`
    )
    .join('')
  const filter = $('#filter').value.trim().toLowerCase()
  const matches = r => [r.name, r.url, r.method, ...(r.folders ?? [])].join(' ').toLowerCase().includes(filter)
  const row = (r, inHistory = false) => {
    const label = [...(r.folders ?? []), r.name].join(' / ')
    return `<div class="row ${!inHistory && active.r.id === r.id ? 'current' : ''}">
      <button data-act="${inHistory ? 'reopen' : 'open'}" data-id="${r.id}" title="${esc(label)}">${verb(r.method)}<span class="clip">${esc(label)}</span></button>
      ${inHistory ? '' : button('itemMenu', 'more', 'Opciones de solicitud', r.id)}</div>`
  }
  const list =
    side === 'Historial'
      ? history
          .filter(matches)
          .map(r => row(r, true))
          .join('')
      : db.collections
          .map(c => {
            const items = c.items.filter(r => matches(r) || c.name.toLowerCase().includes(filter))
            if (!items.length && filter) return ''
            const open = filter || !folded.has(c.id)
            return `<div class="group">
      <div class="folder"><button data-act="fold" data-id="${c.id}">${icon(open ? 'down' : 'right', 14)}${icon(open ? 'folderOpen' : 'folder', 18)}
      <span class="clip">${esc(c.name)}</span><small>${c.items.length}</small></button>${button('groupMenu', 'more', 'Opciones de colección', c.id)}</div>
      ${open ? items.map(r => row(r)).join('') || `<button class="muted" data-act="new" data-id="${c.id}">+ Añadir solicitud</button>` : ''}</div>`
          })
          .join('')
  $('#tree').innerHTML =
    list ||
    `<p class="muted">${filter ? 'Sin resultados' : side === 'Historial' ? 'Aquí verás las solicitudes enviadas en esta sesión.' : 'Crea o importa una colección.'}</p>`
  $('.asideFoot').innerHTML =
    side === 'Colecciones'
      ? `<button data-act="collection">${icon('plus')}Nueva colección</button>`
      : `<button data-act="clear">${icon('trash')}Limpiar historial</button>`
}

function openTab(r = request(), group = '') {
  let tab = tabs.find(t => t.r.id === r.id)
  if (!tab) {
    tab = {
      r: structuredClone(r),
      group,
      id: uid(),
      dirty: false,
      allowScripts: !(r.imported || collection(group)?.imported)
    }
    tab.r.parts ??= []
    tab.r.events ??= []
    tabs.push(tab)
  }
  active = tab
  field = tab.field || 'Parámetros'
  responseView = 'Cuerpo'
  render()
  if (!r.url) $('#url').focus()
  if (matchMedia('(max-width: 780px)').matches) $('#work').classList.remove('toggle')
}
function closeTab(id) {
  const i = tabs.findIndex(t => t.id === id)
  const tab = tabs[i]
  const close = () => {
    tab.controller?.abort()
    requests.remove(tab.r.id)
    tabs.splice(i, 1)
    if (tab === active) {
      const next = tabs[Math.min(i, tabs.length - 1)]
      openTab(next?.r, next?.group)
    } else renderTabs()
  }
  if (tab.dirty) ask('Cerrar solicitud', 'Se perderán los cambios sin guardar.', close)
  else close()
}
function renderTabs() {
  $('#openTabs').innerHTML = tabs
    .map(
      t => `<div class="tab ${t === active ? 'active' : ''}">
    <button data-act="tab" data-id="${t.id}">${verb(t.r.method)}<span class="clip">${esc(t.r.name)}</span>${t.dirty ? '<b>•</b>' : ''}</button>
    ${button('close', 'close', 'Cerrar pestaña', t.id)}</div>`
    )
    .join('')
  $('#openTabs .active')?.scrollIntoView({block: 'nearest', inline: 'nearest'})
}
function changed() {
  active.dirty = true
  saveDraft(active)
  renderTabs()
}
function render() {
  renderEnv()
  renderTree()
  renderTabs()
  const r = active.r
  $('#crumb').innerHTML =
    `<div class="breadcrumb">${icon('folder', 18)}<span class="clip">${esc(collection(active.group)?.name || 'Sin colección')}</span>
    ${icon('right', 14)}<strong class="clip">${esc(r.name)}</strong></div><div class="grow"></div>
    <button data-act="testing" title="Generar pruebas y medir carga" aria-label="Pruebas">${icon('sliders')}<span>Pruebas</span></button>
    <button data-act="compare" title="Comparar entornos" aria-label="Comparar entornos">${icon('layers')}<span>Comparar</span></button>
    <button data-act="pasteCurl" title="Importar cURL">${icon('download')}<span>Importar cURL</span></button>
    <button data-act="code" title="Generar cURL">${icon('code')}<span>cURL</span></button>
    <button class="outline" data-act="save" title="Guardar solicitud">${icon('save')}Guardar</button>`
  $('#method').value = r.method
  $('#method').className = r.method
  $('#url').value = r.url
  paintUrl()
  sendButton()
  renderFields()
  renderInputs()
  renderResponse()
}
function variables() {
  return {vars: [...(db.globals ?? []), ...(collection(active.group)?.vars ?? []), ...(environment()?.vars ?? [])]}
}
function paintUrl() {
  const input = $('#url')
  const found = new Set([
    ...dynamicNames,
    ...variables()
      .vars.filter(v => v.enabled)
      .map(v => v.key)
  ])
  $('#highlight').innerHTML = input.value
    .split(/({{[^{}]+}})/)
    .map((part, i) =>
      i % 2 ? `<mark class="${found.has(part.slice(2, -2).trim()) ? '' : 'missing'}">${esc(part)}</mark>` : esc(part)
    )
    .join('')
  $('#highlight').scrollLeft = input.scrollLeft
}
function sendButton() {
  $('#send').innerHTML = active.controller ? `${icon('close')}Cancelar` : `Enviar ${icon('send', 18)}`
}
function renderFields() {
  const r = active.r
  const fields = {
    Parámetros: params(r).length,
    Cabeceras: r.headers.length,
    Cuerpo: r.format !== 'Ninguno' && r.body ? 1 : 0,
    Autorización: r.auth.type !== 'none' ? 1 : 0
  }
  fields['Parámetros'] += r.pathVars?.length ?? 0
  if (r.format === 'urlencoded') fields.Cuerpo = r.encoded?.length ?? 0
  if (r.format === 'form-data') fields.Cuerpo = r.parts.length
  fields.Scripts = scriptGroups(r, collection(active.group))
    .flatMap(g => g.events)
    .filter(e => e.code.trim() && !e.disabled).length
  $('#fields').innerHTML = Object.entries(fields)
    .map(
      ([name, count]) =>
        `<button data-act="field" data-id="${name}" class="${field === name ? 'selected' : ''}">${name}${count ? `<small>${count}</small>` : ''}</button>`
    )
    .join('')
}

// Mantener el foco al añadir pares, incluso cuando el usuario escribe en la última fila.
function grid(container, rows, update, labels = ['Clave', 'Valor']) {
  container.innerHTML = `<div class="grid"><div class="gridRow gridHead"><span></span><span>${labels[0]}</span><span>${labels[1]}</span><span></span></div></div>`
  const root = container.firstElementChild
  function add(row) {
    const line = document.createElement('div')
    line.className = 'gridRow'
    line.innerHTML = `<span><input type="checkbox" aria-label="Activar fila" ${row.enabled ? 'checked' : ''}></span>
      <input aria-label="${labels[0]}" spellcheck="false" placeholder="${labels[0]}" value="${esc(row.key)}">
      <input aria-label="${labels[1]}" spellcheck="false" placeholder="${labels[1]}" value="${esc(row.value)}">
      ${button('removeRow', 'trash', 'Quitar fila')}`
    root.append(line)
    const [enabled, k, v] = line.querySelectorAll('input')
    line.oninput = e => {
      if (e.target !== enabled) delete row.raw
      Object.assign(row, pair(k.value, v.value, enabled.checked))
      if (line === root.lastElementChild && (row.key || row.value)) {
        rows.push(row)
        add(pair())
      }
      update(rows.filter(r => r.key || r.value))
    }
    line.querySelector('button').onclick = () => {
      const idx = rows.indexOf(row)
      if (idx >= 0) rows.splice(idx, 1)
      line.remove()
      update(rows.filter(r => r.key || r.value))
    }
  }
  rows.forEach(add)
  add(pair())
}

function renderInputs() {
  const el = $('#inputs')
  const r = active.r
  if (field === 'Parámetros' || field === 'Cabeceras') {
    const query = field === 'Parámetros'
    grid(el, query ? params(r) : structuredClone(r.headers), rows => {
      if (query) {
        updateQuery(r, rows)
        $('#url').value = r.url
        paintUrl()
      } else r.headers = rows
      changed()
      renderFields()
    })
    if (query && (r.pathVars?.length || /\/:\w/.test(r.url))) {
      el.insertAdjacentHTML(
        'beforeend',
        '<p class="notice">Variables de ruta · Usa :id en la URL y escribe id como clave.</p><div id="pathVars"></div>'
      )
      grid(
        $('#pathVars'),
        structuredClone(r.pathVars ?? []),
        rows => {
          r.pathVars = rows
          changed()
          renderFields()
        },
        ['Variable', 'Valor']
      )
    }
  } else if (field === 'Scripts') {
    scriptEditor(el)
  } else if (field === 'Cuerpo') {
    const allowed = !['GET', 'HEAD'].includes(r.method)
    el.innerHTML = allowed
      ? `<div class="bodyTools"><select id="format" aria-label="Tipo de cuerpo">${['Ninguno', 'JSON', 'Texto', 'form-data', 'urlencoded', 'graphql'].map(n => option(n, {urlencoded: 'x-www-form-urlencoded', graphql: 'GraphQL'}[n] ?? n, r.format)).join('')}</select>
      ${r.format === 'form-data' ? '<button id="addText">+ Texto</button><button id="addFile">+ Archivo</button><small>25 MiB</small>' : ''}
      ${r.format === 'JSON' ? '<button data-act="pretty">Formatear JSON</button>' : ''}</div>
      ${
        r.format === 'urlencoded'
          ? '<div id="encoded"></div>'
          : r.format === 'graphql'
            ? `<div class="graphEditor">
        <label>Consulta GraphQL<textarea id="payload" spellcheck="false" placeholder="query Buscar($id: ID!) { usuario(id: $id) { nombre } }">${esc(r.body)}</textarea></label>
        <label>Variables JSON<textarea id="graphVars" spellcheck="false" placeholder='{"id": 1}'>${esc(r.graphVars)}</textarea></label>
        <label>Nombre de operación (opcional)<input id="operationName" value="${esc(r.operationName)}"></label></div>`
            : r.format === 'form-data'
              ? '<div id="parts"></div>'
              : r.format === 'Ninguno'
                ? ''
                : `<textarea id="payload" spellcheck="false" aria-label="Cuerpo de solicitud">${esc(r.body)}</textarea>`
      }`
      : `<p class="muted">El método ${r.method} se envía sin cuerpo.</p>`
    if (allowed)
      $('#format').onchange = e => {
        r.format = e.target.value
        changed()
        renderFields()
        renderInputs()
      }
    if ($('#payload'))
      $('#payload').oninput = e => {
        r.body = e.target.value
        changed()
        renderFields()
      }
    if ($('#parts')) multipartEditor(r)
    if ($('#encoded'))
      grid($('#encoded'), structuredClone(r.encoded ?? []), rows => {
        r.encoded = rows
        changed()
        renderFields()
      })
    for (const id of ['graphVars', 'operationName']) {
      const input = $('#' + id)
      if (input)
        input.oninput = () => {
          r[id] = input.value
          changed()
        }
    }
  } else {
    el.innerHTML = `<div class="auth"><select id="auth" aria-label="Autorización">${[
      ['none', 'Sin autorización'],
      ['bearer', 'Bearer Token'],
      ['basic', 'Basic Auth']
    ]
      .map(([id, name]) => option(id, name, r.auth.type))
      .join('')}</select>
      ${r.auth.type === 'basic' ? `<input id="user" placeholder="Usuario" value="${esc(r.auth.user)}">` : ''}
      ${r.auth.type !== 'none' ? `<input type="password" id="secret" autocomplete="off" placeholder="${r.auth.type === 'basic' ? 'Contraseña' : 'Token'} o {{variable}}" value="${esc(r.auth.secret)}">` : ''}${window.webkit?.messageHandlers?.cuymanVault ? '<button class="outline" data-act="vault">Llavero</button>' : ''}</div>
      <p class="muted">${r.auth.secret?.startsWith('{{vault:') ? 'Llavero · ' + esc(r.auth.secret.slice(8, -2)) : 'Los tokens y contraseñas directos de este panel duran solo esta sesión. Puedes guardar una referencia como {{token}}.'}</p>`
    $('#auth').onchange = e => {
      r.auth = {type: e.target.value, secret: '', user: ''}
      changed()
      renderFields()
      renderInputs()
    }
    for (const id of ['user', 'secret'])
      if ($('#' + id))
        $('#' + id).oninput = e => {
          r.auth[id] = e.target.value
          changed()
        }
  }
}

function unpack(result) {
  const bytes = Uint8Array.from(atob(result.data), c => c.charCodeAt(0))
  const text = new TextDecoder().decode(bytes)
  let pretty
  if (bytes.length <= 512 * 1024) {
    try {
      pretty = JSON.stringify(JSON.parse(text), null, 2)
    } catch {}
  }
  const mime = result.headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1] || ''
  return {...result, data: undefined, bytes, text, pretty, json: !!pretty || /json/i.test(mime)}
}
function codeView(body, json) {
  if (body.length > 250000) return `<pre>${esc(body)}</pre>`
  const token = /"(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|true|false|null/gi
  return body
    .split('\n')
    .map((line, i) => {
      let html = '',
        p = 0
      if (json)
        for (const m of line.matchAll(token)) {
          const value = m[0]
          const end = m.index + value.length
          const cls =
            value[0] === '"' ? (line[end] === ':' ? 'key' : 'string') : /[a-z]/i.test(value[0]) ? 'bool' : 'number'
          html += esc(line.slice(p, m.index)) + `<span class="${cls}">${esc(value)}</span>`
          p = end
        }
      return `<div class="line"><span>${i + 1}</span><code>${html + esc(line.slice(p))}</code></div>`
    })
    .join('')
}
function renderResponse() {
  const {result: res, error, controller} = active
  const el = $('#response')
  const size = res?.size >= 1024 ? (res.size / 1024).toFixed(2) + ' KB' : res?.size + ' B'
  const stats = res
    ? `<span class="status ${res.status >= 400 ? 'failed' : res.status >= 300 ? 'redirect' : ''}"><span class="dot"></span>${res.status} ${esc(res.reason)}</span>
    <span class="metric">${icon('clock', 15)}${res.ms} ms</span><span class="metric">${icon('size', 15)}${size}</span>`
    : ''
  const expanded = $('main').classList.contains('expanded')
  el.innerHTML = `<div class="responseTitle"><strong>Respuesta</strong>${stats}<span class="grow"></span>
    ${res ? button('copy', 'copy', 'Copiar respuesta') + button('download', 'download', 'Descargar respuesta') : ''}
    ${button('expand', expanded ? 'shrink' : 'expand', expanded ? 'Restaurar panel' : 'Ampliar respuesta')}</div>`
  if (!res) {
    el.innerHTML += `<div class="empty ${error ? 'error' : ''}">${icon(controller ? 'clock' : 'terminal', 30)}
      ${esc(error || (controller ? 'Enviando solicitud…' : active.omitted ? 'Solicitud omitida por el script previo.' : 'Envía una solicitud para ver la respuesta.'))}</div>`
    return
  }
  const showBody = responseView === 'Cuerpo'
  const report = active.report
  const pretty = responseMode === 'Formato' && res.pretty !== undefined
  el.innerHTML += `<nav class="tabs" id="resultTabs">
    <button class="${showBody ? 'selected' : ''}" data-act="responseTab" data-id="Cuerpo">Cuerpo</button>
    <button class="${responseView === 'Cabeceras' ? 'selected' : ''}" data-act="responseTab" data-id="Cabeceras">Cabeceras <small>${res.headers.length}</small></button>
    ${report ? `<button class="${responseView === 'Pruebas' ? 'selected' : ''}" data-act="responseTab" data-id="Pruebas">Pruebas <small class="${report.some(t => t.ok === false) ? 'danger' : ''}">${report.filter(t => t.ok).length}/${report.filter(t => t.ok !== undefined).length}</small></button>` : ''}
    <span class="grow"></span>${
      showBody
        ? `<div class="viewTools">${res.pretty !== undefined ? `<select id="viewMode" aria-label="Formato de respuesta">${option('Formato', 'JSON', responseMode)}${option('Original', 'Original', responseMode)}</select>` : 'Original'}
    ${button('wrap', 'wrap', 'Ajustar líneas')}</div>`
        : ''
    }</nav>
    <div id="result" class="${wrap ? 'wrap' : ''}">${
      showBody
        ? res.size
          ? codeView(pretty ? res.pretty : res.text, pretty)
          : '<p class="muted">Respuesta sin cuerpo.</p>'
        : res.headers
            .map(([k, v]) => `<div class="headerPair"><strong>${esc(k)}</strong><span>${esc(v)}</span></div>`)
            .join('')
    }</div>`
  if ($('#viewMode'))
    $('#viewMode').onchange = e => {
      responseMode = e.target.value
      renderResponse()
    }
  if (report && responseView === 'Pruebas')
    $('#result').innerHTML =
      report
        .map(
          t =>
            `<div class="report"><strong class="${t.ok ? 'GET' : t.ok === false ? 'danger' : ''}">${t.ok ? '✓ Pasó' : t.ok === false ? '✕ Falló' : t.skipped ? 'Omitida' : 'Consola'}</strong><span>${esc(t.name)}${t.error ? ' · ' + esc(t.error) : ''}</span></div>`
        )
        .join('') || '<p>Sin pruebas ni mensajes.</p>'
}
function input() {
  return prepare(active.r, variables(), db.timeout)
}
function compareActive() {
  const tab = active
  const scripts = !tab.runWithout && activeScripts(tab.r, collection(tab.group)).length > 0
  if (scripts && !tab.allowScripts) throw Error('Revisa y activa los scripts o elige omitirlos antes de comparar.')
  compareDialog({
    dialog,
    envs: db.envs,
    selected: db.envId,
    method: tab.r.method,
    url: tab.r.url,
    editEnv,
    scripts,
    async run(env, controller) {
      const isolated = {
        r: tab.r,
        group: tab.group,
        allowScripts: tab.allowScripts,
        runWithout: tab.runWithout,
        isolated: true,
        controller
      }
      await perform(isolated, env, false)
      return isolated.result
    }
  })
}
async function perform(tab, env, demo) {
  const r = structuredClone(tab.r)
  const c = collection(tab.group)
  const scripts = tab.runWithout ? [] : activeScripts(r, c)
  if (scripts.length && !tab.allowScripts)
    throw new Error('Revisa y activa los scripts importados en la pestaña Scripts antes de enviar.')
  const scopes = structuredClone({
    globals: db.globals ?? [],
    collection: c?.vars ?? [],
    environment: env.vars,
    local: []
  })
  const before = scripts.filter(e => e.listen === 'prerequest')
  const after = scripts.filter(e => e.listen === 'test')
  if (scripts.length) tab.report = []
  if (demo && scripts.length) return
  if (before.length && (await execute(tab, r, scopes, before, c, env))) {
    if (tab.isolated) throw Error('Solicitud omitida por el script previo.')
    tab.omitted = true
    return
  }
  const payload = prepare(r, {vars: Object.values(scopes).flat()}, db.timeout)
  if (demo && payload.url !== location.origin + '/api/usuarios?pagina=1&limite=3') return
  await authorize(payload)
  const wire = await encodeRequest(payload)
  if (!demo && !tab.isolated) {
    history.unshift({...storable(tab.r), id: uid()})
    history.splice(60)
    renderTree()
  }
  const response = await fetch('/send', {
    method: 'POST',
    headers: {...wire.headers, 'X-CuyMan': $('meta[name=cuyman]').content},
    body: wire.body,
    signal: tab.controller.signal
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  tab.result = unpack(result)
  if (after.length) await execute(tab, r, scopes, after, c, env, payload)
}
async function send(demo = false) {
  const tab = active
  if (tab.controller) {
    tab.controller.abort()
    return
  }
  tab.omitted = false
  tab.result = tab.error = null
  tab.report = null
  responseView = 'Cuerpo'
  try {
    tab.controller = new AbortController()
    sendButton()
    renderResponse()
    await perform(tab, environment(), demo)
  } catch (e) {
    tab.error = e.name === 'AbortError' ? 'Solicitud cancelada.' : e.message
    if (tab.result) tab.report.push({ok: false, name: 'Script posterior', error: tab.error})
  } finally {
    tab.controller = null
    if (tab === active && tab.result && tab.report?.some(t => t.ok === false)) responseView = 'Pruebas'
    if (tab === active) {
      sendButton()
      renderResponse()
    }
  }
}

function save() {
  const r = active.r
  dialog(
    'Guardar solicitud',
    `<label>Nombre<input id="name" required value="${esc(r.name)}"></label>
    <label>Colección<select id="group">${picker(db.collections, active.group)}<option value="">+ Nueva colección</option></select></label>
    <input id="newGroup" placeholder="Nombre de colección">
    <p>Se guarda en este navegador, en texto plano. Evita incluir secretos en la URL, las cabeceras o el cuerpo.</p>`,
    'Guardar',
    () => {
      let c = collection($('#group').value)
      if (!$('#name').value.trim() || !r.url.trim()) throw new Error('Completa el nombre y la URL.')
      if (!c) {
        const name = $('#newGroup').value.trim()
        if (!name) throw new Error('Indica el nombre de la colección.')
        c = {id: uid(), name, items: []}
        db.collections.push(c)
      }
      const oldId = r.id
      if (active.group && active.group !== c.id) {
        r.id = uid()
        r.folders = []
        delete r.folderKeys
        delete r.postmanId
      }
      r.name = $('#name').value.trim()
      const i = c.items.findIndex(item => item.id === r.id)
      c.items[i < 0 ? c.items.length : i] = storable(r)
      active.group = c.id
      active.dirty = !persist()
      if (!active.dirty) requests.remove(oldId)
      folded.delete(c.id)
      side = 'Colecciones'
      $('#filter').value = ''
      render()
      if (!active.dirty) setTimeout(() => notify('Solicitud guardada'), 0)
      else return false
    }
  )
  $('#group').onchange = () => {
    $('#newGroup').hidden = !!$('#group').value
  }
  $('#group').onchange()
  $('#name').select()
}
function groupDialog(c) {
  dialog(
    c ? 'Editar colección' : 'Nueva colección',
    `<label>Nombre<input id="name" required value="${esc(c?.name)}"></label>
    <p>Variables de colección</p><div id="vars"></div>
    ${
      c
        ? `<div class="menu"><button type="button" data-act="new" data-id="${c.id}">${icon('plus')}Nueva solicitud</button>
      <button type="button" data-act="export" data-id="${c.id}">${icon('upload')}Exportar a Postman</button>
      <button type="button" class="danger" data-act="deleteGroup" data-id="${c.id}">${icon('trash')}Eliminar</button></div>`
        : ''
    }`,
    'Guardar',
    () => {
      const name = $('#name').value.trim()
      if (!name) throw new Error('Escribe un nombre.')
      if (c) Object.assign(c, {name, vars})
      else db.collections.push({id: uid(), name, items: [], vars})
      side = 'Colecciones'
      $('#filter').value = ''
      persist()
      render()
    }
  )
  let vars = structuredClone(c?.vars ?? [])
  grid($('#vars'), vars.slice(), value => {
    vars = value
  })
  $('#name').select()
}
function editEnv() {
  const envs = structuredClone(db.envs)
  let id = db.envId
  dialog(
    'Gestionar entornos',
    `<div class="envTools"><select id="chooseEnv" aria-label="Editar entorno"></select>${button('addEnv', 'plus', 'Nuevo entorno')}${button('delEnv', 'trash', 'Eliminar entorno')}</div>
    <label>Nombre<input id="envName" required></label><div id="vars"></div>
    <p>Usa {{variable}} en la solicitud. El entorno tiene prioridad sobre la colección. Los valores se guardan sin cifrar en este navegador.</p>`,
    'Guardar y activar',
    () => {
      if (envs.some(e => !e.name.trim())) throw new Error('Completa los nombres de los entornos.')
      db.envs = envs
      db.envId = id
      persist()
      renderEnv()
      paintUrl()
    }
  )
  function refresh() {
    const e = envs.find(item => item.id === id)
    $('#chooseEnv').innerHTML = picker(envs, id)
    $('#envName').value = e.name
    $('#envName').oninput = event => {
      e.name = event.target.value
      $('#chooseEnv').innerHTML = picker(envs, id)
    }
    grid(
      $('#vars'),
      e.vars.slice(),
      rows => {
        e.vars = rows
      },
      ['Variable', 'Valor']
    )
    $('[data-act=delEnv]').disabled = envs.length < 2
  }
  $('#chooseEnv').onchange = e => {
    id = e.target.value
    refresh()
  }
  $('[data-act=addEnv]').onclick = () => {
    id = uid()
    envs.push({id, name: 'Nuevo entorno', vars: []})
    refresh()
    $('#envName').select()
  }
  $('[data-act=delEnv]').onclick = () => {
    envs.splice(
      envs.findIndex(e => e.id === id),
      1
    )
    id = envs[0].id
    refresh()
  }
  refresh()
}

function exporter(id) {
  const options = [...db.collections, ...db.envs]
  let name, json
  dialog(
    'Exportar a Postman',
    `<label>Archivo JSON<select id="package">
    <optgroup label="Colecciones v2.1">${picker(db.collections, id || active.group)}</optgroup>
    <optgroup label="Entornos">${picker(db.envs, '')}</optgroup></select></label>
    <p>Se exportan los datos guardados. Revisa las variables, cabeceras y cuerpos antes de compartir el archivo. Los entornos se descargan por separado.</p>
    <textarea readonly id="preview" aria-label="Vista previa del JSON"></textarea>`,
    'Descargar JSON',
    () => download(name, json)
  )
  $('#package').onchange = () => {
    const source = options.find(item => item.id === $('#package').value)
    name = source.name + (source.items ? '.postman_collection' : '.postman_environment') + '.json'
    json = JSON.stringify(source.items ? exportCollection(source) : exportEnv(source), null, 2)
    $('#preview').value = json
  }
  $('#package').onchange()
}
$('#file').onchange = async e => {
  const file = e.target.files[0]
  if (!file) return
  e.target.value = ''
  try {
    if (file.size > 5 * 1024 * 1024) throw new Error('El archivo supera 5 MiB.')
    const text = (await file.text()).replace(/^\uFEFF/, '')
    const yaml = /\.ya?ml$/i.test(file.name)
    const doc = yaml ? null : JSON.parse(text)
    const spec = yaml || !!doc?.openapi || !!doc?.swagger
    if (doc?.format === 'cuyman.flow' || (modal.open && $('#wfPaste'))) return flows.reviewFlow(doc)
    const env = !spec && Array.isArray(doc?.values) ? importEnv(doc) : null
    const {
      collection: c,
      warnings,
      bases
    } = spec ? await toolRequest('openapi', {text}) : env ? {} : importCollection(doc)
    const message = env
      ? `Entorno «${env.name}» con ${env.vars.length} variables. Se añadirá sin activarlo.`
      : `Colección «${c.name}» con ${c.items.length} solicitudes. Los scripts quedan desactivados hasta que los revises. Vuelve a elegir los archivos adjuntos. Se omiten los ejemplos de respuesta.` +
        (warnings.length ? ' También se omiten estos datos — ' + warnings.join(', ') + '.' : '')
    const preview = spec
      ? `<p><strong>${esc(c.name)}</strong> · ${c.items.length} operaciones</p>
      ${bases.map(k => `<label>Servidor · ${esc(k)}<input data-spec-base="${esc(k)}" value="${esc(c.vars.find(v => v.key === k).value)}" placeholder="https://api.ejemplo.com"></label>`).join('')}
      <div class="specList">${c.items.map(r => `<div>${verb(r.method)} ${esc(r.name)}<small>${esc(r.url)}</small></div>`).join('')}</div>
      <p>${esc(warnings.join(' '))} Revisa los ejemplos generados antes de enviarlos.</p>`
      : `<p>${esc(message)}</p>`
    dialog(
      spec ? 'Importar OpenAPI / Swagger' : 'Importar desde Postman',
      `${preview}<p>Los datos se guardarán sin cifrar en este navegador. Revisa las direcciones y variables antes de enviar solicitudes.</p>`,
      'Importar',
      () => {
        if (spec)
          for (const el of modal.querySelectorAll('[data-spec-base]')) {
            const key = el.dataset.specBase
            const value = el.value.trim().replace(/\/+$/, '')
            if (value && !value.startsWith('/')) {
              const server = new URL(value)
              if (!['http:', 'https:'].includes(server.protocol) || server.username || server.password)
                throw Error('Usa un servidor HTTP o HTTPS sin credenciales.')
            }
            c.vars.find(v => v.key === key).value = value
          }
        if (env) db.envs.push(env)
        else {
          db.collections.push(c)
          side = 'Colecciones'
          $('#filter').value = ''
        }
        if (!persist()) {
          ;(env ? db.envs : db.collections).pop()
          return false
        }
        if (c?.items.length) openTab(c.items[0], c.id)
        else render()
        setTimeout(() => notify(env ? 'Entorno importado' : 'Colección importada'), 0)
      }
    )
  } catch (err) {
    notify('No se pudo importar. ' + err.message)
  }
}

function detach(ids) {
  for (const t of tabs)
    if (ids.includes(t.r.id)) {
      t.group = ''
      t.dirty = true
      t.r.folders = []
      delete t.r.folderKeys
      delete t.r.postmanId
      saveDraft(t)
    }
  persist()
  render()
}
function testRequest() {
  const tab = active
  if (tab.controller) throw Error('Espera la respuesta o cancela el envío antes de abrir las pruebas.')
  testingDialog({
    dialog,
    esc,
    download,
    request: tab.r,
    result: tab.result,
    prepareTarget: input,
    hasScripts: activeScripts(tab.r, collection(tab.group)).length > 0,
    apply(code, status, clone) {
      if (active !== tab) throw Error('Vuelve a abrir las pruebas de la solicitud activa.')
      if (clone) {
        const r = structuredClone(tab.r)
        r.id = uid()
        delete r.postmanId
        r.name += ' · HTTP ' + status
        r.events = r.events.filter(event => event.listen !== 'test')
        appendTests(r.events, code)
        openTab(r, tab.group)
        active.allowScripts = tab.allowScripts
        active.runWithout = tab.runWithout
      } else if (!appendTests(tab.r.events, code)) {
        throw Error('Esta prueba ya se encuentra en el script posterior.')
      }
      modal.close()
      active.phase = 'test'
      active.field = field = 'Scripts'
      changed()
      renderFields()
      renderInputs()
      notify('Pruebas añadidas. Revisa el script y guarda la solicitud.')
    }
  })
}

const actions = {
  testing: testRequest,
  agents: () =>
    agentsDialog({
      db,
      dialog,
      esc,
      notify,
      flows,
      active,
      accept(c) {
        db.collections.push(c)
        if (!persist()) {
          db.collections.pop()
          return
        }
        modal.close()
        $('#showHttp').click()
        side = 'Colecciones'
        $('#filter').value = ''
        openTab(c.items[0], c.id)
        notify('Colección creada. Revisa los parámetros antes de enviar.')
      }
    }),
  openapi: () => actions.postman(),
  mock: () =>
    mockDialog({
      dialog,
      notify,
      copy,
      unpack,
      openFlow: flows.mockFlow,
      use: r => {
        $('#showHttp').click()
        openTab(r)
      }
    }).catch(e => notify(e.message)),
  compare: compareActive,
  vault: () => {
    const tab = active
    let origin = ''
    try {
      const r = structuredClone(tab.r)
      r.auth.type = 'none'
      r.format = 'Ninguno'
      r.headers = []
      origin = new URL(prepare(r, variables(), db.timeout).url).origin
    } catch {}
    vaultDialog({
      dialog,
      origin,
      notify,
      auth: tab.r.auth.type,
      use: secret => {
        if (tab.r.auth.type === 'none') tab.r.auth.type = 'bearer'
        tab.r.auth.secret = secret
        changed()
        renderFields()
        renderInputs()
      }
    })
  },
  vscode: vscodeDialog,
  dismiss: () => modal.close(),
  theme: () => {
    db.dark = !db.dark
    skin()
    persist()
  },
  sidebar: () => $('#work').classList.toggle('toggle'),
  pasteCurl: () => pasteCurl(),
  updates: checkUpdates,
  import: () =>
    dialog(
      'Importar',
      `<div class="menu"><button type="button" class="outline" data-act="postman">Archivo Postman JSON</button><button type="button" class="outline" data-act="openapi">OpenAPI / Swagger</button><button type="button" class="outline" data-act="pasteCurl">Pegar cURL</button><button type="button" class="outline" data-act="importFlow">Flujo de CuyMan</button></div>`
    ),
  importFlow: () => flows.importFlow(),
  postman: () => {
    modal.close()
    $('#file').click()
  },
  export: id => (!id && !$('#flows').hidden ? flows.share() : exporter(id)),
  env: editEnv,
  side: id => {
    side = id
    renderTree()
  },
  clear: () => {
    history.length = 0
    renderTree()
  },
  fold: id => {
    folded.has(id) ? folded.delete(id) : folded.add(id)
    renderTree()
  },
  new: id => {
    modal.close()
    openTab(request(), id || '')
  },
  open: id => {
    const c = db.collections.find(c => c.items.some(r => r.id === id))
    openTab(
      c.items.find(r => r.id === id),
      c.id
    )
  },
  reopen: id => openTab(history.find(r => r.id === id)),
  close: closeTab,
  tab: id => openTab(tabs.find(t => t.id === id).r),
  save,
  groupMenu: id => groupDialog(collection(id)),
  collection: () => groupDialog(),
  deleteGroup: id =>
    ask(
      'Eliminar colección',
      'Se eliminarán las solicitudes guardadas de «' +
        collection(id).name +
        '». Las pestañas abiertas se conservarán como borradores.',
      () => {
        const c = collection(id)
        db.collections.splice(db.collections.indexOf(c), 1)
        detach(c.items.map(r => r.id))
      }
    ),
  itemMenu: id => {
    const c = db.collections.find(c => c.items.some(r => r.id === id))
    const r = c.items.find(r => r.id === id)
    dialog(
      r.name,
      `<div class="menu"><button type="button" data-act="duplicate">${icon('copy')}Duplicar</button>
      <button type="button" class="danger" data-act="deleteItem">${icon('trash')}Eliminar solicitud</button></div>`
    )
    $('[data-act=duplicate]').onclick = () => {
      modal.close()
      openTab({...r, id: uid(), name: r.name + ' (copia)'}, c.id)
      changed()
    }
    $('[data-act=deleteItem]').onclick = () =>
      ask('Eliminar solicitud', 'Se eliminará «' + r.name + '» de la colección.', () => {
        c.items.splice(c.items.indexOf(r), 1)
        detach([id])
      })
  },
  code: () => {
    const command = curl(input())
    dialog(
      'Código cURL',
      `<textarea id="preview" readonly>${esc(command)}</textarea><p>El comando incluye los valores resueltos y las credenciales de la solicitud.</p>`,
      'Copiar',
      () => {
        copy(command)
      }
    )
  },
  field: id => {
    active.field = field = id
    renderFields()
    renderInputs()
  },
  pretty: () => {
    active.r.body = JSON.stringify(JSON.parse(active.r.body), null, 2)
    changed()
    renderInputs()
  },
  expand: () => {
    $('main').classList.toggle('expanded')
    renderResponse()
  },
  wrap: () => {
    wrap = !wrap
    $('#result').classList.toggle('wrap', wrap)
  },
  copy: () => copy(active.result.text),
  download: () =>
    download('respuesta.' + (active.result.json ? 'json' : 'txt'), active.result.bytes, 'application/octet-stream'),
  responseTab: id => {
    responseView = id
    renderResponse()
  },
  keys: () =>
    dialog(
      'Atajos de teclado',
      `<p>Usa ⌘ en Mac o Ctrl en Windows y Linux.</p>${[
        ['Enviar o cancelar', 'Enter'],
        ['Guardar solicitud', 'S'],
        ['Buscar solicitudes', 'K'],
        ['Nueva solicitud', 'O']
      ]
        .map(([name, k]) => `<div class="shortcut">${name}<kbd>⌘ + ${k}</kbd></div>`)
        .join('')}`
    ),
  settings: () => {
    dialog(
      'Preferencias',
      `<label>Tiempo de espera en segundos<input id="timeout" type="number" min="1" max="120" required value="${db.timeout}"></label>
    ${
      nativeUpdates
        ? `<label class="updateChoice"><input type="checkbox" id="autoUpdates" disabled>Buscar actualizaciones al abrir CuyMan</label>
    <p>Cuando haya una versión nueva, podrás instalarla y reiniciar desde aquí.</p>`
        : ''
    }
    <button type="button" class="outline" data-act="updates">Buscar actualizaciones</button><p id="updateResult" role="status"></p>
    <p>CuyMan 0.27.0 · Código abierto bajo licencia MIT. Las colecciones y entornos se guardan en este navegador. El historial se borra al recargar.</p>`,
      'Guardar',
      () => {
        db.timeout = $('#timeout').valueAsNumber
        const toggle = $('#autoUpdates')
        if (toggle && !toggle.disabled)
          nativeUpdates
            .postMessage(toggle.checked ? 'enable' : 'disable')
            .catch(() => notify('No se guardó la preferencia de actualizaciones.'))
        persist()
      }
    )
    loadUpdatePreference()
  }
}
document.addEventListener('click', event => {
  const b = event.target.closest('button[data-act]')
  if (!b) return
  try {
    actions[b.dataset.act]?.(b.dataset.id)
  } catch (e) {
    notify(e.message)
  }
})
$('#filter').oninput = renderTree
$('#address').onsubmit = event => {
  event.preventDefault()
  send()
}
$('#url').onpaste = e => {
  const text = e.clipboardData.getData('text/plain')
  if (/^\s*(?:\/usr\/bin\/)?curl(?:\.exe)?\s/i.test(text)) {
    e.preventDefault()
    pasteCurl(text)
  }
}
$('#url').oninput = e => {
  active.r.url = e.target.value
  paintUrl()
  changed()
  renderFields()
  if (field === 'Parámetros') renderInputs()
}
$('#url').onscroll = () => {
  $('#highlight').scrollLeft = $('#url').scrollLeft
}
$('#method').onchange = e => {
  active.r.method = e.target.value
  e.target.className = e.target.value
  changed()
  renderInputs()
}
document.addEventListener('keydown', e => {
  if (modal.open) return
  if (!$('#flows').hidden) return
  if (e.key === 'Escape' && $('main').classList.contains('expanded')) actions.expand()
  if (!(e.metaKey || e.ctrlKey)) return
  const k = e.key.toLowerCase()
  if (!['enter', 's', 'o', 'k'].includes(k)) return
  e.preventDefault()
  if (k === 'enter') send()
  if (k === 's') save()
  if (k === 'o') actions.new()
  if (k === 'k') {
    $('#work').classList.toggle('toggle', matchMedia('(max-width: 780px)').matches)
    $('#filter').focus()
  }
})
$('#resize').onpointerdown = e => {
  const bar = e.currentTarget
  bar.setPointerCapture(e.pointerId)
  const top = $('#editor').getBoundingClientRect().top
  bar.onpointermove = e => $('main').style.setProperty('--editor', Math.round(e.clientY - top) + 'px')
  bar.onlostpointercapture = () => {
    bar.onpointermove = null
  }
}
document.querySelectorAll('[data-icon]').forEach(i => {
  i.outerHTML = icon(i.dataset.icon)
})
$('#method').innerHTML = methods.map(m => option(m, m)).join('')
skin()
const first = db.collections.find(c => c.items.length)
const recovered = requests
  .list()
  .reverse()
  .filter(d => d?.r?.id)
if (!recovered.length) openTab(first?.items[0], first?.id)
for (const d of recovered) {
  openTab(d.r, collection(d.group) ? d.group : '')
  active.dirty = true
  active.allowScripts = false
}
if (recovered.length) {
  render()
  notify('Borradores recuperados. Revisa las credenciales, archivos y scripts antes de enviar.')
}
const flows = setupFlows({db, dialog, notify, esc, icon, variables, environment, unpack, download})
window.cuymanRestartWarning = () => {
  const warnings = [flows.restartWarning()]
  if (tabs.some(t => t.controller)) warnings.push('Se interrumpirán las solicitudes en curso.')
  if (tabs.some(t => t.dirty && t.draftFailed)) warnings.push('Hay solicitudes sin guardar.')
  if (tabs.some(t => t.r.parts?.some(p => p.files?.length)))
    warnings.push('Tendrás que volver a seleccionar los archivos.')
  if (modal.open && !$('#updateResult'))
    warnings.push('Se cerrará el diálogo abierto y se perderán sus cambios pendientes.')
  return warnings.filter(Boolean).join(' ')
}
const editorMode = new URLSearchParams(location.search).has('editor')
if (editorMode) $('[data-act=vscode]').hidden = true
else if (nativeUpdates) {
  extensionRequest('/vscode-status')
    .then(result => {
      if (!['updated', 'failed'].includes(result.state)) return
      const show = () =>
        notify(
          result.state === 'updated'
            ? extensionMessage(result)
            : 'No se actualizó la extensión. Reintenta desde VS Code en la barra de CuyMan.'
        )
      if (modal.open) modal.addEventListener('close', show, {once: true})
      else show()
    })
    .catch(() => {}) // La consulta informativa no bloquea el inicio.
}
const selection = new URLSearchParams(location.hash.slice(1)).get('url')
if (editorMode && /^https?:\/\//i.test(selection)) openTab(request('Desde VS Code', 'GET', selection))
else if (!savedData && !recovered.length) send(true)

function multipartEditor(r) {
  function draw() {
    const root = $('#parts')
    root.replaceChildren()
    for (const p of r.parts) {
      const row = document.createElement('div')
      row.className = 'part'
      const filenames = p.files.map(f => f.name).join(', ')
      row.innerHTML = `<input type="checkbox" aria-label="Activar campo" ${p.enabled ? 'checked' : ''}>
        <input placeholder="Clave" aria-label="Clave del campo" value="${esc(p.key)}">
        <select aria-label="Tipo de campo">${option('text', 'Texto', p.type)}${option('file', 'Archivo', p.type)}</select>
        ${
          p.type === 'text'
            ? `<input placeholder="Valor" aria-label="Valor del campo" value="${esc(p.value)}">`
            : `<label class="pick"><input type="file" multiple aria-label="Adjuntar archivos"><span class="clip">${esc(filenames || (p.src ? 'Elegir · ' + p.src : 'Elegir archivos…'))}</span></label>`
        }
        ${button('removePart', 'trash', 'Quitar campo')}`
      const [enabled, key, value] = row.querySelectorAll('input')
      enabled.onchange = () => {
        p.enabled = enabled.checked
        changed()
      }
      key.oninput = () => {
        p.key = key.value
        changed()
      }
      row.querySelector('select').onchange = e => {
        Object.assign(p, part(p.key, e.target.value), {enabled: p.enabled})
        update()
      }
      if (p.type === 'text')
        value.oninput = () => {
          p.value = value.value
          changed()
        }
      else
        value.onchange = () => {
          p.files = [...value.files]
          p.src = p.files.length > 1 ? p.files.map(f => f.name) : (p.files[0]?.name ?? null)
          update()
        }
      row.querySelector('button').onclick = () => {
        r.parts.splice(r.parts.indexOf(p), 1)
        update()
      }
      root.append(row)
    }
    if (!r.parts.length)
      root.innerHTML = '<p class="muted">Añade campos de texto o selecciona uno o varios archivos.</p>'
  }
  function update() {
    changed()
    renderFields()
    draw()
  }
  function add(type) {
    r.parts.push(part('', type))
    update()
    $('#parts .part:last-child input:nth-child(2)').focus()
  }
  $('#addText').onclick = () => add('text')
  $('#addFile').onclick = () => add('file')
  draw()
}

function scriptEditor(el) {
  const tab = active
  const groups = scriptGroups(tab.r, collection(tab.group))
  const requestEvents = tab.r.events
  const phase = tab.phase ?? 'prerequest'
  const inherited = groups
    .slice(0, -1)
    .flatMap(g => g.events.filter(e => e.listen === phase && !e.disabled).map(e => '// ' + g.label + '\n' + e.code))
  const current = requestEvents.filter(e => e.listen === phase && !e.disabled)
  el.innerHTML = `<div class="scriptBar">
    <select id="phase" aria-label="Fase del script">${option('prerequest', 'Antes de enviar', phase)}${option('test', 'Después de responder', phase)}</select>
    <label><input type="checkbox" id="allow" ${tab.allowScripts ? 'checked' : ''}> Ejecutar scripts</label>
    <button id="example">Ejemplo</button>
    <button id="asyncExample" title="Insertar una consulta de ejemplo a la API de prueba con {{baseUrl}}">pm.sendRequest</button></div>
    ${!tab.allowScripts && !tab.runWithout ? '<p class="notice">Revisa ambas fases. Los scripts pueden leer y cambiar variables y enviar peticiones HTTP a otros destinos. <button id="skipScripts">Omitir scripts</button></p>' : ''}
    ${inherited.length ? `<details><summary>Ver scripts heredados (${inherited.length})</summary><pre>${esc(inherited.join('\n\n'))}</pre></details>` : ''}
    <textarea spellcheck="false" id="script" aria-label="JavaScript" placeholder="${phase === 'test' ? 'pm.test(…)' : 'pm.variables.set(…)'}">${esc(current.map(e => e.code).join('\n'))}</textarea>`
  $('#phase').onchange = e => {
    tab.phase = e.target.value
    renderInputs()
  }
  $('#allow').onchange = e => {
    tab.allowScripts = e.target.checked
    tab.runWithout = !tab.allowScripts
    renderInputs()
  }
  if ($('#skipScripts'))
    $('#skipScripts').onclick = () => {
      tab.runWithout = true
      renderInputs()
    }
  $('#script').oninput = e => {
    tab.r.events = requestEvents.filter(s => s.listen !== phase || s.disabled)
    if (e.target.value.trim()) tab.r.events.push({listen: phase, code: e.target.value})
    changed()
    renderFields()
  }
  function appendExample(example) {
    const code = $('#script')
    code.value += (code.value ? '\n' : '') + example
    code.dispatchEvent(new Event('input'))
    code.focus()
    code.scrollTop = code.scrollHeight
  }
  $('#asyncExample').onclick = () => appendExample(asyncExamples[phase])
  $('#example').onclick = () =>
    appendExample(
      phase === 'test'
        ? 'pm.test("Respuesta exitosa", () => {\n  pm.expect(pm.response.code).to.be.within(200, 299)\n})'
        : 'pm.variables.set("ahora", Date.now())\npm.request.headers.upsert({ key: "X-Fecha", value: "{{ahora}}" })'
    )
}

async function execute(tab, r, scopes, scripts, c, env, prepared) {
  const result = tab.result
  const res = await fetch('/scripts', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-CuyMan': $('meta[name=cuyman]').content},
    body: JSON.stringify(scriptInput({r, scopes, scripts, result, prepared, timeout: db.timeout})),
    signal: tab.controller.signal
  })
  const out = await res.json()
  let saveChanges = false
  applyScript(out, r, scopes, prepared, (scope, key, value) => {
    if (tab.isolated) return
    const target =
      scope === 'environment'
        ? db.envs.find(e => e.id === env.id)?.vars
        : scope === 'collection' && c
          ? (c.vars ??= [])
          : scope === 'globals'
            ? (db.globals ??= [])
            : null
    if (target) {
      assign(target, key, value)
      saveChanges = true
    }
  })
  for (const test of out.tests)
    tab.report.push({name: String(test.name), ok: test.ok, skipped: test.skipped, error: test.error})
  for (const name of out.logs) tab.report.push({name: String(name)})
  if (saveChanges) {
    persist()
    paintUrl()
  }
  return out.skipped
}

async function extensionRequest(path) {
  const response = await fetch(path, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', 'X-CuyMan': $('meta[name=cuyman]').content},
    body: '{}'
  })
  const result = await response.json()
  if (result.error) throw new Error(result.error)
  return result
}
function extensionMessage(result) {
  if (result.state === 'updated')
    return 'Extensión de VS Code actualizada a ' + result.version + '. Recarga la ventana del editor si estaba abierta.'
  if (result.state === 'newer') return 'Se conservó la versión más reciente de la extensión, ' + result.version + '.'
  if (result.state === 'current') return 'La extensión de VS Code ya está actualizada.'
  return 'CuyMan instalado en Visual Studio Code.'
}
function vscodeDialog() {
  dialog(
    'CuyMan para Visual Studio Code',
    `<p>Abre el cliente en una pestaña del editor desde la paleta de comandos con «CuyMan: Abrir cliente HTTP». También puedes abrir una URL seleccionada con el menú contextual.</p>
    <p>La instalación usa el paquete local de CuyMan en el perfil predeterminado de VS Code para Mac. Si ya tienes la extensión, la app de Mac la actualizará al abrir una versión nueva.</p>
    <a href="/CuyMan.vsix" download>Descargar paquete VSIX</a>`,
    'Instalar en VS Code',
    () => {
      const btn = $('#dialogForm .primary')
      btn.disabled = true
      btn.textContent = 'Comprobando…'
      extensionRequest('/install-vscode')
        .then(result => {
          if (btn.isConnected) modal.close()
          notify(extensionMessage(result))
        })
        .catch(error => {
          btn.disabled = false
          btn.textContent = 'Reintentar'
          notify(error.message)
        })
      return false
    }
  )
}
