import {guides, guideFlow, parallelBlock, branchSteps, addBranch, nestBranch} from './flow-guides.js'
import {flowLoadDialog, closeFlowLoad, redrawFlowLoad, gradeLabels, gradeMarks} from './testing.js'
import {serviceGrade} from './load-plan.js'
import {debugDialog} from './tools.js'
import {journal, draftStore} from './flow-edit.js'
import {curlDialog} from './curl-import.js'
import {arrangeFlow, nodeHeight, flowView, createsCycle, dragConnection} from './flow-view.js'
import {retryEditor} from './retry-editor.js'
import {uid, methods} from './model.js'
import {
  routes,
  destinations,
  setRoute,
  dependencies,
  downstream,
  sensitive,
  pathLabel,
  loopField,
  listLabel,
  defaultLoopLimit,
  loopConcurrency,
  retryPolicy,
  maxRetries,
  maxRetryDelay
} from './flow-vars.js'
import {openResponse, previewRequest, loopControls} from './flow-json.js'

const $ = selector => document.querySelector(selector)
const states = {
  start: 'Inicio',
  recovered: 'Recuperado',
  success: 'Correcto',
  error: 'Error',
  cancelled: 'Cancelado',
  skipped: 'Omitido',
  retrying: 'Reintentando'
}
const originLabel = e =>
  e.source === 'partial'
    ? 'Desde nodo'
    : e.source === 'cron'
      ? 'Cron'
      : e.source === 'branches'
        ? 'Ramas'
        : e.source === 'retry'
          ? 'Fallidos'
          : 'Manual'
const time = date => new Date(date).toLocaleString('es-PE', {dateStyle: 'short', timeStyle: 'medium'})
const title = n => ({http: n.method, bash: 'Bash', condition: 'Condición', parallel: 'Paralelo', join: 'Unión'})[n.type]
const portName = (n, route) =>
  n.type === 'parallel'
    ? 'Rama ' + route
    : ({
        condition: n.mode === 'route' ? ['Sí', 'No'] : ['Recuperado', 'Otro / fallo']
      }[n.type] ?? ['Éxito', 'Error'])[route === 'success' ? 0 : 1]
const controlHint = n =>
  n.type === 'parallel'
    ? Object.keys(routes(n)).length +
      ' ramas · ' +
      (n.concurrency === 1 ? 'secuencial' : n.concurrency ? 'máx. ' + n.concurrency : 'todas a la vez')
    : n.type === 'join'
      ? n.policy === 'any'
        ? 'Al menos una correcta'
        : 'Todas correctas'
      : n.type === 'condition'
        ? n.mode === 'refresh'
          ? '401 → renovar y repetir'
          : (n.mode === 'retry' ? '↻ ' : '') +
            (n.rule === 'status'
              ? 'HTTP ' + n.codes
              : n.rule === 'timeout'
                ? 'Tiempo agotado'
                : n.path + ' = ' + n.equals)
        : ''
const progress = e =>
  e?.iteration
    ? (e.originalPosition ?? e.iteration) + '/' + (e.originalTotal ?? e.total)
    : e?.total === 0
      ? 'Lista vacía'
      : ''
const modeLabel = value => (value > 1 ? 'Paralelo ×' + value : 'Secuencial')

