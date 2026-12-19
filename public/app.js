import {testingDialog} from './testing.js'
import {appendTests} from './generate-tests.js'
import {authorize, compareDialog, toolRequest} from './tools.js'
import {activeScripts, scriptInput, applyScript, assign} from './runner.js'
import {curlDialog} from './curl-import.js'
import {draftStore} from './flow-edit.js'
import {sensitive} from './flow-vars.js'
import {setupFlows} from './flows.js'
import {uid, request, initial, methods, dynamicNames, prepare, storable, importCollection, importEnv} from './model.js'
import {encodeRequest} from './transport.js'
import {icon} from './icons.js'
import {requestEditor} from './app-editor.js'
import {responsePanel} from './app-response.js'
import {requestLibrary} from './app-library.js'
import {appUpdates} from './app-updates.js'
import {appActions} from './app-actions.js'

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
// Estado y acciones que comparten los módulos separados de este archivo.
const ctx = {
  get $() {
    return $
  },
  get active() {
    return active
  },
  get ask() {
    return ask
  },
  get button() {
    return button
  },
  get changed() {
    return changed
  },
  get checkUpdates() {
    return checkUpdates
  },
  get closeTab() {
    return closeTab
  },
  get collection() {
    return collection
  },
  get compareActive() {
    return compareActive
  },
  get copy() {
    return copy
  },
  get db() {
    return db
  },
  get detach() {
    return detach
  },
  get dialog() {
    return dialog
  },
  get download() {
    return download
  },
  get editEnv() {
    return editEnv
  },
  get esc() {
    return esc
  },
  get exporter() {
    return exporter
  },
  get field() {
    return field
  },
  set field(value) {
    field = value
  },
  get flows() {
    return flows
  },
  get folded() {
    return folded
  },
  get grid() {
    return grid
  },
  get groupDialog() {
    return groupDialog
  },
  get history() {
    return history
  },
  get input() {
    return input
  },
  get loadUpdatePreference() {
    return loadUpdatePreference
  },
  get modal() {
    return modal
  },
  get nativeUpdates() {
    return nativeUpdates
  },
  get notify() {
    return notify
  },
  get openTab() {
    return openTab
  },
  get option() {
    return option
  },
  get paintUrl() {
    return paintUrl
  },
  get pasteCurl() {
    return pasteCurl
  },
  get persist() {
    return persist
  },
  get picker() {
    return picker
  },
  get render() {
    return render
  },
  get renderEnv() {
    return renderEnv
  },
  get renderFields() {
    return renderFields
  },
  get renderInputs() {
    return renderInputs
  },
  get renderResponse() {
    return renderResponse
  },
  get renderTree() {
    return renderTree
  },
  get requests() {
    return requests
  },
  get responseMode() {
    return responseMode
  },
  set responseMode(value) {
    responseMode = value
  },
  get responseView() {
    return responseView
  },
  set responseView(value) {
    responseView = value
  },
  get save() {
    return save
  },
  get saveDraft() {
    return saveDraft
  },
  get side() {
    return side
  },
  set side(value) {
    side = value
  },
  get skin() {
    return skin
  },
  get tabs() {
    return tabs
  },
  get testRequest() {
    return testRequest
  },
  get unpack() {
    return unpack
  },
  get variables() {
    return variables
  },
  get vscodeDialog() {
    return vscodeDialog
  },
  get wrap() {
    return wrap
  },
  set wrap(value) {
    wrap = value
  }
}
const {renderFields, renderInputs, grid} = requestEditor(ctx)
const {renderResponse} = responsePanel(ctx)
const {editEnv, save, exporter, groupDialog, detach} = requestLibrary(ctx)
const {vscodeDialog, checkUpdates, loadUpdatePreference, extensionRequest, extensionMessage} = appUpdates(ctx)
const {actions} = appActions(ctx)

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
