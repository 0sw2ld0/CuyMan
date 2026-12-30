import {language, t, translateStatic} from './i18n.js'
import {testingDialog} from './testing.js'
import {appendTests} from './generate-tests.js'
import {authorize, compareDialog, toolRequest} from './tools.js'
import {mockEnvironment} from './mock-capture.js'
import {diagnose} from './flow-doctor.js'
import {markdownReport, reportDialog, sentRequest} from './markdown-report.js'
import {workspaceFormat} from './workspace.js'
import {importWorkspace} from './workspace-dialog.js'
import {activeScripts, needsReview, scriptInput, applyScript, assign} from './runner.js'
import {newAuth, vaultName, withAuth} from './auth.js'
import {collectionTree} from './app-tree.js'
import {runnerDialog} from './collection-runner.js'
import {curlDialog} from './curl-import.js'
import {draftStore} from './flow-edit.js'
import {sensitive} from './flow-vars.js'
import {setupFlows} from './flows.js'
import {
  uid,
  request,
  initial,
  methods,
  expander,
  isLive,
  liveMethods,
  prepare,
  sendDefaults,
  sendOptions,
  storable,
  storableCollection,
  importCollection,
  importEnv
} from './model.js'
import {variableSuggestions} from './autocomplete.js'
import {paintFields, paintReferences, variableValues} from './variable-values.js'
import {dynamicNames, dynamicValue} from './dynamic.js'
import {graphqlExplorer} from './graphql-explorer.js'
import {eventReader, liveLog, readLines} from './live.js'
import {checkSize, closeSocket, command, describe, openSocket, sendMessage as deliverMessage} from './socket.js'
import {
  activeSubs,
  fieldsOf,
  methodForUrl,
  methodName,
  prepareMessage,
  prepareSession,
  urlForMethod
} from './session.js'
import {encodeRequest} from './transport.js'
import {orderedItems} from './tree.js'
import {icon} from './icons.js'
import {requestEditor} from './app-editor.js'
import {responsePanel} from './app-response.js'
import {requestLibrary} from './app-library.js'
import {responseKind} from './response-view.js'
import {appUpdates} from './app-updates.js'
import {appActions} from './app-actions.js'
import {html, joinHtml} from './html.js'

const $ = selector => document.querySelector(selector)
translateStatic(document.body)
document.title = t('CuyMan · Cliente HTTP')
const esc = value =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const button = (act, glyph, title, id = '') =>
  html`<button type="button" class="square" data-act="${act}" data-id="${id}" aria-label="${title}" title="${title}">${icon(glyph)}</button>`
const option = (value, name, selected) =>
  html`<option value="${value}" ${selected === value ? 'selected' : ''}>${name}</option>`