export function setupFlows({db, dialog, notify, esc, icon, environment, unpack, download}) {
  const root = $('#flows')
  const samples = new Map()
  const breakpoints = new Map()
  function points() {
    if (!breakpoints.has(current.id)) breakpoints.set(current.id, new Set())
    return breakpoints.get(current.id)
  }
  let testing, viewport, live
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
    `<option value="${esc(key)}" ${key === value ? 'selected' : ''}>${esc(label)}</option>`
  const node = id => current.nodes.find(n => n.id === id)
  const button = (id, glyph, text, cls = 'outline') =>
    `<button id="${id}" class="${cls}">${icon(glyph)}${text}</button>`
  async function api(action, extra = {}) {
    const res = await fetch('/flows', {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-CuyMan': $('meta[name=cuyman]').content},
      body: JSON.stringify({action, ...extra})
    })
    const result = await res.json()
    if (result.error) throw new Error(result.error)
    return result
  }
  function apply(data, initial = false) {
    if (data.flows) saved = data.flows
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
    if (!initial && announcements.length) {
      const text = announcements.reverse().map(description).join(' · ')
      notify(text)
    }
    const last = events.find(e => (e.slow && e.state !== 'retrying') || !e.node)
    $('#flowActivity').hidden = !last
    if (last) $('#flowActivity').textContent = description(last)
    if (!root.hidden && current) refresh()
  }
  function description(e) {
    return (
      (e.slow ? 'Servicio lento · ' + e.ms + ' ms > ' + e.threshold + ' ms' : states[e.state]) +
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
            name: 'Evaluar respuesta',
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
          ? {name: 'Tarea Bash', command: 'printf "Hola desde CuyMan\\n"', cwd: ''}
          : {
              name: 'Consultar API',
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
      Object.assign(a, {name: 'Registrar respuesta', command: 'printf "HTTP %s\\n" "$CUYMAN_PREVIOUS_STATUS"'})
      Object.assign(b, {
        name: 'Registrar incidencia',
        command: 'printf "Fallo HTTP %s\\n" "$CUYMAN_PREVIOUS_STATUS" >&2'
      })
      start.success = a.id
      start.error = b.id
      nodes.push(a, b)
    }
    return {
      id: uid(),
      name: example ? 'Monitor de API' : 'Nuevo flujo',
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
    $('#wfDirty').textContent = stored ? 'Borrador' : 'Sin guardar'
    $('#wfDiscard').hidden = !dirty
    if ($('#wfName').value !== current.name) $('#wfName').value = current.name
    $('#wfPick').innerHTML = choices()
      .map(f => option(f.id, (f.draft ? '• ' : '') + (f.name || 'Sin nombre'), current.id))
      .join('')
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
    if (draft) notify('Borrador local recuperado. Guardar aplicará los cambios al flujo.')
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
    if (root.hidden || $('#modal').open || !(e.metaKey || e.ctrlKey) || e.altKey) return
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
      dialog('Descartar cambios', '<p>No se pudo guardar el borrador. Se perderán los cambios.</p>', 'Descartar', () =>
        load(flow)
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
      else refresh()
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
  function summary(flow, missing) {
    const bash = flow.nodes.filter(n => n.type === 'bash')
    return `<div class="flowSummary"><strong>${esc(flow.name)}</strong>
      <p>${flow.nodes.filter(n => n.type === 'http').length} HTTP · ${bash.length} Bash · ${flow.nodes.length} pasos · Ejecución manual</p></div>
      ${missing.length ? `<p>Variables por completar · ${esc(missing.join(', '))}</p>` : ''}
      ${
        bash.length
          ? `<details class="sharedCommands" open><summary>Revisa los comandos Bash antes de ejecutar</summary>
        ${bash.map(n => `<pre class="wfPreview">${esc(n.name)}${n.cwd ? ' · ' + esc(n.cwd) : ''}\n${esc(n.command)}</pre>`).join('')}</details>`
          : ''
      }`
  }
  async function share() {
    try {
      const {document: pkg, missing} = await api('exportFlow', {flow: current})
      const {flow} = pkg
      const {schedule, ...manual} = pkg
      let text
      dialog(
        'Compartir flujo',
        summary(flow, missing) +
          `
        <p>Se omiten respuestas, historial y valores fijos. Revisa el JSON antes de compartirlo. Las URL, los cuerpos y los comandos pueden contener datos privados.</p>
        ${schedule ? `<label class="updateChoice"><input type="checkbox" id="wfShareSchedule">Incluir horario inactivo · ${esc(schedule.cron)} · ${esc(schedule.zone)}</label>` : ''}
        <label>Vista previa del archivo<textarea id="preview" readonly spellcheck="false"></textarea></label>
        <div class="menu"><button type="button" class="outline" id="wfCopyFlow">${icon('copy')}Copiar JSON</button>
        <button type="button" data-act="importFlow">${icon('download')}Importar flujo</button></div>`,
        'Descargar JSON',
        () => download(flow.name + '.cuyman.flow.json', text)
      )
      const copy = $('#wfCopyFlow')
      const toggle = $('#wfShareSchedule')
      function preview() {
        const data = toggle?.checked ? pkg : manual
        const pretty = JSON.stringify(data, null, 2)
        text = new Blob([pretty]).size > 2 * 1024 * 1024 ? JSON.stringify(data) : pretty
        $('#preview').value = text
        copy.innerHTML = icon('copy') + 'Copiar JSON'
      }
      if (toggle) toggle.onchange = preview
      preview()
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(text)
          copy.textContent = 'JSON copiado'
        } catch {
          $('#preview').select()
          copy.textContent = 'Usa ⌘C o Ctrl+C'
        }
      }
    } catch (e) {
      notify(e.message)
    }
  }
  function importFlow() {
    dialog(
      'Importar flujo',
      `<p>Elige un archivo .cuyman.flow.json o pega el JSON que te compartieron.</p>
      <button type="button" class="outline" id="wfFile">${icon('folder')}Elegir archivo JSON</button>
      <label>JSON del flujo<textarea id="wfPaste" rows="7" spellcheck="false"></textarea></label>`,
      'Revisar flujo',
      () => {
        let pkg
        try {
          pkg = JSON.parse($('#wfPaste').value.trim())
        } catch {
          throw new Error('Pega un JSON de flujo válido o elige un archivo.')
        }
        reviewFlow(pkg)
        return false
      }
    )
    $('#wfFile').onclick = () => $('#file').click()
  }
  async function reviewFlow(pkg) {
    try {
      const {draft, missing, hasSchedule} = await api('importFlow', {document: pkg})
      const data = await api('list')
      apply(data, true)
      const names = new Set(choices().map(f => f.name))
      const original = draft.name
      for (let i = 2; names.has(draft.name); i++) draft.name = original.slice(0, 88) + ' (' + i + ')'
      dialog(
        'Revisar flujo',
        summary(draft, missing) +
          `
        <p>Se abrirá una copia como borrador. Revisa los destinos y comandos antes de pulsar Ejecutar.</p>
        ${hasSchedule ? `<p>Horario incluido · ${esc(draft.cron)} · ${esc(draft.zone)}. Solo se activará si lo eliges en Programar y guardas.</p>` : ''}
        <details><summary>Configuración de los pasos</summary>
        <textarea readonly id="preview" aria-label="Configuración del flujo"></textarea></details>`,
        'Abrir como borrador',
        () => {
          if (dirty && !stored) throw new Error('Guarda primero el flujo actual. No hay espacio para su borrador.')
          if (!drafts.put(draft.id, {flow: draft, selected: draft.entry})) return false
          activate()
          load(draft, false)
          base = null
          dirty = true
          syncControls()
          viewport.fit()
          setTimeout(() => notify('Borrador importado para ejecución manual.'), 0)
        }
      )
      $('#preview').value = JSON.stringify(draft.nodes, null, 2)
    } catch (e) {
      notify(e.message)
    }
  }
  function render() {
    viewport?.destroy()
    root.innerHTML = `<div class="wfBar">
      <select id="wfPick" aria-label="Flujo">${[...saved.filter(f => f.id !== current.id), current].map(f => option(f.id, f.name, current.id)).join('')}</select>
      ${button('wfNew', 'plus', 'Nuevo', '')}<span class="divider"></span>
      <input id="wfName" aria-label="Nombre del flujo" value="${esc(current.name)}" maxlength="100"><b id="wfDirty" hidden></b>
      <button id="wfDiscard" hidden title="Descartar borrador" aria-label="Descartar borrador">${icon('close', 14)}</button>
      <div class="wfUndo"><button id="wfUndo" title="Deshacer (⌘Z)" aria-label="Deshacer">${icon('undo')}</button>
      <button id="wfRedo" title="Rehacer (⇧⌘Z)" aria-label="Rehacer">${icon('redo')}</button></div>
      <span class="grow"></span>${button('wfDelete', 'trash', '', 'square')}<button id="wfShare" class="outline" title="Compartir flujo" aria-label="Compartir flujo">${icon('share')}<span>Compartir</span></button>${button('wfCron', 'clock', 'Programar')}
      ${button('wfSave', 'save', 'Guardar')}${button('wfRun', 'send', 'Ejecutar', 'primary')}</div>
      <div id="wfInfo"></div>
      <div class="wfMain">
        <div class="wfPane">
          <div class="wfTools">${button('wfHttp', 'plus', 'HTTP')}${button('wfBash', 'plus', 'Bash')}${button('wfCondition', 'plus', 'Condición')}${button('wfParallel', 'plus', 'Paralelo')}
            ${button('wfGuides', 'layers', 'Ejemplos', '')}${button('wfDebug', 'code', 'Depurar')}${button('wfLoad', 'sliders', 'Carga')}
            <span id="wfHint"></span><span class="grow"></span>${button('wfArrange', 'layers', 'Ordenar', '')}
            <div id="wfView" role="group" aria-label="Vista del canvas"></div></div>
          <div id="wfScroll"><div id="wfCanvas"></div></div>
          <section id="wfLoadDock" class="loadDock" aria-label="Prueba de carga en el canvas" hidden></section>
        </div>
        <section id="wfEdit"></section>
      </div>
      <div class="wfHistory"><div><strong>Historial de ejecución</strong> <small id="wfCount"></small>
        <span class="grow"></span><span>Selecciona un paso para ver los detalles</span>
        <button id="wfRetryBranches" hidden>↻ Ramas fallidas</button><button id="wfRetry" hidden></button></div>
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
      dialog('Descartar borrador', '<p>Se descartarán los cambios locales de este flujo.</p>', 'Descartar', discard)
    $('#wfNew').onclick = () => switchTo(create(false))
    $('#wfName').oninput = e => {
      current.name = e.target.value
      mark(e.target)
    }
    $('#wfShare').onclick = share
    $('#wfSave').onclick = () => save(false)
    $('#wfRetry').onclick = () => retryDialog()
    $('#wfRetryBranches').onclick = () => retryBranches()
    $('#wfRun').onclick = () => (status.running.includes(current.id) ? command('stop') : save(true))
    $('#wfLoad').onclick = () => {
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
    $('#wfDebug').onclick = () => {
      if (status.running.includes(current.id)) return notify('Espera a que finalice la ejecución en curso.')
      debugDialog({dialog, flow: structuredClone(current), points: points(), redraw: draw})
    }
    $('#wfCron').onclick = cron
    $('#wfDelete').title = 'Eliminar flujo'
    $('#wfDelete').onclick = () =>
      dialog('Eliminar flujo', '<p>Se eliminará este flujo y se detendrá su programación.</p>', 'Eliminar', () => {
        command('delete')
      })
    $('#wfHttp').onclick = () => add('http')
    $('#wfBash').onclick = () => add('bash')
    $('#wfCondition').onclick = () => {
      const from = node(selected)
      dialog(
        'Añadir condición',
        `<p>Después de ${esc(from.name)}. Se conservará el destino de la ruta actual.</p>
        <div class="wfGuideList">
        <button type="button" data-condition="route"><b>Decidir por código o JSON</b><span>Insertar en la primera salida y elegir entre Sí y No.</span></button>
        ${from.type === 'http' ? '<button type="button" data-condition="refresh"><b>Renovar token en 401</b><span>Configurar el servicio de renovación en la salida de error.</span></button><button type="button" data-condition="retry"><b>Reintentar tras un error</b><span>Esperar ante un 429, error del servidor o tiempo agotado.</span></button>' : ''}</div>`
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
        'Anidar un paralelo',
        `<p>Elige la rama que quieres dividir en paralelo. Sus pasos actuales quedarán en la primera rama interna.</p>
        <div class="wfGuideList">${Object.entries(routes(from))
          .map(
            ([key, id]) =>
              `<button type="button" data-nest-key="${key}">Rama ${key} · ${esc(node(id)?.name || 'Sin destino')}</button>`
          )
          .join('')}</div>`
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
        'Ejemplos de flujos',
        `<p>Abre una copia editable y pulsa Ejecutar. Usan la API local, sin credenciales ni cron.</p>
        <div class="wfGuideList">${guides.map(([id, name, text]) => `<button type="button" data-guide="${id}"><b>${esc(name)}</b><span>${esc(text)}</span></button>`).join('')}</div>`
      )
      document.querySelectorAll('[data-guide]').forEach(
        b =>
          (b.onclick = () => {
            const flow = guideFlow(make, create(false), b.dataset.guide, location.origin)
            $('#modal').close()
            switchTo(flow)
            if (current.id === flow.id) {
              base = null
              updateDraft()
              viewport.fit()
            }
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
      else notify(current.enabled ? 'Programación guardada' : 'Flujo guardado')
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
        return notify(n.name + ' · Faltan variables: ' + missing.map(m => m.key).join(', '))
      }
    }
    return true
  }
  function save(run) {
    if (!validateSteps(current, run || current.enabled)) return
    const shell = current.nodes.filter(n => n.type === 'bash')
    if ((run || current.enabled) && shell.length) {
      dialog(
        run ? 'Ejecutar flujo' : 'Activar programación',
        `<p>Bash se ejecutará con tu usuario en esta Mac. Revisa los comandos de todas las ramas antes de continuar.</p>
        ${shell.map(n => `<div><b>${esc(n.name)}${n.forEach ? ' · ' + modeLabel(n.forEach.concurrency) : ''}</b><pre class="wfPreview">${esc(n.command)}</pre></div>`).join('')}
        <p>${current.enabled ? 'Cron activo · ' + esc(current.cron) + ' · ' + esc(current.zone) : 'Ejecución manual'}</p>`,
        run ? 'Guardar y ejecutar' : 'Guardar y activar',
        () => {
          commit(run)
        }
      )
    } else commit(run)
  }
  async function runFrom(n) {
    const ids = downstream(current, n.id)
    const payload = {
      id: current.id,
      flow: structuredClone(current),
      start: n.id,
      samples: [...samples]
        .filter(([id]) => !ids.has(id))
        .map(([id, s]) => ({id, time: s.time, status: s.status, jsonText: s.jsonText}))
    }
    try {
      const {sources} = await api('previewFrom', payload)
      if (current.id !== payload.id || selected !== n.id || $('#modal').open) return
      const steps = payload.flow.nodes.filter(p => ids.has(p.id))
      dialog(
        'Ejecutar desde «' + n.name + '»',
        `<p>Se ejecutará este paso y se seguirá su ruta de éxito o error. La programación y el flujo guardado permanecerán intactos.</p>
        <strong>Respuestas anteriores</strong>
        ${sources.length ? sources.map(s => `<p>${esc(s.name)} · ${s.test ? 'Prueba' : 'Historial'} · ${esc(time(s.time))}</p>`).join('') : '<p>No se necesitan respuestas previas.</p>'}
        <strong>Pasos posibles · ${steps.length}</strong>
        ${steps.map(s => `<div>${esc(s.name)}${s.forEach ? ' · Por cada elemento' : ''}<pre class="wfPreview">${esc(s.type === 'bash' ? s.command : s.url ? s.method + ' ' + s.url : controlHint(s))}</pre></div>`).join('')}
        ${steps.some(s => s.type === 'bash') ? '<p>Bash se ejecutará con los permisos de tu usuario. Revisa los comandos.</p>' : ''}`,
        'Ejecutar desde aquí',
        () => {
          command('runFrom', {...payload, expectedSources: sources})
        }
      )
    } catch (e) {
      notify(
        e.message === 'Acción inválida.' ? 'Actualiza el agente de CuyMan con cuyman background install.' : e.message
      )
    }
  }
  function insertCondition(from, route, mode, point) {
    const n = make(
      'condition',
      point ? Math.round(point.x) : from.x + 315,
      point ? Math.round(point.y - 78) : from.y + (route === 'error' ? 185 : 0)
    )
    n.mode = mode
    if (mode === 'route') n.success = routes(from)[route]
    else {
      n.error = from.error
      n.success = from.success
      n.name = mode === 'refresh' ? 'Renovar sesión' : 'Reintentar servicio'
      n.codes = '500-599'
    }
    avoidOverlap(n)
    setRoute(from, route, n.id)
    current.nodes.push(n)
    selected = n.id
    link = null
    mark()
    draw()
    inspector()
    viewport.showPanel()
    viewport.focus(n)
  }
  function dropStep(source, route, point) {
    link = null
    draw()
    const name = portName(source, route)
    const existing = node(routes(source)[route])
    dialog(
      'Conectar un paso',
      `<p>${esc(source.name)} · ${name}${existing ? ' · Reemplazará la conexión a ' + esc(existing.name) : ''}</p>
      <div class="menu"><button id="wfDropHttp" type="button" class="outline">${icon('code')}Servicio HTTP</button>
      <button id="wfDropBash" type="button" class="outline">${icon('terminal')}Tarea Bash</button><button id="wfDropCondition" type="button" class="outline">Condición</button><button id="wfDropParallel" type="button" class="outline">Paralelo</button></div>
      <p>Cierra esta ventana para conservar el flujo actual.</p>`
    )
    $('#wfDropParallel').onclick = () => {
      $('#modal').close()
      insertParallel(source, route)
    }
    $('#wfDropCondition').onclick = () => {
      $('#modal').close()
      insertCondition(source, route, 'route', point)
    }
    for (const type of ['http', 'bash']) {
      $(type === 'http' ? '#wfDropHttp' : '#wfDropBash').onclick = () => {
        $('#modal').close()
        const n = make(type, Math.round(point.x), Math.round(point.y - 78))
        avoidOverlap(n)
        if (source.type === 'parallel') n.success = existing?.id || source.join
        setRoute(source, route, n.id)
        current.nodes.push(n)
        selected = n.id
        mark()
        draw()
        inspector()
        viewport.showPanel()
        viewport.focus(n)
      }
    }
  }
  function pasteStep(n, initial = '') {
    curlDialog({
      dialog,
      initial,
      flow: true,
      accept(r) {
        if (r.parts.length) throw new Error('Importa los formularios en Solicitudes para elegir los archivos.')
        if (r.auth.type === 'bearer' && /^{{[^{}]+}}$/.test(r.auth.secret)) {
          r.headers.push({key: 'Authorization', value: 'Bearer ' + r.auth.secret})
          r.auth.type = 'none'
        }
        if (r.auth.type !== 'none' || r.headers.some(h => sensitive.test(h.key) && !h.value.includes('{{'))) {
          throw new Error('Para un flujo, usa una variable como {{token}} en lugar de una credencial directa.')
        }
        const headers = Object.fromEntries(r.headers.map(h => [h.key, h.value]))
        if (r.format === 'JSON' && !r.headers.some(h => h.key.toLowerCase() === 'content-type'))
          headers['Content-Type'] = 'application/json'
        Object.assign(n, {method: r.method, url: r.url, headers: JSON.stringify(headers, null, 2), body: r.body})
        samples.delete(n.id)
        mark()
        draw()
        inspector()
      }
    })
  }
  function cron() {
    dialog(
      'Programar con cron',
      `<label class="wfCheck"><input type="checkbox" id="cronOn" ${current.enabled ? 'checked' : ''}>Activar horario</label>
      <label>Expresión cron<input id="cronExpr" value="${esc(current.cron)}" required></label>
      <p>Minuto · Hora · Día del mes · Mes · Día de la semana</p>
      <div class="menu">${[
        ['*/5 * * * *', 'Cada 5 min'],
        ['0 * * * *', 'Cada hora'],
        ['0 9 * * 1-5', 'Lun–vie 9:00']
      ]
        .map(([v, t]) => `<button type="button" class="outline" data-cron="${v}">${t}</button>`)
        .join('')}</div>
      <label>Zona horaria<input id="cronZone" value="${esc(current.zone)}" required></label>
      <label>Tiempo máximo por paso en segundos (HTTP hasta 120)<input type="number" min="1" max="3600" required id="cronTimeout" value="${current.timeout}"></label>
      <label class="wfCheck"><input type="checkbox" id="cronMac" ${current.mac ? 'checked' : ''} ${status.mac ? '' : 'disabled'}>Notificaciones de macOS</label>
      <p>${status.background ? 'Segundo plano activo. El cron funciona con CuyMan cerrado mientras tu sesión esté abierta y la Mac despierta.' : 'Mantén activo el servidor.' + (status.mac ? ' Para los puertos 4177 y 4178 puedes instalar el agente con cuyman background install.' : '')}</p>
      <p>Guarda el flujo para aplicar los cambios. Se omiten ejecuciones simultáneas del mismo flujo.</p>`,
      'Aplicar',
      () => {
        Object.assign(current, {
          enabled: $('#cronOn').checked,
          cron: $('#cronExpr').value.trim(),
          zone: $('#cronZone').value.trim(),
          timeout: $('#cronTimeout').valueAsNumber,
          mac: $('#cronMac').checked
        })
        mark()
        refresh()
      }
    )
    document.querySelectorAll('[data-cron]').forEach(
      b =>
        (b.onclick = () => {
          $('#cronExpr').value = b.dataset.cron
          $('#cronOn').checked = true
        })
    )
  }
  function avoidOverlap(n) {
    const column = current.nodes.filter(t => Math.abs(t.x - n.x) < 230).sort((a, b) => a.y - b.y)
    for (const t of column)
      if (t.y < n.y + nodeHeight(n) + 4 && n.y < t.y + nodeHeight(t) + 4) n.y = t.y + nodeHeight(t) + 18
  }
  function add(type) {
    const from = node(selected)
    if (from.type === 'parallel') return appendBranch(from, type)
    const n = make(type, from.x + 300, from.y)
    if (node(from.success)?.type === 'join') {
      n.success = from.success
      from.success = n.id
    } else if (!from.success) from.success = n.id
    else if (!from.error) {
      from.error = n.id
      n.y += 170
    }
    avoidOverlap(n)
    current.nodes.push(n)
    selected = n.id
    link = null
    mark()
    draw()
    inspector()
    viewport.focus(node(selected))
  }
  function arrange() {
    arrangeFlow(current)
    mark()
    draw()
    viewport.fit()
  }
  function editBlock(fork) {
    selected = fork.id
    link = null
    arrange()
    inspector()
    viewport.showPanel()
  }
  function capacity(count) {
    if (current.nodes.length + count <= 60) return true
    notify('Cada flujo admite hasta 60 pasos. Para esta acción necesitas ' + count + ' más.')
    return false
  }
  function insertParallel(from, route) {
    if (!capacity(4)) return
    const block = parallelBlock(make, from.x + 315, from.y)
    block[3].success = routes(from)[route]
    setRoute(from, route, block[0].id)
    current.nodes.push(...block)
    editBlock(block[0])
  }
  function appendBranch(fork, type) {
    if (!capacity(1)) return
    addBranch(current, fork, make, type)
    editBlock(fork)
  }
  function nested(fork, key) {
    if (!capacity(3)) return
    try {
      editBlock(nestBranch(current, fork, key, make))
    } catch (e) {
      notify(e.message)
    }
  }
  function removeBranch(fork, key) {
    if (Object.keys(routes(fork)).length <= 2) return
    const steps = branchSteps(current, fork, key)
    const names = steps ? [...steps].map(n => esc(n.name)).join(', ') : ''
    dialog(
      'Quitar rama ' + key,
      names
        ? `<p>Se quitarán estos pasos del borrador.</p><p>${names}</p><p>Revisa las condiciones y variables que dependan de esta rama. Puedes deshacer el cambio.</p>`
        : '<p>Se quitará solo el puerto. Los pasos sin conexión quedarán en el canvas para que puedas reconectarlos.</p>',
      'Quitar rama',
      () => {
        fork.branches = {...routes(fork)}
        delete fork.branches[key]
        if (fork.retryOverrides) delete fork.retryOverrides[key]
        if (fork.concurrency > Object.keys(fork.branches).length) fork.concurrency = Object.keys(fork.branches).length
        if (steps) {
          for (const s of steps) samples.delete(s.id)
          current.nodes = current.nodes.filter(n => !steps.has(n))
        }
        editBlock(fork)
      }
    )
  }
  function connect(source, route, id) {
    link = null
    if (id && createsCycle(current.nodes, source.id, id)) {
      notify('Esta conexión formaría un ciclo. Elige otro paso.')
    } else if (id && routes(source)[route] !== id) {
      setRoute(source, route, id)
      mark()
    }
    selected = source.id
    draw()
    inspector()
  }
  function createEdges() {
    const svg = $('#wfLines')
    const paths = []
    for (const n of current.nodes)
      for (const [route, id] of Object.entries(routes(n))) {
        const dest = node(id)
        if (!dest) continue
        paths.push({n, route, dest})
      }
    svg.innerHTML =
      `<defs>${['success', 'error', 'parallel'].map(s => `<marker id="wf-${s}" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path class="${s}" d="M0 0L6 3L0 6Z"/></marker>`).join('')}</defs>` +
      paths
        .map(({n, route}) =>
          n.type === 'parallel'
            ? '<path class="parallel" marker-end="url(#wf-parallel)"/>'
            : `<path class="${route}" marker-end="url(#wf-${route})"/>`
        )
        .join('')
    const lines = svg.querySelectorAll(':scope > path')
    return () =>
      paths.forEach(({n, route, dest}, i) => {
        lines[i].setAttribute('d', viewport.path(n, route, {x: dest.x - 4, y: dest.y + 78}))
      })
  }
  function draw() {
    const plan = dependencies(current)
    const canvas = $('#wfCanvas')
    const positions = []
    $('#wfHint').classList.toggle('linking', !!link)
    $('#wfHint').textContent = link
      ? 'Elige el destino o pulsa la misma salida para cancelar'
      : 'Arrastra un punto de salida hasta otro paso'
    canvas.innerHTML = '<svg id="wfLines" width="100%" height="100%"></svg>'
    const edges = createEdges()
    for (const n of current.nodes) {
      const el = document.createElement('article')
      el.className = 'wfNode' + (n.id === selected ? ' selected' : '')
      el.dataset.node = n.id
      el.dataset.kind = n.type
      const position = () => viewport.position(el, n)
      positions.push(position)
      el.innerHTML = `<div class="wfHandle"><span class="wfKind ${n.type}">${icon(n.type === 'bash' ? 'terminal' : n.type === 'http' ? 'code' : 'layers', 16)} ${esc(title(n))}</span>
      ${current.entry === n.id ? '<small>Inicio</small>' : ''}<span class="grow"></span><button class="breakpoint ${points().has(n.id) ? 'marked' : ''}" title="Alternar punto de interrupción" aria-label="Punto de interrupción en ${esc(n.name)}" aria-pressed="${points().has(n.id)}">●</button><b class="wfTiming"></b>
      <button hidden class="wfJson" title="Ver respuesta JSON" aria-label="Ver JSON de ${esc(n.name)}">${icon('braces', 14)}</button></div>
      <strong class="clip">${esc(n.name)}</strong>
      <div class="wfNeeds clip"></div>
      ${Object.entries(routes(n))
        .map(
          ([route, id]) =>
            `<button class="wfPort ${n.type === 'parallel' ? 'parallel' : route}" data-route="${route}">${portName(n, route)}<span class="clip">${esc(node(id)?.name || (n.type === 'condition' && n.mode !== 'route' && route === 'success' ? 'Éxito original' : 'Fin'))}</span><i></i></button>`
        )
        .join('')}`
      const {needs, missing} = plan.get(n.id)
      el.querySelector('.breakpoint').onclick = () => {
        if (!points().delete(n.id)) points().add(n.id)
        draw()
      }
      el.querySelector('.wfJson').onclick = () => showResponse(n)
      const hint = el.querySelector('.wfNeeds')
      hint.classList.toggle('error', !!missing.length)
      hint.textContent = missing.length
        ? 'Falta · ' + missing.map(i => i.key).join(', ')
        : n.forEach
          ? '↻ ' +
            modeLabel(n.forEach.concurrency) +
            ' · ' +
            listLabel(n.forEach.path) +
            '[*]' +
            (needs.length ? ' · ' + needs.map(i => i.key).join(', ') : '')
          : controlHint(n) || (needs.length ? '↳ ' + needs.map(i => i.key).join(', ') : 'Sin variables')
      hint.title = needs
        .map(i => i.key + ' · ' + i.fields.join(', ') + ' · ' + (i.ready ? i.origin : 'Falta asignar'))
        .join('\n')
      el.querySelectorAll('.wfPort').forEach(b => {
        const route = b.dataset.route
        b.title = 'Arrastra hasta el paso de destino o haz clic para elegirlo'
        b.setAttribute('aria-pressed', String(link?.id === n.id && link.route === route))
        dragConnection(b, n, {
          point: viewport.point,
          path: viewport.path,
          target: node,
          valid: id => !createsCycle(current.nodes, n.id, id),
          finish: (id, empty) => (empty ? dropStep(n, route, empty) : connect(n, route, id))
        })
        b.onclick = () => {
          link = link?.id === n.id && link.route === route ? null : {id: n.id, route}
          selected = n.id
          draw()
          inspector()
        }
      })
      el.onpointerdown = e => {
        if (e.target.closest('button') || e.button !== 0 || !e.isPrimary) return
        e.preventDefault()
        if (link) {
          connect(node(link.id), link.route, n.id)
          return
        }
        selected = n.id
        $('#wfCanvas .selected')?.classList.remove('selected')
        el.classList.add('selected')
        inspector()
        const start = viewport.point(e)
        const ox = start.x - n.x,
          oy = start.y - n.y
        let moved = false
        el.setPointerCapture(e.pointerId)
        const move = point => {
          const x = Math.round(point.x - ox)
          const y = Math.round(point.y - oy)
          if (x === n.x && y === n.y) return
          moved = true
          n.x = x
          n.y = y
          position()
          edges()
        }
        el.onpointermove = event => {
          if (event.pointerId !== e.pointerId) return
          move(viewport.point(event))
          if (moved) viewport.follow(event, move)
        }
        el.onlostpointercapture = () => {
          viewport.stopFollowing()
          el.onpointermove = null
          if (moved) {
            mark()
            draw()
          }
        }
      }
      el.ondblclick = e => {
        if (!e.target.closest('button')) viewport.showPanel()
      }
      canvas.append(el)
    }
    viewport.scene(() => {
      for (const position of positions) position()
      edges()
    })
    timings()
    paintLoad()
  }
  // Resultados en directo de la prueba de carga. No forman parte del flujo ni marcan cambios.
  function paintLoad() {
    root.querySelectorAll('.wfNode').forEach(el => {
      const service = live?.get(el.dataset.node)
      let badge = el.querySelector('.wfLoad')
      if (!service) {
        badge?.remove()
        delete el.dataset.load
        return
      }
      const {stats: s, thresholdMs, recovered = 0} = service
      const grade = serviceGrade(s, thresholdMs, recovered)
      el.dataset.load = grade
      if (!badge) {
        badge = document.createElement('div')
        badge.className = 'wfLoad'
        el.append(badge)
      }
      const ms = value => (value == null ? '—' : value + ' ms')
      badge.innerHTML =
        `<i aria-hidden="true">${gradeMarks[grade]}</i>` +
        (s.count
          ? `<b>p95 ${ms(s.p95)}</b><span>${s.errors ? s.errors + ' err · ' + s.errorPercent + ' %' + (recovered ? ' · ' + recovered + ' rec.' : '') : '0 err'}</span><small>${s.count}×</small>`
          : `<b>${gradeLabels.idle}</b>`)
      badge.title = [
        gradeLabels[grade],
        s.count + ' intentos',
        s.errors + ' errores (' + s.errorPercent + ' %)' + (recovered ? ', ' + recovered + ' recuperados' : ''),
        s.slow + ' lentos > ' + thresholdMs + ' ms',
        'Media ' + ms(s.mean),
        'p50 ' + ms(s.p50),
        'p95 ' + ms(s.p95) + ' · objetivo ' + thresholdMs + ' ms',
        'p99 ' + ms(s.p99),
        'Máx. ' + ms(s.max)
      ].join('\n')
      badge.setAttribute('aria-label', 'Carga · ' + badge.title.replaceAll('\n', ' · '))
      badge.setAttribute('role', 'img')
    })
  }

  const lastResult = n => events.find(e => e.flow === current.id && e.node === n.id && e.state !== 'start')
  function available(n) {
    return ['http', 'join'].includes(n?.type) && (samples.has(n.id) || lastResult(n))
  }
  async function showResponse(source, targetId, preferred, event) {
    const flow = current
    try {
      const cached = samples.get(source.id)
      const last = event ?? lastResult(source)
      let sample
      if (!event && cached && (!last || cached.time >= last.time)) {
        sample = {...cached, test: true, data: JSON.parse(cached.jsonText)}
      } else {
        if (!last) throw new Error('Primero pulsa Probar servicio en «' + source.name + '».')
        const {details} = await api('detail', {id: last.id})
        if (current !== flow || !node(source.id)) return
        if (details?.recordBody === false)
          throw new Error('El cuerpo no se guardó. Usa Probar servicio para verlo temporalmente.')
        const data = details?.response?.body
        if (data === undefined) throw new Error('No hay una respuesta disponible para este paso.')
        if (typeof data === 'string') throw new Error('El servicio no devolvió un objeto o una lista JSON.')
        sample = {data, status: last.status, time: last.time, ms: last.ms}
      }
      openResponse({
        flow,
        source,
        sample,
        targetId,
        preferred,
        dialog,
        esc,
        icon,
        apply(next) {
          Object.assign(node(next.id), next)
          samples.delete(next.id)
          selected = next.id
          link = null
          mark()
          draw()
          inspector()
          viewport.showPanel()
          viewport.focus(node(selected))
          $('#wfVars').scrollIntoView({block: 'nearest'})
          setTimeout(
            () => notify('Paso actualizado · ' + next.name + '. Guarda el flujo para conservar los cambios.'),
            0
          )
        }
      })
    } catch (e) {
      notify(e.message)
    }
  }
  async function testService(n) {
    if (testing) return testing.abort()
    const controller = new AbortController()
    const original = JSON.stringify(n)
    try {
      const payload = previewRequest(current, n, samples)
      testing = controller
      timings()
      const res = await fetch('/send', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'X-CuyMan': $('meta[name=cuyman]').content},
        body: JSON.stringify(payload),
        signal: controller.signal
      })
      const result = await res.json()
      if (!res.ok) throw new Error(result.error)
      if (controller.signal.aborted || node(n.id) !== n || original !== JSON.stringify(n)) return
      const text = unpack(result).text
      try {
        JSON.parse(text)
      } catch {
        throw new Error('HTTP ' + result.status + ' · La respuesta no contiene JSON válido.')
      }
      samples.delete(n.id)
      samples.set(n.id, {
        time: Date.now(),
        status: result.status,
        ms: result.ms,
        jsonText: text,
        output: text.slice(0, 8192)
      })
      let size = 0
      for (const [id, s] of [...samples].reverse()) {
        size += s.jsonText.length
        if (size > 24 * 1024 * 1024) samples.delete(id)
      }
      if (!root.hidden && selected === n.id && !$('#modal').open) await showResponse(n)
    } catch (e) {
      if (!controller.signal.aborted) notify(e.message)
    } finally {
      testing = null
      timings()
    }
  }
  function variablesPanel(n) {
    const box = $('#wfVars')
    if (!box) return
    const plan = dependencies(current)
    const {needs, sources} = plan.get(n.id)
    const consumers = current.nodes.flatMap(t =>
      plan
        .get(t.id)
        .needs.filter(i => i.binding?.from === n.id || (i.automatic && destinations(n).includes(t.id)))
        .map(i => t.name + ' · ' + i.key)
    )
    const collection = db.collections.find(c => c.id === n.collectionId)
    const env = environment()
    const scopes = [
      [env?.vars, 'Entorno · ' + env?.name],
      [collection?.vars, 'Colección · ' + collection?.name],
      [db.globals, 'Global']
    ]
    box.innerHTML = `<b>Variables del paso · ${needs.length}</b>`
    if (!needs.length)
      box.innerHTML += `<p>${n.type !== 'bash' ? 'Escribe {{nombre}} en la URL, las cabeceras o el cuerpo.' : 'Usa "$CUYMAN_VAR_nombre" en tu comando.'}</p>`
    if (n.forEach) {
      const source = sources.find(s => s.id === n.forEach.from)
      box.innerHTML += `<div class="wfLoop"><strong>↻ Por cada elemento</strong>
        <p>${esc(source?.name || 'Falta el origen')} · <code>${esc(listLabel(n.forEach.path))}[*]</code></p>
        <div class="loopControls"></div>
        <label>Máximo de elementos<input type="number" id="wfLoopLimit" min="1" step="1" value="${esc(n.forEach.limit ?? defaultLoopLimit)}"></label>
        <p>Si supera el máximo, el paso falla antes de empezar. Si un elemento falla, se procesan los demás y al final se sigue la ruta de error.</p>
        <button class="outline" id="wfLoopOff">Quitar repetición</button></div>`
      loopControls($('.wfLoop .loopControls'), n.forEach, changes => {
        Object.assign(n.forEach, changes)
        mark()
        draw()
      })
      $('#wfLoopLimit').oninput = e => {
        n.forEach.limit = Number(e.target.value)
        mark()
      }
      $('#wfLoopOff').onclick = () => {
        n.forEach = null
        samples.delete(n.id)
        mark()
        draw()
        inspector()
      }
    }
    for (const {key, fields, automatic, binding: b, ready, origin} of needs) {
      const row = document.createElement('div')
      row.className = 'wfInput'
      row.innerHTML = `<div><code>${esc(key)}</code><span class="${ready ? 'success' : 'error'}">${ready ? 'Vinculada' : 'Falta'}</span></div>
        <small>${esc(fields.join(', '))}${automatic ? ' · ' + esc(origin || 'Requiere un paso anterior') : ''}</small>`
      box.append(row)
      if (automatic) continue
      const copies = scopes.flatMap(([rows, label]) => {
        const r = rows?.findLast(r => r.enabled && r.key === key && r.value !== '')
        return r ? [{label, value: String(r.value)}] : []
      })
      const chosen = !b ? '' : b.from ? 'step:' + b.from : 'fixed'
      const dynamic = b && loopField(b, n.forEach)
      row.innerHTML += `<select aria-label="Origen de ${esc(key)}">
        <option value="">Elegir origen</option>
        ${option('fixed', b?.label ? 'Copia · ' + b.label : 'Valor fijo', chosen)}
        ${copies.map((c, i) => option('copy:' + i, 'Copiar de ' + c.label, chosen)).join('')}
        ${sources.map(p => option('step:' + p.id, 'Paso · ' + p.name, chosen)).join('')}</select>`
      if (b?.from)
        row.innerHTML += `<select aria-label="Dato de ${esc(key)}">
        ${[
          ['json', 'Campo JSON'],
          ['status', 'Código de estado'],
          ['output', 'Salida de texto']
        ]
          .map(([v, t]) => option(v, t, b.field))
          .join('')}</select>
        ${
          b.field === 'json'
            ? `<input aria-label="Ruta JSON de ${esc(key)}" value="${esc(dynamic || pathLabel(b.path))}" placeholder="Ej. data.0.id" ${dynamic || Array.isArray(b.path) ? 'readonly' : ''}>
          ${['http', 'join'].includes(node(b.from)?.type) ? `<button class="outline wfChoose">${icon('braces', 15)}Elegir en JSON</button>` : ''}`
            : ''
        }`
      else if (b)
        row.innerHTML += `<input type="password" autocomplete="off" aria-label="Valor de ${esc(key)}" value="${esc(b.value)}" placeholder="Valor para este paso">`
      const [select, field] = row.querySelectorAll('select')
      const choose = row.querySelector('.wfChoose')
      if (choose) choose.onclick = () => showResponse(node(b.from), n.id, key)
      const input = row.querySelector('input')
      const assign = value => {
        samples.delete(n.id)
        n.bindings = {...n.bindings, [key]: value}
        if (!value) delete n.bindings[key]
        mark()
        draw()
        variablesPanel(n)
      }
      select.onchange = () => {
        const [kind, id] = select.value.split(':')
        assign(
          kind === 'copy'
            ? copies[id]
            : kind === 'step'
              ? {from: id, field: 'json', path: ''}
              : kind === 'fixed'
                ? {value: ''}
                : null
        )
      }
      if (field) field.onchange = () => assign({...b, field: field.value})
      if (input)
        input.oninput = () => {
          samples.delete(n.id)
          if (b.from) b.path = input.value
          else {
            b.value = input.value
            delete b.label
            select.options[1].textContent = 'Valor fijo'
          }
          const ok = dependencies(current)
            .get(n.id)
            .needs.find(i => i.key === key).ready
          row.querySelector('span').className = ok ? 'success' : 'error'
          row.querySelector('span').textContent = ok ? 'Vinculada' : 'Falta'
          mark(input)
          draw()
        }
    }
    if (needs.some(i => !i.automatic))
      box.insertAdjacentHTML(
        'beforeend',
        '<p>Los valores fijos y las copias se guardan en texto plano en esta Mac. Solo puedes elegir pasos comunes a todas las rutas.</p>'
      )
    if (consumers.length)
      box.insertAdjacentHTML('beforeend', `<p><b>Usan este paso</b><br>${consumers.map(esc).join('<br>')}</p>`)
    for (const id of new Set(destinations(n))) {
      const missing = plan.get(id)?.missing
      if (!missing?.length) continue
      const go = document.createElement('button')
      go.className = 'wfMissing error'
      go.textContent = node(id).name + ' necesita ' + missing.map(i => i.key).join(', ') + ' →'
      go.onclick = () => {
        selected = id
        link = null
        draw()
        inspector()
        viewport.showPanel()
        viewport.focus(node(selected))
        $('#wfVars').scrollIntoView({block: 'nearest'})
      }
      box.append(go)
    }
  }
  function inspector() {
    const n = node(selected)
    const services = db.collections.flatMap(c => c.items.map(r => ({r, c})))
    const field = (prop, label, type = 'text') =>
      `<label>${label}<input data-prop="${prop}" type="${type}" value="${esc(n[prop])}"></label>`
    const check = (prop, label) =>
      `<label class="wfCheck"><input type="checkbox" data-prop="${prop}" ${n[prop] ? 'checked' : ''}>${label}</label>`
    const area = (prop, label) =>
      `<label>${label}<textarea spellcheck="false" data-prop="${prop}">${esc(n[prop])}</textarea></label>`
    const select = (prop, label, choices) =>
      `<label>${label}<select data-prop="${prop}">${choices.map(([k, v]) => option(k, v, n[prop])).join('')}</select></label>`
    const condition = n.type === 'condition',
      refreshing = condition && n.mode === 'refresh'
    const request = n.type === 'http' || refreshing
    const standalone = !condition && n.type !== 'join'
    const incoming = current.nodes.filter(p => destinations(p).includes(n.id))
    const canRecover =
      incoming.length && incoming.every(p => p.type === 'http' && p.error === n.id && p.success !== n.id)
    const parallel = n.type === 'parallel'
    const ports = Object.entries(routes(n))
    function retryFields(key = '') {
      const rule = key ? n.retryOverrides?.[key] : n
      const input = (prop, label, max, fallback) => `<label>${label}<input type="number" min="0" max="${max}" step="1"
        data-retry-key="${key}" data-retry-prop="${prop}" aria-label="${label} · ${key ? 'Rama ' + key : 'Paralelo'}"
        value="${esc(rule?.[prop] ?? (key ? '' : fallback))}" placeholder="${esc(n[prop] ?? fallback)}"></label>`
      return `<section class="wfBranchRetries">${input('retries', 'Reintentos', maxRetries, 0)}${input('retryDelayMs', 'Espera (ms)', maxRetryDelay, 1000)}</section>`
    }
    const fork = n.type === 'join' && current.nodes.find(p => p.type === 'parallel' && p.join === n.id)
    const edit = $('#wfEdit')
    edit.innerHTML = `<div class="wfEditTitle"><strong>${n.type === 'http' ? 'Servicio HTTP' : title(n)}</strong><span class="grow"></span>
      ${current.entry === n.id ? '<small>Inicio</small>' : !standalone ? '' : '<button id="wfStart">Hacer inicial</button>'}
      ${button('wfRemove', 'trash', '', 'square')}</div>
      <div class="wfNodeActions">${standalone ? button('wfRunFrom', 'send', 'Ejecutar desde aquí', 'outline') : ''}${request ? button('wfCurl', 'code', 'cURL', '') : ''}</div>
      ${field('name', 'Nombre del paso')}
      ${
        parallel
          ? `<div class="wfBranchTitle"><b>${ports.length} ramas</b>${button('wfAddBranch', 'plus', 'Añadir rama')}</div>
        <label>Ramas simultáneas<select id="wfBranchLimit">
          <option value="">Todas (${ports.length})</option>
          ${ports.map((_, i) => option(i + 1, i === 0 ? '1 · Secuencial' : String(i + 1), n.concurrency)).join('')}
        </select></label>
        <div class="wfBranchTitle"><b>Reintentos automáticos</b></div>
        ${retryFields()}
        <p id="wfRetrySummary"></p>
        <p>Se repite la rama completa y se mantiene su plaza durante la espera. Verifica que sea seguro repetir sus operaciones.</p>
        <button id="wfNodeRetry" class="outline" hidden>↻ Reejecutar ramas fallidas</button>
        <p>Todas se reúnen en <b>${esc(node(n.join)?.name || 'Unión')}</b>. Anidar conserva los pasos de esa rama y añade otra en paralelo con su propia unión.</p>
        <div class="wfBranches">${ports
          .map(
            ([key, id]) => `<div>
          <div><b>Rama ${key}</b><span class="grow"></span>
            <button data-nest="${key}" aria-label="Anidar paralelo en rama ${key}">${icon('layers', 14)} Anidar</button>
            <button data-remove-branch="${key}" title="Quitar rama ${key}" aria-label="Quitar rama ${key}" ${ports.length <= 2 ? 'disabled' : ''}>${icon('trash', 14)}</button></div>
          <select data-branch="${key}" aria-label="Destino de rama ${key}"><option value="">Sin conectar</option>${current.nodes
            .filter(t => t !== n && t.type !== 'join')
            .map(t => option(t.id, t.name, id))
            .join('')}</select>
          <details ${n.retryOverrides?.[key] ? 'open' : ''}><summary>Personalizar reintentos</summary>
            ${retryFields(key)}<p>Deja un campo vacío para usar el valor del paralelo.</p></details>
        </div>`
          )
          .join('')}</div>`
          : ''
      }
      ${
        n.type === 'join'
          ? select('policy', 'Continuar por éxito si', [
              ['all', 'Funcionan todas las ramas'],
              ['any', 'Funciona al menos una']
            ]) +
            `<p>Espera todas las ramas de ${esc(fork?.name || 'su paralelo')}. Puedes evaluar ${
              fork
                ? Object.keys(routes(fork))
                    .map(k => k + '.ok')
                    .join(', ')
                : 'A.ok'
            } o el código de cada rama con .status.</p>`
          : ''
      }
      ${
        condition
          ? select(
              'mode',
              'Acción',
              [
                ['route', 'Decidir entre Sí y No'],
                ['refresh', 'Renovar token en 401'],
                ['retry', 'Reintentar al coincidir']
              ].filter(([value]) => value === 'route' || canRecover || n.mode === value)
            ) +
            (refreshing
              ? `<p>Conecta el error de un HTTP. Solo ante 401 se llamará al servicio de abajo. Se repetirá la petición original una vez con Authorization Bearer. El token nuevo se usa solo en ese intento.</p>
          ${field('tokenPath', 'Campo del token (ej. data.access_token)')}`
              : select('rule', 'Evaluar', [
                  ['status', 'Código HTTP'],
                  ['json', 'Campo JSON'],
                  ['timeout', 'Tiempo agotado']
                ]) +
                (n.rule === 'status'
                  ? field('codes', 'Código o rango (ej. 403, 429 o 500-599)')
                  : n.rule === 'json'
                    ? field('path', 'Ruta JSON (ej. datos.0.id)') + field('equals', 'Es igual a')
                    : '') +
                (n.mode === 'retry'
                  ? field('attempts', 'Reintentos (1 a 5)', 'number') +
                    field('delay', 'Espera inicial en ms', 'number') +
                    '<p>Conecta al error del servicio. La espera se duplica hasta 60 s. Verifica que sea seguro repetir la operación.</p>'
                  : '<p>Si el campo no existe, sigue No. Para renovar o reintentar conecta la condición solo al error de un HTTP.</p>'))
          : ''
      }
      ${
        n.type === 'bash'
          ? `${area('command', 'Comando Bash')}<div id="wfVars"></div>${field('cwd', 'Directorio de trabajo (opcional)')}
        <p>Usa "$CUYMAN_PREVIOUS_OUTPUT" y "$CUYMAN_PREVIOUS_STATUS" para leer el paso anterior o "$CUYMAN_VAR_id" para asignar una variable.</p>`
          : !request
            ? ''
            : `<label>Copiar solicitud de<select id="wfCopy"><option value="">Mis colecciones</option>${services.map(({r, c}, i) => option(i, c.name + ' / ' + r.name)).join('')}</select></label>
      <div class="wfUrl"><select aria-label="Método" data-prop="method">${methods.map(m => option(m, m, n.method)).join('')}</select>
        <input data-prop="url" aria-label="URL del servicio" value="${esc(n.url)}"></div>
      ${
        refreshing
          ? '<div id="wfVars"></div><p>Usa variables como {{refreshToken}}. La respuesta de renovación se omite del historial.</p>'
          : `<div class="wfTestBar">${button('wfTest', 'send', 'Probar servicio')}${button('wfResponse', 'braces', 'Ver JSON')}</div>
      <div id="wfVars"></div>
      ${field('threshold', 'Umbral de respuesta lenta (ms)', 'number')}
      ${check('slowAsError', 'Usar la ruta de error si supera el umbral')}
      <p>0 desactiva el aviso de lentitud. El tiempo incluye la descarga de la respuesta.</p>`
      }
      <details ${refreshing ? 'open' : ''}><summary>Cabeceras y cuerpo</summary>${area('headers', 'Cabeceras en JSON')}${area('body', 'Cuerpo de texto o JSON')}
        <p>Variables del paso anterior: {{previousStatus}} y {{previousOutput}}.</p>
        ${refreshing ? '' : check('recordBody', 'Guardar cuerpos en el historial')}</details>`
      }
      <div class="wfRoutes">${(parallel ? [] : ['success', 'error'])
        .map(
          route => `<label class="${route}">${portName(n, route)}
        <select data-prop="${route}"><option value="">${refreshing && route === 'success' ? 'Éxito del servicio' : 'Finalizar'}</option>${current.nodes
          .filter(t => t !== n)
          .map(t => option(t.id, t.name, n[route]))
          .join('')}</select></label>`
        )
        .join('')}</div>
      <p>Los pasos se guardan en esta Mac. Evita incluir secretos en comandos, direcciones o cabeceras.</p>`
    if (parallel) {
      $('#wfAddBranch').onclick = () => appendBranch(n, 'http')
      $('#wfBranchLimit').onchange = e => {
        if (e.target.value) n.concurrency = Number(e.target.value)
        else delete n.concurrency
        mark()
        draw()
      }
      const retryInputs = edit.querySelectorAll('[data-retry-prop]')
      function describeRetries() {
        const attempts = (n.retries ?? 0) + 1
        $('#wfRetrySummary').textContent = n.retries
          ? 'Hasta ' + attempts + ' intentos por rama, con ' + (n.retryDelayMs ?? 1000) + ' ms entre intentos.'
          : 'Sin reintentos por defecto. Puedes personalizar cada rama.'
        for (const input of retryInputs)
          if (input.dataset.retryKey) {
            const prop = input.dataset.retryProp
            input.placeholder = n[prop] ?? (prop === 'retries' ? 0 : 1000)
          }
      }
      describeRetries()
      for (const input of retryInputs)
        input.oninput = () => {
          const {retryKey: key, retryProp: prop} = input.dataset
          const target = key ? ((n.retryOverrides ??= {})[key] ??= {}) : n
          if (input.value === '') delete target[prop]
          else target[prop] = input.valueAsNumber
          if (key && !Object.keys(target).length) delete n.retryOverrides[key]
          if (n.retryOverrides && !Object.keys(n.retryOverrides).length) delete n.retryOverrides
          describeRetries()
          mark(input)
        }
      $('#wfNodeRetry').onclick = () => retryBranches(n.id)
      refreshBranchButtons()
      edit.querySelectorAll('[data-nest]').forEach(b => (b.onclick = () => nested(n, b.dataset.nest)))
      edit
        .querySelectorAll('[data-remove-branch]')
        .forEach(b => (b.onclick = () => removeBranch(n, b.dataset.removeBranch)))
      edit.querySelectorAll('[data-branch]').forEach(
        s =>
          (s.onchange = () => {
            if (s.value) connect(n, s.dataset.branch, s.value)
            else {
              setRoute(n, s.dataset.branch, '')
              mark()
              draw()
              inspector()
            }
          })
      )
    }
    edit.querySelectorAll('[data-prop]').forEach(
      input =>
        (input.oninput = () => {
          const prop = input.dataset.prop
          if (['success', 'error'].includes(prop) && input.value && createsCycle(current.nodes, n.id, input.value)) {
            input.value = n[prop]
            return notify('Esta conexión formaría un ciclo. Elige otro paso.')
          }
          if (['method', 'url', 'headers', 'body'].includes(prop)) samples.delete(n.id)
          n[prop] =
            input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.value
          if (prop === 'mode' || prop === 'rule') {
            const defaults = make('condition')
            for (const key of [
              'rule',
              'codes',
              'path',
              'equals',
              'attempts',
              'delay',
              'tokenPath',
              'url',
              'method',
              'headers',
              'body'
            ])
              n[key] ??= defaults[key]
            n.recordBody = false
            mark()
            draw()
            inspector()
            return
          }
          if (['policy', 'path', 'equals', 'codes'].includes(prop)) draw()
          mark(input.matches('textarea,input:not([type=checkbox])') ? input : null)
          if (['name', 'method', 'success', 'error', 'url', 'body', 'headers', 'command'].includes(prop)) {
            draw()
            variablesPanel(n)
          }
        })
    )
    if ($('#wfRunFrom')) {
      $('#wfRunFrom').onclick = () => runFrom(n)
      $('#wfRunFrom').disabled = status.running.includes(current.id)
    }
    if ($('#wfCurl')) {
      $('#wfCurl').title = 'Importar cURL en este paso'
      $('#wfCurl').onclick = () => pasteStep(n)
      edit.querySelector('[data-prop=url]').onpaste = e => {
        const text = e.clipboardData.getData('text/plain')
        if (/^\s*curl\s/i.test(text)) {
          e.preventDefault()
          pasteStep(n, text)
        }
      }
    }
    edit.scrollTop = 0
    variablesPanel(n)
    if ($('#wfTest')) {
      $('#wfTest').onclick = () => testService(n)
      $('#wfTest').title = 'Envía una solicitud real sin ejecutar los demás pasos'
      $('#wfResponse').onclick = () => showResponse(n)
      timings()
    }
    if ($('#wfStart'))
      $('#wfStart').onclick = () => {
        current.entry = n.id
        mark()
        draw()
        inspector()
      }
    $('#wfRemove').disabled =
      current.nodes.length < 2 || (n.type === 'join' && current.nodes.some(t => t.join === n.id))
    $('#wfRemove').title = 'Quitar paso'
    $('#wfRemove').onclick = () => {
      samples.delete(n.id)
      const removed = new Set([n.id])
      if (n.type === 'parallel') removed.add(n.join)
      current.nodes = current.nodes.filter(t => !removed.has(t.id))
      for (const t of current.nodes)
        for (const [k, id] of Object.entries(routes(t)))
          if (removed.has(id)) setRoute(t, k, condition ? n[k] || '' : '')
      if (current.entry === n.id) current.entry = current.nodes[0].id
      selected = current.entry
      link = null
      mark()
      draw()
      inspector()
    }
    if ($('#wfCopy'))
      $('#wfCopy').onchange = e => {
        const service = services[e.target.value]
        if (!service) return
        const {r, c} = service
        try {
          if (['form-data', 'urlencoded', 'graphql'].includes(r.format) || r.pathVars?.some(v => v.enabled)) {
            throw new Error('Para copiar al canvas usa una URL sin variables de ruta y un cuerpo de texto o JSON.')
          }
          if (
            r.auth.type !== 'none' ||
            r.events?.length ||
            c.events?.length ||
            (r.folders?.length && Object.values(c.folderEvents ?? {}).some(v => v.length))
          ) {
            throw new Error('Copia solo solicitudes simples sin scripts ni autorización automática.')
          }
          const headers = r.headers.filter(h => h.enabled && (h.key || h.value)).map(h => [h.key.trim(), h.value])
          samples.delete(n.id)
          const body = r.format === 'Ninguno' || ['GET', 'HEAD'].includes(r.method) ? '' : r.body
          if (body && !headers.some(([k]) => k.toLowerCase() === 'content-type'))
            headers.push(['Content-Type', r.format === 'JSON' ? 'application/json' : 'text/plain; charset=utf-8'])
          Object.assign(n, {
            name: r.name,
            method: r.method,
            url: r.url.trim(),
            body,
            headers: JSON.stringify(Object.fromEntries(headers), null, 2),
            bindings: {},
            forEach: null,
            collectionId: c.id
          })
          mark()
          draw()
          inspector()
          notify('Solicitud copiada. Revisa sus variables antes de guardar.')
        } catch (e) {
          notify(e.message)
        }
      }
  }
  function timings() {
    const latest = events.find(e => e.flow === current.id)
    if ($('#wfTest')) {
      $('#wfTest').innerHTML = testing
        ? icon('close', 15) + 'Cancelar prueba'
        : icon('send', 15) + (node(selected).forEach ? 'Probar primero' : 'Probar servicio')
      $('#wfResponse').disabled = !available(node(selected))
    }
    root.querySelectorAll('.wfNode').forEach(el => {
      const e = latest && events.find(e => e.run === latest.run && e.node === el.dataset.node)
      el.querySelector('.wfJson').hidden = !available(node(el.dataset.node))
      const timing = el.querySelector('.wfTiming')
      timing.textContent =
        e?.completed != null
          ? e.completed + '/' + e.total
          : progress(e) || (e?.ms != null ? e.ms + ' ms' : e ? 'En curso' : '')
      timing.title =
        e?.completed != null ? e.completed + ' terminadas · ' + e.active + ' en curso · ' + e.errors + ' errores' : ''
      el.dataset.state = e?.errors ? 'error' : e?.slow || e?.slowCount ? 'slow' : e?.state || ''
    })
  }
  const branchGroups = () => status.branchRetries?.filter(g => g.flow === current.id) ?? []
  function refreshBranchButtons() {
    const groups = branchGroups(),
      busy = status.running.includes(current.id)
    $('#wfRetryBranches').hidden = !groups.length
    $('#wfRetryBranches').disabled = busy
    if ($('#wfNodeRetry')) {
      const latest = groups.find(g => g.node === selected)
      $('#wfNodeRetry').hidden = !latest
      $('#wfNodeRetry').textContent = latest
        ? '↻ Reejecutar ramas fallidas (' + latest.failed.length + ')'
        : '↻ Reejecutar ramas fallidas'
      $('#wfNodeRetry').disabled = busy
    }
  }
  function retryBranches(id) {
    if (dirty) return notify('Guarda o descarta los cambios antes de reejecutar ramas.')
    const groups = branchGroups().filter(g => !id || g.node === id)
    if (!groups.length) return notify('Ya no quedan ramas fallidas.')
    let group
    dialog(
      'Reejecutar ramas fallidas',
      `<label>Paralelo y ejecución<select id="wfBranchRun">
      ${groups.map((g, i) => option(i, (node(g.node)?.name ?? 'Paralelo') + ' · ' + time(g.time) + ' · ' + g.failed.length + ' de ' + g.total + ' · ' + g.run.slice(0, 6), 0)).join('')}
      </select></label><div id="wfRetryChoices"></div>
      <p>Se ejecutarán las ramas marcadas desde su inicio hasta la unión. Se conservan los resultados correctos y no se ejecutan los pasos posteriores a la unión.</p>
      <p>Revisa las operaciones que podrían repetirse dentro de cada rama.</p>`,
      'Reejecutar selección',
      () => {
        const selection = Array.from(document.querySelectorAll('#wfRetryChoices input:checked'), b => b.value)
        if (!selection.length) throw Error('Selecciona una rama fallida.')
        command('retryBranches', {group: group.id, start: group.node, selection})
      }
    )
    function show() {
      group = groups[Number($('#wfBranchRun').value)]
      const fork = node(group.node)
      const choices = $('#wfRetryChoices')
      const submit = $('#dialogForm .primary')
      if (!fork || fork.type !== 'parallel') {
        choices.textContent = 'Restaura el paralelo original para reintentar.'
        submit.disabled = true
        return
      }
      choices.innerHTML =
        group.failed
          .map(({key, status}) => {
            const first = node(routes(fork)[key])
            const steps = branchSteps(current, fork, key)
            const bash = steps ? [...steps].filter(s => s.type === 'bash') : []
            return `<div><label><input type="checkbox" value="${esc(key)}" checked>
          <b>Rama ${esc(key)}</b> ${esc(first?.name || 'Sin destino')}<span>${esc(status ?? '—')}</span></label>
          ${bash.map(n => `<p>Bash · ${esc(n.name)}</p><pre class="wfPreview">${esc(n.command)}</pre>`).join('')}</div>`
          })
          .join('') + (group.volatile ? '<p>Disponible solo mientras el agente siga activo.</p>' : '')
      const count = () => {
        const size = choices.querySelectorAll('input:checked').length
        submit.disabled = !size
        submit.textContent = 'Reejecutar selección (' + size + ')'
      }
      choices.onchange = count
      count()
    }
    $('#wfBranchRun').onchange = show
    show()
  }
  const failedGroups = () => status.pending?.filter(g => g.flow === current.id) ?? []
  function retryDialog(preferred) {
    const groups = failedGroups()
    if (!groups.length) return notify('Ya no hay elementos pendientes.')
    if (dirty) return notify('Guarda o descarta los cambios antes de volver a ejecutar los fallidos.')
    retryEditor({groups, preferred, flow: current, api, apply, dialog, esc, time, option, notify, modeLabel})
  }
  function refresh() {
    const active = status.running.includes(current.id)
    refreshBranchButtons()
    const pendingCount = failedGroups().reduce((sum, g) => sum + g.count, 0)
    $('#wfRetry').hidden = !pendingCount
    $('#wfRetry').disabled = active
    $('#wfRetry').textContent = '↻ Reejecutar fallidos (' + pendingCount + ')'
    $('#wfRun').innerHTML = active ? icon('close') + 'Detener' : icon('send') + 'Ejecutar'
    $('#wfSave').disabled = active
    $('#wfLoad').disabled = active
    if ($('#wfRunFrom')) $('#wfRunFrom').disabled = active
    $('#wfDelete').disabled = active
    const next = status.next[current.id]
    $('#wfInfo').textContent =
      status.warning ||
      (current.enabled
        ? 'Cron · ' +
          current.cron +
          ' · ' +
          current.zone +
          (next ? ' · Siguiente inicio ' + time(next) : ' · Guarda para activar')
        : 'Ejecución manual') +
        '   ·   Avisos en CuyMan' +
        (current.mac ? ' y macOS' : '') +
        (status.background ? '   ·   Segundo plano activo' : current.enabled ? '   ·   Cron local' : '')
    const history = events.filter(e => e.flow === current.id)
    const count = new Set(history.map(e => e.run)).size
    $('#wfCount').textContent = count + (count === 1 ? ' ejecución' : ' ejecuciones')
    const box = $('#wfEvents')
    if (box.dataset.key !== current.id + '-' + history[0]?.id) {
      box.dataset.key = current.id + '-' + history[0]?.id
      box.innerHTML =
        history
          .map(
            e => `<button data-log="${e.id}">
        <span>${time(e.time)}</span><span>${originLabel(e)}</span>
        <b class="clip">${progress(e) ? esc(progress(e)) + ' · ' : ''}${esc(e.step || e.name)}${e.branchAttempts > 1 ? ' · ' + esc(e.branch) + ' ' + e.branchAttempt + '/' + e.branchAttempts : ''}${e.maxAttempts > 1 ? ' · Intento ' + e.attempt + '/' + e.maxAttempts : ''}</b>
        <span>${esc(e.status ?? '—')}</span><span>${e.ms != null ? e.ms + ' ms' : '—'}</span>
        <strong class="${e.slow ? 'slow' : e.state}">${e.state === 'retrying' ? states.retrying : e.slow ? 'Lento · ' + e.threshold + ' ms' : states[e.state]}</strong>${icon('right', 14)}</button>`
          )
          .join('') || '<p class="muted">Aquí verás el estado, el tiempo y los detalles de cada paso.</p>'
      box.querySelectorAll('button').forEach(
        b =>
          (b.onclick = async () => {
            try {
              const {event: e, details, steps} = await api('detail', {id: b.dataset.log})
              if (!e) throw new Error('Este registro ya no está disponible.')
              const info = JSON.stringify({evento: e, detalle: details, pasos: steps}, null, 2)
              const group = failedGroups().find(g => g.run === (e.retryOf || e.run) && (!e.node || g.node === e.node))
              const fields = [
                ['Origen', originLabel(e)],
                ['Programación', e.scheduled ? e.cron + ' · ' + e.zone : 'Desactivada'],
                ['Rama', e.branch],
                ['Intento de rama', e.branchAttempts > 1 ? e.branchAttempt + ' de ' + e.branchAttempts : null],
                ['Espera de rama', e.branchAttempts > 1 ? e.branchDelayMs + ' ms' : null],
                [
                  'Intentos por rama',
                  details?.attempts &&
                    Object.entries(details.attempts)
                      .map(([key, count]) => key + ' × ' + count)
                      .join(' · ')
                ],
                ['Intento', e.attempt ? e.attempt + ' de ' + e.maxAttempts : null],
                ['Espera entre intentos', e.maxAttempts > 1 ? e.retryDelayMs + ' ms' : null],
                ['Inicio', time(e.started ?? e.time)],
                ['Fin', e.started ? time(e.time) : null],
                ['Duración', e.ms != null ? e.ms + ' ms' : null],
                ['Umbral', e.threshold ? e.threshold + ' ms' : null],
                ['Estado', e.status],
                ['Elemento', progress(e)],
                ['Servicio', details?.request && details.request.method + ' ' + details.request.url],
                ['Ramas ejecutadas', details?.executed?.join(', ')],
                ['Ejecución', e.concurrency ? modeLabel(e.concurrency) : null],
                ['Terminadas', e.completed],
                ['En curso', e.active],
                ['Errores acumulados', e.errors],
                ['Respuestas lentas acumuladas', e.slowCount],
                ['Decisión', details?.route || details?.action],
                ['Motivo', details?.error || details?.reason],
                ['Siguiente paso', e.node && e.started ? e.next || 'Finalizar' : null],
                [
                  'Ruta seguida',
                  steps?.map(s => s.event.step + (progress(s.event) ? ' ' + progress(s.event) : '')).join(' → ')
                ]
              ]
              dialog(
                e.step || e.name,
                `<p>${esc(description(e))}</p>
            ${group ? `<button type="button" class="outline" id="wfRetryGroup">Reejecutar fallidos de este servicio (${group.count})</button>` : ''}
            ${['http', 'join'].includes(node(e.node)?.type) && typeof details?.response?.body === 'object' && details.response.body !== null ? `<button type="button" class="outline" id="wfHistoryJson">${icon('braces')}Ver JSON y vincular campos</button>` : ''}
            <div class="wfDetails">${fields
              .filter(([, v]) => v != null && v !== '')
              .map(([k, v]) => `<span>${k}</span><b>${esc(v)}</b>`)
              .join('')}</div>
            <textarea readonly id="preview" aria-label="Detalle de ejecución">${esc(info)}</textarea>`,
                'Descargar JSON',
                () => {
                  const a = document.createElement('a')
                  a.href = URL.createObjectURL(new Blob([info], {type: 'application/json'}))
                  a.download = 'CuyMan-' + e.id + '.json'
                  a.click()
                  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
                }
              )
              if ($('#wfHistoryJson'))
                $('#wfHistoryJson').onclick = () => showResponse(node(e.node), undefined, undefined, e)
              if ($('#wfRetryGroup')) $('#wfRetryGroup').onclick = () => retryDialog(group.id)
            } catch (e) {
              notify(e.message)
            }
          })
      )
    }
    timings()
  }
  function restartWarning() {
    const warnings = []
    if (testing || (!status.background && status.running.length)) warnings.push('Se interrumpirá la ejecución local.')
    if (dirty && !stored) warnings.push('Hay un borrador de flujo sin guardar.')
    if (!status.background && status.pending?.some(g => g.volatile))
      warnings.push('Hay fallidos que solo están en memoria.')
    return warnings.join(' ')
  }
  async function mockFlow({method, url, initialFailures, delay}) {
    try {
      apply(await api('list'), true)
      const [fork, a, b, join] = parallelBlock(make, 40, 185)
      a.name = 'A · Identificador local'
      Object.assign(b, {name: 'B · Servicio simulado', method, url})
      const retries = Math.min(initialFailures, maxRetries)
      fork.retryOverrides = {B: {retries, retryDelayMs: 500}}
      const flow = {
        ...create(false),
        name: ('Probar mock · ' + method + ' ' + new URL(url).pathname).slice(0, 100),
        mac: false,
        timeout: Math.max(30, Math.ceil(delay / 1000) + 5),
        nodes: [fork, a, b, join],
        entry: fork.id
      }
      activate()
      switchTo(flow)
      if (current?.id === flow.id) {
        base = null
        updateDraft()
        viewport.fit()
        notify('Pulsa Ejecutar con el mock activo. La rama B admite ' + retries + ' reintentos.')
      }
    } catch (e) {
      notify(e.message)
    }
  }
  async function catalog() {
    const data = await api('list')
    saved = data.flows
    return choices()
  }
  return {restartWarning, share, importFlow, reviewFlow, mockFlow, catalog}
}
