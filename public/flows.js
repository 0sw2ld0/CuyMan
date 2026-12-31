import {language, t, translateMessage} from './i18n.js'
import {guides, guideFlow, parallelBlock} from './flow-guides.js'
import {flowLoadDialog, closeFlowLoad, redrawFlowLoad} from './testing.js'
import {debugDialog} from './tools.js'
import {journal, draftStore} from './flow-edit.js'
import {flowView} from './flow-view.js'
import {uid} from './model.js'
import {routes, dependencies, downstream, loopConcurrency, retryPolicy, maxRetries} from './flow-vars.js'

import {$, states, time, controlHint, progress, modeLabel} from './flow-labels.js'
import {flowInspector} from './flow-inspector.js'
import {flowSharing} from './flow-sharing.js'
import {flowHistory} from './flow-history.js'
import {flowSteps} from './flow-steps.js'
import {freeName} from './workspace.js'
import {checkup} from './flow-doctor.js'
import {doctorView} from './flow-call.js'
import {outdatedSteps, syncRequests} from './flow-requests.js'
import {flowCanvas} from './flow-canvas.js'
import {html, joinHtml} from './html.js'

export function setupFlows({
  db,
  dialog,
  notify,
  esc,
  icon,
  environment,
  unpack,
  download,
  openRequest,
  openMock,
  openReport,
  unsaved
}) {
  const root = $('#flows')
  const samples = new Map()
  // Variables que cambiaron los scripts al probar pasos sueltos. Se pierden al cambiar de flujo.
  let tried = []
  const breakpoints = new Map()
  function points() {
    if (!breakpoints.has(current.id)) breakpoints.set(current.id, new Set())
    return breakpoints.get(current.id)
  }
  let testing, viewport, live, soon
  let saved = [],
    events = [],
    current,
    selected,
    dirty = false,
    link,
    connecting = false,
    pending = false
  let status = {running: [], next: {}, zone: Intl.DateTimeFormat().resolvedOptions().timeZone}
  const option = (key, label, value) =>
    html`<option value="${key}" ${key === value ? 'selected' : ''}>${label}</option>`
  const node = id => current.nodes.find(n => n.id === id)
  const button = (id, glyph, text, cls = 'outline') =>
    html`<button id="${id}" class="${cls}">${icon(glyph)}${text}</button>`
  async function api(action, extra = {}) {
    const res = await fetch('/flows', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CuyMan-Language': language(),
        'X-CuyMan': $('meta[name=cuyman]').content
      },
      body: JSON.stringify({action, ...extra})
    })
    const result = await res.json()
    if (result.error) throw new Error(result.error)
    return result
  }
  // Estado y acciones que comparten los módulos separados de este archivo.
  const ctx = {
    get activate() {
      return activate
    },
    get api() {
      return api
    },
    get appendBranch() {
      return appendBranch
    },
    get apply() {
      return apply
    },
    get available() {
      return available
    },
    get base() {
      return base
    },
    set base(value) {
      base = value
    },
    get button() {
      return button
    },
    get changes() {
      return tried
    },
    set changes(value) {
      tried = value
    },
    get choices() {
      return choices
    },
    get command() {
      return command
    },
    get connect() {
      return connect
    },
    get create() {
      return create
    },
    get current() {
      return current
    },
    get db() {
      return db
    },
    get description() {
      return description
    },
    get dialog() {
      return dialog
    },
    get dirty() {
      return dirty
    },
    set dirty(value) {
      dirty = value
    },
    get download() {
      return download
    },
    get drafts() {
      return drafts
    },
    get draw() {
      return draw
    },
    get dropStep() {
      return dropStep
    },
    get environment() {
      return environment
    },
    get esc() {
      return esc
    },
    get events() {
      return events
    },
    get icon() {
      return icon
    },
    get inspector() {
      return inspector
    },
    get link() {
      return link
    },
    set link(value) {
      link = value
    },
    get live() {
      return live
    },
    get load() {
      return load
    },
    get make() {
      return make
    },
    get mark() {
      return mark
    },
    get nested() {
      return nested
    },
    get node() {
      return node
    },
    get notify() {
      return notify
    },
    get openDraft() {
      return openDraft
    },
    get openMock() {
      return openMock
    },
    get openReport() {
      return openReport
    },
    get openRequest() {
      return openRequest
    },
    get option() {
      return option
    },
    get pasteStep() {
      return pasteStep
    },
    get points() {
      return points
    },
    get refreshBranchButtons() {
      return refreshBranchButtons
    },
    get removeBranch() {
      return removeBranch
    },
    get removeStep() {
      return removeStep
    },
    get keepReason() {
      return keepReason
    },
    get retryBranches() {
      return retryBranches
    },
    get root() {
      return root
    },
    get runFrom() {
      return runFrom
    },
    get samples() {
      return samples
    },
    get selected() {
      return selected
    },
    set selected(value) {
      selected = value
    },
    get showResponse() {
      return showResponse
    },
    get status() {
      return status
    },
    get stored() {
      return stored
    },
    get showOutdated() {
      return showOutdated
    },
    get updateRequests() {
      return updateRequests
    },
    get unsaved() {
      return unsaved
    },
    get syncRequests() {
      return refreshRequests
    },
    get syncControls() {
      return syncControls
    },
    get testing() {
      return testing
    },
    set testing(value) {
      testing = value
    },
    get timings() {
      return timings
    },
    get unpack() {
      return unpack
    },
    get viewport() {
      return viewport
    }
  }
  const {inspector, showResponse, available} = flowInspector(ctx)
  const {share, importFlow, reviewFlow} = flowSharing(ctx)
  const {refresh, cron, clearHistory, exportLast, retryDialog, retryBranches, timings, refreshBranchButtons} =
    flowHistory(ctx)
  const {
    arrange,
    keepReason,
    removeStep,
    removeSelection,
    add,
    pickRequests,
    insertCondition,
    insertParallel,
    nested,
    dropStep,
    connect,
    appendBranch,
    removeBranch,
    pasteStep
  } = flowSteps(ctx)
  const {draw, paintLoad} = flowCanvas(ctx)

  function apply(data, initial = false) {
    if (data.flows) saved = data.flows
    if (data.reset) events = []
    const ids = new Set(events.map(e => e.id))
    const fresh = data.events.filter(e => !ids.has(e.id))
    for (const e of fresh) {
      if (e.flow === current?.id && e.time >= samples.get(e.node)?.time) samples.delete(e.node)
    }
    status = data
    events = [...fresh, ...events].slice(0, 200)
    const announcements = fresh.filter(
      e =>
        !e.node || (e.slow && e.state !== 'retrying' && !(e.slowCount > 1)) || (e.state === 'error' && !(e.errors > 1))
    )
    // Con la lista completa llegan otra vez registros que ya se anunciaron.
    if (!initial && !data.reset && announcements.length) {
      const text = announcements.reverse().map(description).join(' · ')
      notify(text)
    }
    const last = events.find(e => (e.slow && e.state !== 'retrying') || !e.node)
    $('#flowActivity').hidden = !last
    if (last) $('#flowActivity').textContent = description(last)
    if (root.hidden || !current) return
    refresh()
    // Con el flujo en marcha se consulta más a menudo: un paso corto terminaría sin verse en el canvas.
    clearTimeout(soon)
    if (status.running.includes(current.id) && !document.hidden) soon = setTimeout(poll, 300)
  }
  function description(e) {
    return (
      (e.slow ? t('Servicio lento · {ms} ms > {threshold} ms', {ms: e.ms, threshold: e.threshold}) : states[e.state]) +
      ' · ' +
      e.name +
      (e.step ? ' / ' + e.step : '') +
      (progress(e) ? ' · ' + progress(e) : '')
    )
  }
  async function poll() {
    if (pending) return
    pending = true
    try {
      const data = await api('status', {since: events[0]?.id})
      apply(data, !connecting)
      connecting = true
    } catch (e) {
      if (connecting && !root.hidden) notify(e.message)
      if (!root.hidden && current) {
        status.background = false
        status.warning = e.message
        refresh()
      }
      connecting = false
    } finally {
      pending = false
    }
  }
  poll()
  setInterval(poll, 2000)
  const make = (type, x = 60, y = 110) => ({
    id: uid(),
    type,
    x,
    y,
    success: '',
    error: '',
    ...(['parallel', 'join'].includes(type)
      ? {}
      : type === 'condition'
        ? {
            name: t('Evaluar respuesta'),
            mode: 'route',
            rule: 'status',
            codes: '200',
            path: 'activo',
            equals: 'true',
            attempts: 2,
            delay: 1000,
            method: 'POST',
            url: '',
            headers: '{"Content-Type":"application/json"}',
            body: '',
            tokenPath: 'access_token',
            recordBody: false
          }
        : type === 'bash'
          ? {name: t('Tarea Bash'), command: 'printf "' + t('Hola desde CuyMan') + '\\n"', cwd: ''}
          : {
              name: t('Consultar API'),
              method: 'GET',
              url: location.origin + '/api/uuid',
              headers: '{}',
              body: '',
              threshold: 1000,
              slowAsError: false,
              recordBody: true
            })
  })
  function create(example) {
    const start = make(example ? 'http' : 'bash', 46, 152)
    const nodes = [start]
    if (example) {
      const a = make('bash', 384, 43),
        b = make('bash', 384, 262)
      Object.assign(a, {name: t('Registrar respuesta'), command: 'printf "HTTP %s\\n" "$CUYMAN_PREVIOUS_STATUS"'})
      Object.assign(b, {
        name: t('Registrar incidencia'),
        command: 'printf "' + t('Fallo HTTP') + ' %s\\n" "$CUYMAN_PREVIOUS_STATUS" >&2'
      })
      start.success = a.id
      start.error = b.id
      nodes.push(a, b)
    }
    return {
      id: uid(),
      name: example ? t('Monitor de API') : t('Nuevo flujo'),
      entry: start.id,
      nodes,
      zone: status.zone,
      timeout: 30,
      enabled: false,
      cron: '*/15 * * * *',
      mac: status.mac !== false
    }
  }
  const drafts = draftStore('flow', notify)
  let changes,
    base,
    stored = true
  function choices() {
    const list = new Map(saved.map(f => [f.id, f]))
    const pending = new Set()
    for (const {flow} of drafts.list()) {
      if (!flow?.nodes?.length) continue
      pending.add(flow.id)
      list.set(flow.id, flow)
    }
    if (current) list.set(current.id, current)
    return Array.from(list.values(), f => ({...f, draft: pending.has(f.id)}))
  }
  function syncControls() {
    $('#wfUndo').disabled = !changes.undo
    $('#wfRedo').disabled = !changes.redo
    $('#wfDirty').hidden = !dirty
    $('#wfDirty').textContent = stored ? t('Borrador') : t('Sin guardar')
    $('#wfDiscard').hidden = !dirty
    if ($('#wfName').value !== current.name) $('#wfName').value = current.name
    $('#wfPick').innerHTML = joinHtml(
      choices().map(f => option(f.id, (f.draft ? '• ' : '') + (f.name || t('Sin nombre')), current.id))
    )
  }
  function updateDraft() {
    dirty = JSON.stringify(current) !== base
    if (dirty) stored = drafts.put(current.id, {flow: current, selected})
    else {
      stored = true
      drafts.remove(current.id)
    }
    syncControls()
  }
  function load(flow, restore = true) {
    testing?.abort()
    if (flow.id !== current?.id) closeFlowLoad()
    samples.clear()
    tried = []
    const draft = restore && drafts.list().find(d => d.flow?.id === flow.id)
    const original = saved.find(f => f.id === flow.id)
    base = JSON.stringify(original ?? (draft ? null : flow))
    current = structuredClone(draft?.flow ?? flow)
    selected = node(draft?.selected)?.id ?? current.entry
    link = null
    stored = true
    dirty = !!draft
    changes = journal(original ?? current, original?.entry ?? selected)
    if (draft) changes.record(current, selected)
    render()
    redrawFlowLoad()
    if (draft) notify(t('Borrador local recuperado. Guardar aplicará los cambios al flujo.'))
  }
  // Las solicitudes vinculadas y su entorno se toman de lo que hay guardado en este momento.
  function refreshRequests() {
    if (!syncRequests(current, db)) return
    mark()
    draw()
    inspector()
  }
  // Solicitudes que cambiaron en la colección mientras el flujo conserva la copia anterior.
  function showOutdated() {
    const steps = outdatedSteps(current, db)
    $('#wfSync').hidden = !steps.length
    $('#wfSync').innerHTML = html`${icon('sync')}${t('Traer cambios ({n})', {n: steps.length})}`
    return steps
  }
  function updateRequests() {
    const steps = outdatedSteps(current, db)
    for (const n of steps) samples.delete(n.id)
    refreshRequests()
    notify(
      t('Actualizado: {names}.', {names: steps.map(n => n.name).join(', ')}) +
        (current.enabled ? ' ' + t('Guarda el flujo para que el horario use los cambios.') : '')
    )
  }
  // Abre un flujo que todavía no se ha guardado.
  function openDraft(flow) {
    activate()
    switchTo(flow)
    if (current?.id !== flow.id) return false
    base = null
    updateDraft()
    viewport.fit()
    return true
  }
  // Copia lo que hay en pantalla, también lo que no se ha guardado. Sin horario: si no, cada tarea se haría dos veces.
  function duplicate() {
    const copy = structuredClone(current)
    // La copia de una copia es «Pagos (copia) (2)».
    const suffix = t('{name} (copia)', {name: ''})
    const at = current.name.lastIndexOf(suffix)
    const original =
      at > 0 && /^( \(\d+\))?$/.test(current.name.slice(at + suffix.length)) ? current.name.slice(0, at) : current.name
    const names = choices().map(f => f.name)
    Object.assign(copy, {id: uid(), name: freeName(original.slice(0, 80) + suffix, names), enabled: false})
    const scheduled = current.enabled
    if (!openDraft(copy)) return
    $('#wfName').select()
    notify(
      t('Copia creada. Cámbiale el nombre y pulsa Guardar.') +
        (scheduled ? ' ' + t('Su horario está desactivado.') : '')
    )
  }
  function mark(key) {
    changes.record(current, selected, key)
    updateDraft()
  }
  function travel(direction) {
    const state = changes.move(direction)
    if (!state) return
    testing?.abort()
    samples.clear()
    current = state.flow
    selected = node(state.selection)?.id ?? current.entry
    link = null
    updateDraft()
    draw()
    inspector()
    refresh()
    viewport.focus(node(selected))
  }
  document.addEventListener('keydown', e => {
    if (root.hidden || $('#modal').open || e.altKey) return
    if (!e.metaKey && !e.ctrlKey) {
      if (!['Delete', 'Backspace'].includes(e.key) || e.shiftKey) return
      // En los campos borra texto, y en el panel o el historial no se está eligiendo nada del canvas.
      if (e.target.closest('input,textarea,select,[contenteditable],#wfEdit,.wfBar,.wfHistory,.loadDock')) return
      e.preventDefault()
      // Mantener la tecla pulsada no debe vaciar el flujo.
      if (!e.repeat) removeSelection()
      return
    }
    if (e.key.toLowerCase() === 's') {
      e.preventDefault()
      if (!$('#wfSave').disabled) save(false)
      return
    }
    if (e.target.closest('input,textarea,[contenteditable]')) return
    const k = e.key.toLowerCase()
    if (k === 'z' || k === 'y') {
      e.preventDefault()
      travel(k === 'y' || e.shiftKey ? 1 : -1)
    }
  })
  function discard() {
    drafts.remove(current.id)
    load(saved.find(f => f.id === current.id) ?? saved[0] ?? create(false), false)
  }
  function switchTo(flow) {
    if (dirty && !stored)
      dialog(
        t('Descartar cambios'),
        html`<p>${t('No se pudo guardar el borrador. Se perderán los cambios.')}</p>`,
        t('Descartar'),
        () => load(flow)
      )
    else load(flow)
  }
  function activate() {
    $('#work').hidden = true
    root.hidden = false
    document.body.classList.add('flowMode')
    $('#showFlows').classList.add('chosen')
    $('#showHttp').classList.remove('chosen')
  }
  async function open() {
    try {
      apply(await api('list'), true)
      activate()
      if (!current) load(drafts.list()[0]?.flow ?? saved[0] ?? create(true))
      else {
        refresh()
        // En Solicitudes pudo cambiar alguna de las que usa el flujo.
        draw()
        if (node(selected)?.request) inspector()
      }
    } catch (e) {
      notify(e.message)
    }
  }
  $('#showFlows').onclick = $('#flowActivity').onclick = open
  $('#showHttp').onclick = () => {
    $('#work').hidden = false
    root.hidden = true
    document.body.classList.remove('flowMode')
    $('#showFlows').classList.remove('chosen')
    $('#showHttp').classList.add('chosen')
  }
  function render() {
    viewport?.destroy()
    root.innerHTML = html`<div class="wfBar">
      <select id="wfPick" aria-label="${t('Flujo')}">${joinHtml([...saved.filter(f => f.id !== current.id), current].map(f => option(f.id, f.name, current.id)))}</select>
      ${button('wfNew', 'plus', t('Nuevo'), '')}<button id="wfClone" title="${t('Duplicar flujo')}" aria-label="${t('Duplicar flujo')}">${icon('copy')}<span>${t('Duplicar')}</span></button><span class="divider"></span>
      <input id="wfName" aria-label="${t('Nombre del flujo')}" value="${current.name}" maxlength="100"><b id="wfDirty" hidden></b>
      <button id="wfDiscard" hidden title="${t('Descartar borrador')}" aria-label="${t('Descartar borrador')}">${icon('close', 14)}</button>
      <div class="wfUndo"><button id="wfUndo" title="${t('Deshacer (⌘Z)')}" aria-label="${t('Deshacer')}">${icon('undo')}</button>
      <button id="wfRedo" title="${t('Rehacer (⇧⌘Z)')}" aria-label="${t('Rehacer')}">${icon('redo')}</button></div>
      <span class="grow"></span>${button('wfDelete', 'trash', '', 'square')}<button id="wfShare" class="outline" title="${t('Compartir flujo')}" aria-label="${t('Compartir flujo')}">${icon('share')}<span>${t('Compartir')}</span></button>${button('wfCron', 'clock', t('Programar'))}
      ${button('wfSave', 'save', t('Guardar'))}${button('wfRun', 'send', t('Ejecutar'), 'primary')}</div>
      <div id="wfInfo"></div>
      <div class="wfMain">
        <div class="wfPane">
          <div class="wfTools">${button('wfRequests', 'folder', t('Solicitudes'))}<button id="wfSync" class="outline wfStale" title="${t('Actualizar los pasos con lo guardado en tus colecciones')}" hidden></button>${button('wfHttp', 'plus', 'HTTP')}${button('wfBash', 'plus', 'Bash')}${button('wfCondition', 'plus', t('Condición'))}${button('wfParallel', 'plus', t('Paralelo'))}
            ${button('wfGuides', 'layers', t('Ejemplos'), '')}${button('wfDoctor', 'pulse', t('Doctor'))}${button('wfDebug', 'code', t('Depurar'))}${button('wfLoad', 'sliders', t('Carga'))}
            <span id="wfHint"></span><span class="grow"></span>${button('wfArrange', 'layers', t('Ordenar'), '')}
            <div id="wfView" role="group" aria-label="${t('Vista del canvas')}"></div></div>
          <div id="wfScroll"><div id="wfCanvas"></div></div>
          <section id="wfLoadDock" class="loadDock" aria-label="${t('Prueba de carga en el canvas')}" hidden></section>
        </div>
        <section id="wfEdit"></section>
      </div>
      <div class="wfHistory"><div><strong>${t('Historial de ejecución')}</strong> <small id="wfCount"></small>
        <span class="grow"></span><span>${t('Selecciona una fila para ver las respuestas')}</span>
        <button id="wfReport" title="${t('Exportar la última ejecución para que la revise un agente')}">${icon('report', 14)}${t('Exportar .md')}</button>
        <button id="wfClear" title="${t('Borrar historial')}">${icon('trash', 14)}${t('Borrar')}</button>
        <button id="wfRetryBranches" hidden>${t('↻ Ramas fallidas')}</button><button id="wfRetry" hidden></button></div>
        <div id="wfEvents"></div></div>`
    $('#wfPick').onchange = e => {
      const match =
        drafts.list().find(d => d.flow.id === e.target.value)?.flow ?? saved.find(f => f.id === e.target.value)
      e.target.value = current.id
      if (match) switchTo(match)
    }
    $('#wfUndo').onclick = () => travel(-1)
    $('#wfRedo').onclick = () => travel(1)
    $('#wfDiscard').onclick = () =>
      dialog(
        t('Descartar borrador'),
        html`<p>${t('Se descartarán los cambios locales de este flujo.')}</p>`,
        t('Descartar'),
        discard
      )
    $('#wfNew').onclick = () => switchTo(create(false))
    $('#wfClone').onclick = duplicate
    $('#wfName').oninput = e => {
      current.name = e.target.value
      mark(e.target)
    }
    $('#wfShare').onclick = share
    $('#wfSave').onclick = () => save(false)
    $('#wfRetry').onclick = () => retryDialog()
    $('#wfClear').onclick = clearHistory
    $('#wfReport').onclick = exportLast
    $('#wfSync').onclick = updateRequests
    $('#wfRetryBranches').onclick = () => retryBranches()
    $('#wfRun').onclick = () => (status.running.includes(current.id) ? command('stop') : save(true))
    $('#wfLoad').onclick = () => {
      refreshRequests()
      const flow = structuredClone(current)
      if (!validateSteps(flow, true)) return
      flowLoadDialog({
        dialog,
        flow,
        esc,
        download,
        canvas: {
          dock: () => $('#wfLoadDock'),
          onReport: report => {
            live = new Map(report.services.map(s => [s.id, s]))
            paintLoad()
          },
          onClear: () => {
            live = undefined
            paintLoad()
          }
        }
      })
    }
    $('#wfDoctor').onclick = () => {
      refreshRequests()
      const rows = checkup(current, db)
      dialog(
        t('Doctor') + ' · ' + current.name,
        html`${doctorView(
          rows.map(({node: n, issues}) => ({name: n.name, issues})),
          t('Todo listo para ejecutar. Las variables tienen valor o las guarda un paso anterior.')
        )}<p class="muted">${t('Revisa la configuración sin enviar nada. Después de ejecutar, abre un paso en el historial para ver el diagnóstico de su llamada.')}</p>`
      )
    }
    $('#wfDebug').onclick = () => {
      if (status.running.includes(current.id)) return notify(t('Espera a que finalice la ejecución en curso.'))
      refreshRequests()
      debugDialog({dialog, flow: structuredClone(current), points: points(), redraw: draw})
    }
    $('#wfCron').onclick = cron
    $('#wfDelete').title = t('Eliminar flujo')
    $('#wfDelete').onclick = () =>
      dialog(
        t('Eliminar flujo'),
        html`<p>${t('Se eliminará este flujo y se detendrá su programación.')}</p>`,
        t('Eliminar'),
        () => {
          command('delete')
        }
      )
    $('#wfRequests').onclick = () => pickRequests()
    $('#wfHttp').onclick = () => add('http')
    $('#wfBash').onclick = () => add('bash')
    $('#wfCondition').onclick = () => {
      const from = node(selected)
      dialog(
        t('Añadir condición'),
        html`<p>${t('Después de {name}. Se conservará el destino de la ruta actual.', {name: from.name})}</p>
        <div class="wfGuideList">
        <button type="button" data-condition="route"><b>${t('Decidir por código o JSON')}</b><span>${t('Insertar en la primera salida y elegir entre Sí y No.')}</span></button>
        ${from.type === 'http' ? html`<button type="button" data-condition="refresh"><b>${t('Renovar token en 401')}</b><span>${t('Configurar el servicio de renovación en la salida de error.')}</span></button><button type="button" data-condition="retry"><b>${t('Reintentar tras un error')}</b><span>${t('Esperar ante un 429, error del servidor o tiempo agotado.')}</span></button>` : ''}</div>`
      )
      document.querySelectorAll('[data-condition]').forEach(
        b =>
          (b.onclick = () => {
            $('#modal').close()
            const mode = b.dataset.condition
            insertCondition(from, mode === 'route' ? Object.keys(routes(from))[0] : 'error', mode)
          })
      )
    }
    $('#wfParallel').onclick = () => {
      const from = node(selected)
      if (from.type !== 'parallel') return insertParallel(from, 'success')
      dialog(
        t('Anidar un paralelo'),
        html`<p>${t('Elige la rama que quieres dividir en paralelo. Sus pasos actuales quedarán en la primera rama interna.')}</p>
        <div class="wfGuideList">${Object.entries(routes(from)).map(
          ([key, id]) =>
            html`<button type="button" data-nest-key="${key}">${t('Rama {key}', {key})} · ${node(id)?.name || t('Sin destino')}</button>`
        )}</div>`
      )
      document.querySelectorAll('[data-nest-key]').forEach(
        b =>
          (b.onclick = () => {
            $('#modal').close()
            nested(from, b.dataset.nestKey)
          })
      )
    }
    $('#wfGuides').onclick = () => {
      dialog(
        t('Ejemplos de flujos'),
        html`<p>${t('Abre una copia editable y pulsa Ejecutar. Usan la API local, sin credenciales ni cron.')}</p>
        <div class="wfGuideList">${guides.map(([id, name, text]) => html`<button type="button" data-guide="${id}"><b>${name}</b><span>${text}</span></button>`)}</div>`
      )
      document.querySelectorAll('[data-guide]').forEach(
        b =>
          (b.onclick = () => {
            const flow = guideFlow(make, create(false), b.dataset.guide, location.origin)
            $('#modal').close()
            openDraft(flow)
          })
      )
    }
    $('#wfArrange').onclick = arrange
    viewport = flowView(root, () => current.nodes, icon)
    syncControls()
    draw()
    inspector()
    refresh()
  }
  async function command(action, extra = {}) {
    try {
      const data = await api(action, {id: current.id, ...extra})
      apply(data)
      if (action === 'delete') {
        drafts.remove(current.id)
        load(saved[0] ?? create(false))
      }
    } catch (e) {
      notify(e.message)
    }
  }
  async function commit(run) {
    try {
      const snapshot = JSON.stringify(current),
        id = current.id
      const data = await api('save', {flow: current})
      apply(data)
      if (current.id !== id) return
      base = snapshot
      changes.separate()
      updateDraft()
      if (run) await command('run')
      else notify(current.enabled ? t('Programación guardada') : t('Flujo guardado'))
    } catch (e) {
      notify(e.message)
    }
  }
  function validateSteps(flow, requireInputs) {
    const plan = dependencies(flow)
    for (const n of flow.nodes) {
      try {
        loopConcurrency(n.forEach)
        retryPolicy(n.forEach ?? undefined)
        if (n.type === 'parallel') {
          retryPolicy(n)
          for (const policy of Object.values(n.retryOverrides ?? {})) retryPolicy(policy)
        }
      } catch (e) {
        selected = n.id
        draw()
        inspector()
        $('.wfLoop input:invalid')?.focus()
        return notify(n.name + ' · ' + e.message)
      }
      const {needs, missing} = plan.get(n.id)
      if (n.bindings)
        n.bindings = Object.fromEntries(needs.filter(i => i.binding && !i.automatic).map(i => [i.key, i.binding]))
      if (requireInputs && missing.length) {
        selected = n.id
        draw()
        inspector()
        viewport.showPanel()
        viewport.focus(node(selected))
        $('#wfVars').scrollIntoView({block: 'nearest'})
        return notify(n.name + ' · ' + t('Faltan variables: {keys}', {keys: missing.map(m => m.key).join(', ')}))
      }
    }
    return true
  }
  function save(run) {
    refreshRequests()
    if (!validateSteps(current, run || current.enabled)) return
    const shell = current.nodes.filter(n => n.type === 'bash')
    if ((run || current.enabled) && shell.length) {
      dialog(
        run ? t('Ejecutar flujo') : t('Activar programación'),
        html`<p>${t('Bash se ejecutará con tu usuario en esta Mac. Revisa los comandos de todas las ramas antes de continuar.')}</p>
        ${shell.map(n => html`<div><b>${n.name}${n.forEach ? html` · ${modeLabel(n.forEach.concurrency)}` : ''}</b><pre class="wfPreview">${n.command}</pre></div>`)}
        <p>${current.enabled ? html`${t('Cron activo')} · ${current.cron} · ${current.zone}` : t('Ejecución manual')}</p>`,
        run ? t('Guardar y ejecutar') : t('Guardar y activar'),
        () => {
          commit(run)
        }
      )
    } else commit(run)
  }
  async function runFrom({id}) {
    refreshRequests()
    const n = node(id)
    const ids = downstream(current, n.id)
    const payload = {
      id: current.id,
      flow: structuredClone(current),
      start: n.id,
      changes: tried.length ? tried : undefined,
      samples: [...samples]
        .filter(([id]) => !ids.has(id))
        .map(([id, s]) => ({id, time: s.time, status: s.status, jsonText: s.jsonText}))
    }
    try {
      const {sources} = await api('previewFrom', payload)
      if (current.id !== payload.id || selected !== n.id || $('#modal').open) return
      const steps = payload.flow.nodes.filter(p => ids.has(p.id))
      dialog(
        t('Ejecutar desde «{name}»', {name: n.name}),
        html`<p>${t('Se ejecutará este paso y se seguirá su ruta de éxito o error. La programación y el flujo guardado permanecerán intactos.')}</p>
        <strong>${t('Respuestas anteriores')}</strong>
        ${sources.length ? sources.map(s => html`<p>${s.name} · ${s.test ? t('Prueba') : t('Historial')} · ${time(s.time)}</p>`) : html`<p>${t('No se necesitan respuestas previas.')}</p>`}
        <strong>${t('Pasos posibles · {n}', {n: steps.length})}</strong>
        ${steps.map(s => html`<div>${s.name}${s.forEach ? ' · ' + t('Por cada elemento') : ''}<pre class="wfPreview">${s.type === 'bash' ? s.command : s.url ? s.method + ' ' + s.url : controlHint(s)}</pre></div>`)}
        ${steps.some(s => s.type === 'bash') ? html`<p>${t('Bash se ejecutará con los permisos de tu usuario. Revisa los comandos.')}</p>` : ''}`,
        t('Ejecutar desde aquí'),
        () => {
          command('runFrom', {...payload, expectedSources: sources})
        }
      )
    } catch (e) {
      notify(
        [translateMessage('Acción inválida.'), 'Acción inválida.'].includes(e.message)
          ? t('Actualiza el agente de CuyMan con cuyman background install.')
          : e.message
      )
    }
  }

  function restartWarning() {
    const warnings = []
    if (testing || (!status.background && status.running.length))
      warnings.push(t('Se interrumpirá la ejecución local.'))
    if (dirty && !stored) warnings.push(t('Hay un borrador de flujo sin guardar.'))
    if (!status.background && status.pending?.some(g => g.volatile))
      warnings.push(t('Hay fallidos que solo están en memoria.'))
    return warnings.join(' ')
  }
  // Cambia el entorno del flujo abierto si está a la vista. Si no, solo se actualiza la lista de su panel.
  function useEnvironment(id) {
    if (!current) return false
    const used = !root.hidden && current.nodes.some(n => n.request)
    if (used) {
      samples.clear()
      tried = []
      if (syncRequests(current, db, id)) mark()
      draw()
    }
    inspector()
    return used
  }
  async function mockFlow({method, url, initialFailures, delay}) {
    try {
      apply(await api('list'), true)
      const [fork, a, b, join] = parallelBlock(make, 40, 185)
      a.name = t('A · Identificador local')
      Object.assign(b, {name: t('B · Servicio simulado'), method, url})
      const retries = Math.min(initialFailures, maxRetries)
      fork.retryOverrides = {B: {retries, retryDelayMs: 500}}
      const flow = {
        ...create(false),
        name: t('Probar mock · {target}', {target: method + ' ' + new URL(url).pathname}).slice(0, 100),
        mac: false,
        timeout: Math.max(30, Math.ceil(delay / 1000) + 5),
        nodes: [fork, a, b, join],
        entry: fork.id
      }
      if (openDraft(flow))
        notify(
          t(
            retries === 1
              ? 'Pulsa Ejecutar con el mock activo. La rama B admite {n} reintento.'
              : 'Pulsa Ejecutar con el mock activo. La rama B admite {n} reintentos.',
            {n: retries}
          )
        )
    } catch (e) {
      notify(e.message)
    }
  }
  async function catalog() {
    const data = await api('list')
    saved = data.flows
    return choices()
  }
  // Crea un flujo con las solicitudes de una colección o carpeta.
  async function fromCollection(collection, folder) {
    try {
      apply(await api('list'), true)
      activate()
      if (!current) load(drafts.list()[0]?.flow ?? saved[0] ?? create(true))
      pickRequests({collection, folder})
    } catch (e) {
      notify(e.message)
    }
  }
  // Los flujos guardados con su archivo para compartir. El que no se pueda exportar se omite con su motivo.
  async function shareable() {
    apply(await api('list'), true)
    const rows = [],
      failed = []
    for (const flow of structuredClone(saved))
      try {
        syncRequests(flow, db)
        rows.push({flow, document: (await api('exportFlow', {flow})).document})
      } catch (e) {
        failed.push(flow.name + ' · ' + e.message)
      }
    return {rows, failed}
  }
  // Guarda un flujo recibido. `prepare` lo completa antes de guardarlo.
  async function adopt(document, prepare) {
    const {draft} = await api('importFlow', {document})
    apply(await api('list'), true)
    prepare(draft)
    draft.name = freeName(
      draft.name,
      choices().map(f => f.name)
    )
    apply(await api('save', {flow: draft}), true)
    apply(await api('list'), true)
    if (!root.hidden && current) render()
  }
  return {
    shareable,
    adopt,
    fromCollection,
    useEnvironment,
    restartWarning,
    share,
    importFlow,
    reviewFlow,
    mockFlow,
    catalog
  }
}