const picker = (items, selected) => joinHtml(items.map(i => option(i.id, i.name, selected)))
const verb = method => html`<span class="verb ${method}">${method === 'GRPC' ? 'gRPC' : method}</span>`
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
  get examplesDialog() {
    return examplesDialog
  },
  get exploreSchema() {
    return exploreSchema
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
  get folderMenu() {
    return folderMenu
  },
  get folded() {
    return folded
  },
  get grid() {
    return grid
  },
  get groupAuth() {
    return groupAuth
  },
  get groupDialog() {
    return groupDialog
  },
  get history() {
    return history
  },
  get inheritedText() {
    return inheritedText
  },
  get input() {
    return input
  },
  get itemMenu() {
    return itemMenu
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
  get newFolder() {
    return newFolder
  },
  get newRequest() {
    return newRequest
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
  get runCollection() {
    return runCollection
  },
  get embedded() {
    return editorMode
  },
  get openSearch() {
    return openSearch
  },
  get closeSearch() {
    return closeSearch
  },
  get showMatch() {
    return showMatch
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
  get executed() {
    return executed
  },
  get useMockEnvironment() {
    return useMockEnvironment
  },
  get exportReport() {
    return exportReport
  },
  get saveExample() {
    return saveExample
  },
  get savedItem() {
    return savedItem
  },
  get scopeVars() {
    return scopeVars
  },
  get sendMessage() {
    return sendMessage
  },
  get endMessages() {
    return endMessages
  },
  get applySubs() {
    return applySubs
  },
  get liveButtons() {
    return liveButtons
  },
  get loadServices() {
    return loadServices
  },
  get showExample() {
    return showExample
  },
  get showMessageEditor() {
    return showMessageEditor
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
const {renderResponse, updateLive, openSearch, closeSearch, showMatch} = responsePanel(ctx)
const {editEnv, save, saveExample, examplesDialog, savedItem, exporter, groupDialog, detach} = requestLibrary(ctx)
const {renderTree, itemMenu, folderMenu, newFolder, groupAuth, inheritedText} = collectionTree(ctx)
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
  if (modal.open && !$('#updateResult')) return notify(t('Cierra esta ventana antes de buscar actualizaciones.'))
  if (!modal.open) actions.settings()
  checkUpdates()
})
const editorMode = new URLSearchParams(location.search).has('editor')
const history = []
const folded = new Set(db.collections.slice(1).map(c => c.id))
let active,
  side = 'Colecciones',
  timer,
  wrap = true
let field = 'Parámetros'
let responseView = 'Cuerpo'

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
    localStorage.setItem(key, JSON.stringify({...db, collections: db.collections.map(storableCollection)}))
    return true
  } catch {
    notify(t('Sin espacio local. Exporta los datos antes de cerrar.'))
    return false
  }
}
function dialog(title, contents, label, submit) {
  modal.innerHTML = html`<form id="dialogForm">
    <div class="heading"><h2>${title}</h2>${button('dismiss', 'close', t('Cerrar'))}</div>
    <div class="content">${contents}</div>
    <div class="dialogError" role="alert" hidden></div>
    ${label ? html`<div class="actions"><button type="button" class="outline" data-act="dismiss">${t('Cancelar')}</button><button class="primary">${label}</button></div>` : ''}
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
  dialog(title, html`<p>${message}</p>`, t('Confirmar'), callback)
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
    notify(t('Copiado al portapapeles'))
  } catch {
    notify(t('El navegador no permitió copiar.'))
  }
}

function skin() {
  document.documentElement.dataset.theme = db.dark ? 'dark' : 'light'
  $('[data-act=theme]').innerHTML = icon(db.dark ? 'sun' : 'moon', 19)
}
function renderEnv() {
  $('#env').innerHTML =
    html`<span class="dot"></span><select aria-label="${t('Entorno activo')}" id="environment">${picker(db.envs, db.envId)}</select>${icon('down', 14)}<span class="divider"></span>${button('env', 'sliders', t('Gestionar entornos'))}`
  $('#environment').onchange = e => {
    db.envId = e.target.value
    persist()
    paintUrl()
  }
}
function openTab(r = request(), group = '') {
  let tab = tabs.find(t => t.r.id === r.id)
  if (!tab) {
    tab = {
      r: structuredClone(r),
      group,
      id: uid(),
      dirty: false,
      allowScripts: !needsReview(collection(group), r)
    }
    tab.r.parts ??= []
    tab.r.events ??= []
    delete tab.r.examples // Se quedan en la solicitud guardada.
    tabs.push(tab)
  }
  active = tab
  field = tab.field || 'Parámetros'
  responseView = 'Cuerpo'
  render()
  if (!r.url) $('#url').focus()
  if (matchMedia('(max-width: 780px)').matches) $('#work').classList.remove('toggle')
}
// Las solicitudes nuevas usan la autorización de su colección, si tiene.
function newRequest(group, place) {
  openTab({...request(), auth: newAuth('inherit'), ...place}, group || '')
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
  if (tab.dirty) ask(t('Cerrar solicitud'), t('Se perderán los cambios sin guardar.'), close)
  else close()
}
function renderTabs() {
  $('#openTabs').innerHTML = joinHtml(
    tabs.map(
      tab => html`<div class="tab ${tab === active ? 'active' : ''}">
    <button data-act="tab" data-id="${tab.id}">${verb(tab.r.method)}<span class="clip">${tab.r.name}</span>${tab.dirty ? html`<b>•</b>` : ''}</button>
    ${button('close', 'close', t('Cerrar pestaña'), tab.id)}</div>`
    )
  )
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
  const http = !isLive(r)
  if (!fieldsOf(r).includes(field)) active.field = field = fieldsOf(r)[0]
  $('#crumb').innerHTML =
    html`<div class="breadcrumb">${icon('folder', 18)}<span class="clip">${collection(active.group)?.name || t('Sin colección')}</span>
    ${icon('right', 14)}<strong class="clip">${r.name}</strong></div><div class="grow"></div>
    ${
      http
        ? html`<button data-act="testing" title="${t('Generar pruebas y medir carga')}" aria-label="${t('Pruebas')}">${icon('sliders')}<span>${t('Pruebas')}</span></button>
    <button data-act="compare" title="${t('Comparar entornos')}" aria-label="${t('Comparar entornos')}">${icon('layers')}<span>${t('Comparar')}</span></button>`
        : ''
    }
    <button data-act="pasteCurl" title="${t('Importar cURL')}">${icon('download')}<span>${t('Importar cURL')}</span></button>
    ${http ? html`<button data-act="code" title="${t('Generar código')}">${icon('code')}<span>${t('Código')}</span></button>` : ''}
    <button class="outline" data-act="save" title="${t('Guardar solicitud')}">${icon('save')}${t('Guardar')}</button>`
  $('#method').value = r.method
  $('#method').className = r.method
  $('#url').value = r.url
  paintUrl()
  sendButton()
  renderFields()
  renderInputs()
  renderResponse()
}
// De menor a mayor prioridad: globales, colección y entorno.
const scopeVars = c => [...(db.globals ?? []), ...(c?.vars ?? []), ...(environment()?.vars ?? [])]
function variables() {
  return {vars: scopeVars(collection(active.group))}
}
// Variables con nombre que ve un campo, de mayor a menor prioridad y sin repetir, o nada si no las usa.
function fieldVariables(field) {
  const host = field.closest('#groupAuth')
  if (!host && !field.closest('#editor')) return
  const c = host ? host.collection : collection(active.group)
  const env = environment()
  const scopes = [
    [env?.vars, env?.name, t('Entorno · {name}', {name: env?.name})],
    [c?.vars, t('Colección'), t('Colección · {name}', {name: c?.name})],
    [db.globals, t('Globales'), t('Globales')]
  ]
  const rows = new Map()
  for (const [vars, scope, origin] of scopes) {
    const own = new Map()
    // Si una clave se repite en el mismo ámbito vale la última, como al enviar.
    for (const {key, value, type, enabled} of vars ?? [])
      if (enabled && key && !rows.has(key))
        own.set(key, {key, value, scope, origin, secret: type === 'secret' || sensitive.test(key)})
    for (const [key, row] of own) rows.set(key, row)
  }
  return rows
}
function suggestedVariables(field) {
  const rows = fieldVariables(field)
  if (!rows) return
  return [...rows.values(), ...dynamicNames.map(key => ({key, value: dynamicValue(key), scope: t('Dinámica')}))]
}
// Busca una variable por su nombre, para resaltarla y mostrar su valor.
function variableLookup(field) {
  const rows = fieldVariables(field)
  if (!rows) return
  return key => {
    if (dynamicNames.includes(key)) return {value: dynamicValue(key), scope: t('Dinámica'), dynamic: true}
    if (field.dataset.auth && vaultName('{{' + key + '}}')) return {scope: t('Llavero'), vault: true}
    const row = rows.get(key)
    return row && {value: row.value, scope: row.origin, secret: row.secret}
  }
}
function paintUrl() {
  const input = $('#url')
  $('#highlight').innerHTML = paintReferences(input.value, variableLookup(input))
  $('#highlight').scrollLeft = input.scrollLeft
  paintFields($('#inputs'), variableLookup)
}
function sendButton() {
  const {controller, result, socket} = active
  const connected = !!controller && socket?.state === 'open'
  const calls = active.r.method === 'GRPC'
  const stop = connected && !calls ? t('Desconectar') : result?.live ? t('Detener') : t('Cancelar')
  $('#send').innerHTML = controller
    ? html`${icon('close')}${stop}`
    : isLive(active.r)
      ? html`${calls ? t('Llamar') : t('Conectar')} ${icon(calls ? 'send' : 'globe', 18)}`
      : html`${t('Enviar')} ${icon('send', 18)}`
  liveButtons()
}
// Botones que solo sirven con la conexión abierta. En gRPC, solo si el cliente puede mandar varios mensajes.
function liveButtons() {
  const {controller, socket, r} = active
  const ready = !!controller && socket?.state === 'open'
  const stream = r.method !== 'GRPC' || (socket?.head?.client && !socket.ended)
  for (const id of ['sendMessage', 'endMessages', 'applySubs']) {
    const el = $('#' + id)
    if (!el) continue
    el.disabled = !ready || !stream
    if (r.method === 'GRPC') el.hidden = el.disabled
  }
}

function readBytes(result, bytes) {
  let text,
    isText = true
  try {
    text = new TextDecoder('utf-8', {fatal: true}).decode(bytes)
  } catch {
    isText = false
    text = new TextDecoder().decode(bytes)
  }
  let pretty
  if (bytes.length <= 512 * 1024) {
    try {
      pretty = JSON.stringify(JSON.parse(text), null, 2)
    } catch {}
  }
  const type = result.headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1] || ''
  return {...result, bytes, text, isText, pretty, json: !!pretty || /json/i.test(type), ...responseKind(type, bytes)}
}
const fromBase64 = data => Uint8Array.from(atob(data), c => c.charCodeAt(0))
function unpack({data, ...result}) {
  return readBytes(result, fromBase64(data))
}
// Muestra un ejemplo guardado en el panel de respuesta, con el mismo aspecto que una respuesta real.
function showExample(tab, {name, code, status, header, body}) {
  const bytes = new TextEncoder().encode(body ?? '')
  const headers = Array.isArray(header) ? header.map(h => [String(h.key), String(h.value ?? '')]) : []
  tab.error = tab.certificate = tab.report = null
  tab.result = readBytes({status: code, reason: status ?? '', headers, size: bytes.length, example: name}, bytes)
  if (tab !== active) return
  responseView = 'Cuerpo'
  renderResponse()
}
function input() {
  return prepare(withAuth(active.r, collection(active.group)), variables(), db.timeout)
}
function compareActive() {
  const tab = active
  const scripts = !tab.runWithout && activeScripts(tab.r, collection(tab.group)).length > 0
  if (scripts && !tab.allowScripts) throw Error(t('Revisa y activa los scripts o elige omitirlos antes de comparar.'))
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
const newScopes = (c, env) =>
  structuredClone({
    globals: db.globals ?? [],
    collection: c?.vars ?? [],
    environment: env.vars,
    data: [],
    local: []
  })
// Una comparación de entornos usa una copia de las cookies, así no cambia las de la sesión.
function wireOptions(tab) {
  const {redirects, cookies} = sendOptions(tab.r, sendDefaults(db))
  return {redirects, cookies: cookies && tab.isolated ? 'copy' : cookies}
}
// Con `onLive`, una respuesta SSE se entrega al abrirse y crece con cada evento hasta que termina o se detiene.
async function deliver(payload, options, signal, onStart, onLive) {
  await authorize(payload)
  const wire = await encodeRequest({...payload, ...options, ...(onLive ? {live: true} : {})})
  onStart?.()
  const stop = new AbortController()
  signal?.throwIfAborted()
  signal?.addEventListener('abort', () => stop.abort(), {once: true})
  const response = await fetch('/send', {
    method: 'POST',
    headers: {...wire.headers, 'X-CuyMan-Language': language(), 'X-CuyMan': $('meta[name=cuyman]').content},
    body: wire.body,
    signal: stop.signal
  })
  if (response.headers.get('content-type')?.startsWith('application/x-ndjson'))
    return receiveEvents(response, payload.url, stop, onLive)
  const result = await response.json()
  if (!response.ok) throw Object.assign(new Error(result.error), {certificate: result.certificate})
  return {url: payload.url, ...unpack(result)}
}
async function receiveEvents(response, url, stop, onLive) {
  const log = liveLog()
  const reader = eventReader()
  const [encoder, decoder] = [new TextEncoder(), new TextDecoder()]
  const chunks = []
  let live, end, stopped, problem
  const add = (events, at) => {
    for (const event of events) log.add({kind: 'in', at, ...event, size: encoder.encode(event.data).length})
  }
  try {
    await readLines(response, ({head, chunk, at, end: last}) => {
      if (head) {
        const halt = () => {
          stopped = true
          stop.abort()
        }
        live = {
          ...head,
          url,
          size: 0,
          text: '',
          isText: true,
          kind: 'events',
          mime: 'text/event-stream',
          live: true,
          log
        }
        live.stop = halt
        onLive(live)
      } else if (chunk) {
        const bytes = fromBase64(chunk)
        const text = decoder.decode(bytes, {stream: true})
        chunks.push(bytes)
        live.text += text
        live.size += bytes.length
        add(reader.push(text), at)
        updateLive()
      } else if (last) end = last
    })
  } catch (error) {
    if (!live || (error.name === 'AbortError' && !stopped)) throw error
    if (!stopped) problem = error.message
  }
  problem ??= end?.ended?.error
  add(reader.end(), Date.now())
  const note = stopped
    ? t('Detenido')
    : problem
      ? t('La conexión se cortó. {error}', {error: problem})
      : end?.ended?.limit
        ? t('Se cerró al llegar a {n} MiB.', {n: end.ended.limit})
        : t('El servidor terminó la respuesta')
  log.add({kind: 'note', at: Date.now(), data: note, failed: !!problem})
  const {status, reason, headers, ms, undecoded} = live
  const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer())
  return {...readBytes({url, status, reason, headers, ms, undecoded, ...end, size: bytes.length}, bytes), log}
}
// Consulta el esquema con la dirección y las credenciales de la solicitud, sin ejecutar sus scripts.
function exploreSchema() {
  const tab = active
  const c = collection(tab.group)
  const source = body => ({...tab.r, format: 'graphql', body, graphVars: '', operationName: 'IntrospectionQuery'})
  const ready = body => prepare(withAuth(source(body), c), variables(), db.timeout)
  graphqlExplorer({
    dialog,
    url: ready('{__typename}').url,
    send: query => deliver(ready(query), wireOptions(tab)),
    current: !!tab.r.body.trim(),
    scripts: !tab.runWithout && activeScripts(tab.r, c).some(e => e.listen === 'prerequest'),
    apply({query, variables, operationName}) {
      Object.assign(tab.r, {body: query, graphVars: variables, operationName})
      if (tab !== active) return
      changed()
      renderFields()
      renderInputs()
    }
  })
}
// `run` lleva lo que comparten los pasos de una ejecución de colección: variables e iteración.
async function perform(tab, env, demo, run) {
  const r = structuredClone(tab.r)
  const c = collection(tab.group)
  const scripts = tab.runWithout ? [] : activeScripts(r, c)
  if (scripts.length && !tab.allowScripts)
    throw new Error(t('Revisa y activa los scripts importados en la pestaña Scripts antes de enviar.'))
  const scopes = run?.scopes ?? newScopes(c, env)
  const before = scripts.filter(e => e.listen === 'prerequest')
  const after = scripts.filter(e => e.listen === 'test')
  if (scripts.length) tab.report = []
  if (demo && scripts.length) return
  if (before.length && (await execute(tab, r, scopes, before, c, env, undefined, run))) {
    if (tab.isolated) throw Error(t('Solicitud omitida por el script previo.'))
    tab.omitted = true
    return
  }
  const payload = prepare(withAuth(r, c), {vars: Object.values(scopes).flat()}, db.timeout)
  if (demo && payload.url !== location.origin + '/api/usuarios?pagina=1&limite=3') return
  const alone = !demo && !tab.isolated && !run
  tab.sent = {request: sentRequest(payload), environment: env.name, at: Date.now()}
  const watch = live => {
    tab.result = live
    if (tab !== active) return
    sendButton()
    renderResponse()
  }
  const remember = () => alone && addHistory(withAuth(tab.r, c))
  tab.result = await deliver(payload, wireOptions(tab), tab.controller.signal, remember, alone ? watch : undefined)
  if (tab === active && tab.result.log) sendButton()
  if (!demo && !tab.isolated && !tab.result.live && !tab.result.log) rememberCall(tab, payload)
  if (after.length) await execute(tab, r, scopes, after, c, env, payload, run)
}

// Última respuesta de cada servicio en esta sesión, para crear mocks. Solo en memoria.
const executed = new Map()
function rememberCall(tab, {method, url}) {
  const {status, headers, text, isText, undecoded, size} = tab.result
  const call = {name: tab.r.name, method, url, status, headers, body: text}
  if (undecoded || (!isText && size)) call.problem = t('La respuesta no es texto.')
  tab.result.call = call
  const key = method + ' ' + url.split(/[?#]/)[0]
  executed.delete(key)
  executed.set(key, call)
  if (executed.size > 60) executed.delete(executed.keys().next().value)
}
// Crea o actualiza el entorno que apunta al servidor simulado y lo elige.
function useMockEnvironment(origins, target) {
  const before = structuredClone(db.envs)
  const {env, changed, literal} = mockEnvironment(db, origins, target)
  if (!changed)
    throw Error(
      t('Ninguna variable contiene {list}. Pon la dirección en una variable del entorno, como baseUrl.', {
        list: literal.join(', ')
      })
    )
  const old = db.envId
  db.envId = env.id
  if (!persist()) {
    db.envs = before
    db.envId = old
    return
  }
  modal.close()
  render()
  const inFlow = flows.useEnvironment(env.id)
  notify(
    t(
      inFlow
        ? 'Entorno «{name}» elegido, también en este flujo.'
        : 'Entorno «{name}» elegido. En un flujo, elígelo en Entorno del flujo.',
      {name: env.name}
    ) + (literal.length ? ' ' + t('Siguen fijas en la solicitud: {list}', {list: literal.join(', ')}) : '')
  )
}

// Lo último que se envió desde la pestaña, con su respuesta o su error, para que lo revise un agente.
function exportReport() {
  const {r, group, result, error, report} = active
  const sent = active.sent ?? {request: unsentRequest(r), environment: environment().name, at: Date.now()}
  const c = collection(group)
  const details = {request: sent.request, error, tests: [], logs: []}
  for (const {ok, skipped, name, error} of report ?? [])
    if (ok === undefined && !skipped) details.logs.push(name)
    else details.tests.push({ok, skipped, name, error})
  if (result) {
    const {status, reason, headers, size, text, isText, undecoded} = result
    details.response = {status, reason, headers, bytes: size}
    if (undecoded || (!isText && size)) details.response.note = t('La respuesta no es texto.')
    else details.response.body = text
  }
  const failed = !!error || result?.status >= 400 || details.tests.some(test => test.ok === false)
  const text = markdownReport({
    title: r.name,
    facts: [
      [t('Resultado'), failed ? t('Error') : t('Correcto')],
      [t('Colección'), c?.name],
      [t('Entorno'), sent.environment],
      [t('Inicio'), new Date(sent.at).toISOString()]
    ],
    calls: [{name: r.name, ms: result?.ms, details, issues: diagnose({ms: result?.ms}, details, {db})}],
    variables: allVariables()
  })
  reportDialog({dialog, download}, {name: r.name, text})
}
// Lo escrito en el editor, con sus {{variables}}, cuando el error llegó antes de enviarlo.
const unsentRequest = ({method, url, headers, body, format}) => ({
  method,
  url,
  headers: headers.filter(h => h.enabled && h.key).map(h => [h.key, h.value]),
  body: ['form-data', 'urlencoded', 'binary', 'Ninguno'].includes(format) ? '' : body,
  note: t('No se llegó a enviar')
})
const allVariables = () => [...(db.globals ?? []), ...[...db.collections, ...db.envs].flatMap(({vars}) => vars ?? [])]

function addHistory(r) {
  history.unshift({...storable(r), id: uid()})
  history.splice(60)
  renderTree()
}

// Ejecuta una colección o carpeta con las mismas reglas que al enviar a mano. Usa la versión guardada de cada
// solicitud; las credenciales y los archivos elegidos solo están en las pestañas abiertas sin cambios.
function runCollection(c, folder) {
  const env = environment()
  const items = orderedItems(c)
  const sent = new WeakMap() // Lo enviado no va en el informe JSON, porque lleva credenciales.
  runnerDialog({
    requestOf: report => sent.get(report),
    variables: allVariables,
    diagnose: details => diagnose({}, details, {db}),
    dialog,
    download,
    notify,
    collection: c,
    folder,
    environment: env.name,
    unsaved: tabs.filter(tab => tab.dirty && items.some(r => r.id === tab.r.id)).length,
    begin(options) {
      const scopes = newScopes(c, env)
      return async (saved, report, {index, count, row}, signal) => {
        if (isLive(saved)) {
          report.logs.push(
            t('Las conexiones de {name} se abren a mano. La ejecución las omite.', {name: methodName(saved.method)})
          )
          report.skipped = report.ok = true
          return
        }
        if (row) scopes.data = structuredClone(row)
        const open = tabs.find(tab => tab.r.id === saved.id && !tab.dirty)
        const step = {
          r: open?.r ?? saved,
          group: c.id,
          allowScripts: options.scripts,
          runWithout: !options.scripts,
          controller: {signal}
        }
        const run = {scopes, keep: options.keep, iteration: {index, count}}
        try {
          await perform(step, env, false, run)
        } finally {
          for (const {ok, skipped, name, error} of step.report ?? [])
            if (ok === undefined && !skipped) report.logs.push(name)
            else report.tests.push({name, ok, skipped, error})
          report.nextRequest = run.nextRequest
          if (step.sent) sent.set(report, step.sent.request)
          if (step.result) {
            const {status, reason, ms, size, url, pretty, text} = step.result
            Object.assign(report, {status, reason, ms, size, url, body: (pretty ?? text).slice(0, 20000)})
          }
        }
        report.skipped = !!step.omitted
        report.ok = !(report.status >= 400) && !report.tests.some(test => test.ok === false)
      }
    }
  })
}
async function send(demo = false) {
  const tab = active
  if (isLive(tab.r)) return toggleSocket(tab)
  if (tab.controller) {
    if (tab.result?.live) tab.result.stop()
    else tab.controller.abort()
    return
  }
  tab.omitted = false
  tab.result = tab.error = tab.certificate = tab.sent = null
  tab.report = null
  responseView = 'Cuerpo'
  try {
    tab.controller = new AbortController()
    sendButton()
    renderResponse()
    await perform(tab, environment(), demo)
  } catch (e) {
    tab.error = e.name === 'AbortError' ? t('Solicitud cancelada.') : e.message
    tab.certificate = e.certificate
    if (tab.result) tab.report.push({ok: false, name: t('Script posterior'), error: tab.error})
  } finally {
    tab.controller = null
    if (tab === active && tab.result && tab.report?.some(t => t.ok === false)) responseView = 'Pruebas'
    if (tab === active) {
      sendButton()
      renderResponse()
    }
  }
}

// Conecta o desconecta. Los mensajes anteriores se conservan al volver a conectar.
async function toggleSocket(tab) {
  if (tab.controller) {
    if (tab.socket.state === 'open') await closeSocket(tab.socket).catch(e => notify(e.message))
    else tab.controller.abort()
    return
  }
  const {log = liveLog()} = tab.socket ?? {}
  const socket = {state: 'connecting', log}
  const paint = () => {
    if (tab !== active) return
    sendButton()
    renderResponse()
  }
  tab.error = tab.certificate = tab.result = tab.report = null
  try {
    const source = withAuth(tab.r, collection(tab.group))
    const payload = prepareSession(source, {vars: scopeVars(collection(tab.group))}, db.timeout)
    Object.assign(tab, {socket, controller: new AbortController()})
    responseView = 'Cuerpo'
    paint()
    const cookies = wireOptions(tab).cookies
    await openSocket(socket, {...payload, cookies}, tab.controller.signal, () => {
      addHistory(source)
      const {client, at} = socket.head
      if (tab === active && (payload.kind !== 'grpc' || client)) showMessageEditor(false)
      // En una llamada de un solo mensaje, ese mensaje ya salió con ella.
      if (payload.text !== undefined && !client) {
        const size = new TextEncoder().encode(payload.text).length
        log.add({kind: 'out', at, size, data: payload.text})
      }
      paint()
    })
  } catch (e) {
    tab.error = e.name === 'AbortError' ? t('Conexión cancelada.') : e.message
    tab.certificate = e.certificate
    if (log.rows.length) log.add({kind: 'note', at: Date.now(), data: tab.error, failed: true})
  } finally {
    socket.state = 'closed'
    tab.controller = null
    paint()
  }
}
function showMessageEditor(focus = true) {
  active.field = field = 'Cuerpo'
  renderFields()
  renderInputs()
  if (focus) $('#payload')?.focus()
}
async function sendMessage() {
  const tab = active
  if (tab.socket?.state !== 'open') return notify(t('Conecta antes de enviar un mensaje.'))
  try {
    const message = prepareMessage(tab.r, {vars: scopeVars(collection(tab.group))})
    checkSize(message.file?.size ?? message.text.length)
    await deliverMessage(tab.socket, message)
  } catch (e) {
    notify(e.message)
  }
}

async function endMessages() {
  const {socket} = active
  try {
    await command(socket, 'end')
    socket.ended = true
    socket.log.add({kind: 'note', at: Date.now(), data: t('Envío terminado')})
    liveButtons()
  } catch (e) {
    notify(e.message)
  }
}
async function applySubs() {
  const tab = active
  try {
    await command(tab.socket, 'subscribe', {subs: activeSubs(tab.r, expander(scopeVars(collection(tab.group))))})
  } catch (e) {
    notify(e.message)
  }
}
// Pide al servidor local los servicios de gRPC, de los .proto o por reflexión.
async function loadServices() {
  const tab = active
  const paint = () => tab === active && field === 'Servicio' && renderInputs()
  tab.loadingServices = true
  tab.serviceError = undefined
  paint()
  try {
    const source = withAuth(tab.r, collection(tab.group))
    const call = 'a.B/C' // Para leer los servicios aún no hace falta elegir uno.
    const payload = prepareSession(
      {...source, body: '', live: {...source.live, call}},
      {vars: scopeVars(collection(tab.group))},
      db.timeout
    )
    if (source.live?.source === 'files' && !payload.protos.length) throw Error(t('Elige los archivos .proto.'))
    tab.services = await describe(payload)
    const methods = tab.services.flatMap(service => service.methods)
    if (!source.live?.call && methods.length === 1) tab.r.live = {...tab.r.live, call: methods[0].path}
  } catch (e) {
    tab.services = undefined
    tab.serviceError = e.message
  } finally {
    tab.loadingServices = false
    paint()
  }
}

$('#file').onchange = async e => {
  const file = e.target.files[0]
  if (!file) return
  e.target.value = ''
  try {
    if (file.size > 20 * 1024 * 1024) throw new Error(t('El archivo supera 20 MiB.'))
    const text = (await file.text()).replace(/^\uFEFF/, '')
    const yaml = /\.ya?ml$/i.test(file.name)
    const doc = yaml ? null : JSON.parse(text)
    if (doc?.format === workspaceFormat) return importWorkspace(doc, {db, dialog, notify, persist, render, flows})
    if (file.size > 5 * 1024 * 1024) throw new Error(t('El archivo supera 5 MiB.'))
    const spec = yaml || !!doc?.openapi || !!doc?.swagger
    if (doc?.format === 'cuyman.flow' || (modal.open && $('#wfPaste'))) return flows.reviewFlow(doc)
    const env = !spec && Array.isArray(doc?.values) ? importEnv(doc) : null
    const {
      collection: c,
      warnings,
      bases
    } = spec ? await toolRequest('openapi', {text}) : env ? {} : importCollection(doc)
    const message = env
      ? t(
          env.vars.length === 1
            ? 'Entorno «{name}» con {n} variable. Se añadirá sin activarlo.'
            : 'Entorno «{name}» con {n} variables. Se añadirá sin activarlo.',
          {name: env.name, n: env.vars.length}
        )
      : t(
          c.items.length === 1
            ? 'Colección «{name}» con {n} solicitud. Los scripts quedan desactivados hasta que los revises. Vuelve a elegir los archivos adjuntos.'
            : 'Colección «{name}» con {n} solicitudes. Los scripts quedan desactivados hasta que los revises. Vuelve a elegir los archivos adjuntos.',
          {name: c.name, n: c.items.length}
        ) + (warnings.length ? ' ' + t('También se omiten estos datos — {list}.', {list: warnings.join(', ')}) : '')
    const preview = spec
      ? html`<p><strong>${c.name}</strong> · ${t(c.items.length === 1 ? '{n} operación' : '{n} operaciones', {n: c.items.length})}</p>
      ${bases.map(k => html`<label>${t('Servidor')} · ${k}<input data-spec-base="${k}" value="${c.vars.find(v => v.key === k).value}" placeholder="${t('https://api.ejemplo.com')}"></label>`)}
      <div class="specList">${c.items.map(r => html`<div>${verb(r.method)} ${r.name}<small>${r.url}</small></div>`)}</div>
      <p>${warnings.join(' ')} ${t('Revisa los ejemplos generados antes de enviarlos.')}</p>`
      : html`<p>${message}</p>`
    dialog(
      spec ? t('Importar OpenAPI / Swagger') : t('Importar desde Postman'),
      html`${preview}<p>${t('Los datos se guardarán sin cifrar en este navegador. Revisa las direcciones y variables antes de enviar solicitudes.')}</p>`,
      t('Importar'),
      () => {
        if (spec)
          for (const el of modal.querySelectorAll('[data-spec-base]')) {
            const key = el.dataset.specBase
            const value = el.value.trim().replace(/\/+$/, '')
            if (value && !value.startsWith('/')) {
              const server = new URL(value)
              if (!['http:', 'https:'].includes(server.protocol) || server.username || server.password)
                throw Error(t('Usa un servidor HTTP o HTTPS sin credenciales.'))
            }
            c.vars.find(v => v.key === key).value = value
          }
        if (env) db.envs.push(env)
        else {
          db.collections.push(c)
          side = 'Colecciones'
          $('#filter').value = ''
        }
        let done = env ? t('Entorno importado') : t('Colección importada')
        if (!persist()) {
          // Los ejemplos pueden ocupar mucho. Sin ellos la colección quizá quepa.
          const examples = c?.items.some(r => r.examples)
          for (const r of c?.items ?? []) delete r.examples
          if (!examples || !persist()) {
            ;(env ? db.envs : db.collections).pop()
            return false
          }
          done = t('Colección importada sin sus ejemplos de respuesta: no caben en este navegador.')
        }
        if (c?.items.length) openTab(orderedItems(c)[0], c.id)
        else render()
        setTimeout(() => notify(done), 0)
      }
    )
  } catch (err) {
    notify(t('No se pudo importar. {error}', {error: err.message}))
  }
}

function testRequest() {
  const tab = active
  if (tab.controller) throw Error(t('Espera la respuesta o cancela el envío antes de abrir las pruebas.'))
  testingDialog({
    dialog,
    esc,
    download,
    request: tab.r,
    result: tab.result,
    prepareTarget: input,
    hasScripts: activeScripts(tab.r, collection(tab.group)).length > 0,
    apply(code, status, clone) {
      if (active !== tab) throw Error(t('Vuelve a abrir las pruebas de la solicitud activa.'))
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
        throw Error(t('Esta prueba ya se encuentra en el script posterior.'))
      }
      modal.close()
      active.phase = 'test'
      active.field = field = 'Scripts'
      changed()
      renderFields()
      renderInputs()
      notify(t('Pruebas añadidas. Revisa el script y guarda la solicitud.'))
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
variableSuggestions(suggestedVariables)
variableValues(variableLookup, [$('#inputs'), modal])
$('#filter').oninput = renderTree
$('#address').onsubmit = event => {
  event.preventDefault()
  send()
}
$('#url').onpaste = e => {
  const text = e.clipboardData.getData('text/plain')
  if (/^\s*(?:#.*\n\s*)*(?:\/usr\/bin\/)?curl(?:\.exe)?\s/i.test(text)) {
    e.preventDefault()
    pasteCurl(text)
  }
}
$('#url').oninput = e => {
  active.r.url = e.target.value
  // El esquema de la dirección elige entre HTTP y los demás protocolos.
  const method = methodForUrl(e.target.value, active.r.method)
  if (method !== active.r.method) setMethod(method)
  paintUrl()
  changed()
  renderFields()
  if (field === 'Parámetros') renderInputs()
}
$('#url').onscroll = () => {
  $('#highlight').scrollLeft = $('#url').scrollLeft
}
// Entre protocolos cambian los botones, las pestañas del editor y el panel de respuesta.
function setMethod(method) {
  const {r, controller} = active
  const before = r.method
  r.method = method
  if (!isLive({method: before}) && !isLive(r)) return
  controller?.abort()
  active.error = active.certificate = active.result = active.report = active.socket = null
  // En gRPC se empieza por elegir qué método llamar.
  if (method === 'GRPC' && !r.live?.call) active.field = field = 'Servicio'
  render()
}
$('#method').onchange = e => {
  const {r} = active
  const {value} = e.target
  if (isLive(r) || isLive({method: value})) r.url = urlForMethod(r.url, value)
  setMethod(value)
  e.target.className = value
  changed()
  renderInputs()
}
document.addEventListener('keydown', e => {
  if (modal.open) return
  if (!$('#flows').hidden) return
  if (e.key === 'Escape' && $('main').classList.contains('expanded')) actions.expand()
  if (!(e.metaKey || e.ctrlKey)) return
  const k = e.key.toLowerCase()
  // Sin una respuesta de texto a la vista, ⌘F queda para el navegador.
  if (k === 'f' && !e.shiftKey && !e.altKey && openSearch()) e.preventDefault()
  if (!['enter', 's', 'o', 'k'].includes(k)) return
  e.preventDefault()
  if (k === 'enter') active.socket?.state === 'open' ? sendMessage() : send()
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
$('#method').innerHTML = joinHtml([...methods, ...liveMethods].map(m => option(m, m === 'WS' ? m : methodName(m))))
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
  active.allowScripts = !!collection(d.group)?.trusted
}
if (recovered.length) {
  render()
  notify(t('Borradores recuperados. Revisa las credenciales, archivos y scripts antes de enviar.'))
}
const flows = setupFlows({
  db,
  dialog,
  notify,
  esc,
  icon,
  environment,
  unpack,
  download,
  unsaved: id => tabs.some(tab => tab.dirty && tab.r.id === id),
  openMock: calls => actions.mock(calls),
  openReport: (name, report) =>
    reportDialog({dialog, download}, {name, text: markdownReport({...report, variables: allVariables()})}),
  openRequest(r, group) {
    $('#showHttp').click()
    openTab(r, group)
  }
})
window.cuymanRestartWarning = () => {
  const warnings = [flows.restartWarning()]
  if (tabs.some(tab => tab.controller)) warnings.push(t('Se interrumpirán las solicitudes en curso.'))
  if (tabs.some(tab => tab.dirty && tab.draftFailed)) warnings.push(t('Hay solicitudes sin guardar.'))
  if (tabs.some(tab => tab.r.file?.files.length || tab.r.parts?.some(p => p.files?.length)))
    warnings.push(t('Tendrás que volver a seleccionar los archivos.'))
  if (modal.open && !$('#updateResult'))
    warnings.push(t('Se cerrará el diálogo abierto y se perderán sus cambios pendientes.'))
  return warnings.filter(Boolean).join(' ')
}
if (editorMode) $('[data-act=vscode]').hidden = true
else if (nativeUpdates) {
  extensionRequest('/vscode-status')
    .then(result => {
      if (!['updated', 'failed'].includes(result.state)) return
      const show = () =>
        notify(
          result.state === 'updated'
            ? extensionMessage(result)
            : t('No se actualizó la extensión. Reintenta desde VS Code en la barra de CuyMan.')
        )
      if (modal.open) modal.addEventListener('close', show, {once: true})
      else show()
    })
    .catch(() => {}) // La consulta informativa no bloquea el inicio.
}
const selection = new URLSearchParams(location.hash.slice(1)).get('url')
if (editorMode && /^https?:\/\//i.test(selection)) openTab(request(t('Desde VS Code'), 'GET', selection))
else if (!savedData && !recovered.length) send(true)

async function execute(tab, r, scopes, scripts, c, env, prepared, run) {
  const result = tab.result
  const res = await fetch('/scripts', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CuyMan-Language': language(),
      'X-CuyMan': $('meta[name=cuyman]').content
    },
    body: JSON.stringify({
      ...scriptInput({r, scopes, scripts, result, prepared, timeout: db.timeout, iteration: run?.iteration}),
      ...wireOptions(tab)
    }),
    signal: tab.controller.signal
  })
  const out = await res.json()
  let saveChanges = false
  applyScript(out, r, scopes, prepared, (scope, key, value) => {
    if (tab.isolated || run?.keep === false) return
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
  if (run && out.nextRequest !== undefined) run.nextRequest = out.nextRequest
  return out.skipped
}
