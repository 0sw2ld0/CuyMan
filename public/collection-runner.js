// Ejecuta una colección o carpeta desde la app: qué solicitudes, cuántas veces, con qué datos y su informe.
import {activeScripts, needsReview} from './runner.js'
import {readData} from './run-data.js'
import {junit} from './run-report.js'
import {checkPlan, maxIterations, runSteps} from './run-steps.js'
import {folderList, orderedItems} from './tree.js'
import {html} from './html.js'
import {markdownReport} from './markdown-report.js'
import {t} from './i18n.js'

const $ = selector => document.querySelector(selector)
const reportButtons = ['#runJunit', '#runJson', '#runMarkdown']

function details({tests, logs, error, body, url}) {
  return html`${error ? html`<p class="danger">${error}</p>` : ''}
    ${tests.map(
      test =>
        html`<div class="report"><strong class="${test.ok ? 'GET' : test.skipped ? '' : 'danger'}">${test.ok ? t('✓ Pasó') : test.skipped ? t('Omitida') : t('✕ Falló')}</strong><span>${test.name}${test.error ? html` · ${test.error}` : ''}</span></div>`
    )}
    ${logs.map(log => html`<div class="report"><strong>${t('Consola')}</strong><span>${log}</span></div>`)}
    ${url ? html`<div class="report"><strong>URL</strong><span>${url}</span></div>` : ''}
    ${body ? html`<pre>${body}</pre>` : ''}`
}

export function runnerDialog(options) {
  const {dialog, download, notify, collection, folder, environment, unsaved, begin} = options
  const folders = folderList(collection)
  const everything = orderedItems(collection)
  if (!everything.length) return notify(t('La colección está vacía.'))
  const scripts = everything.filter(r => activeScripts(r, collection).length).length
  let data
  dialog(
    t('Ejecutar colección'),
    html`<div class="toolStack wideTool" id="runBox">
    <div class="toolStack" id="runSetup">
      <div class="toolLine"><label>${t('Qué ejecutar')}<select id="runFolder"><option value="">${collection.name}</option>${folders.map(f => html`<option value="${f.key}" ${f.key === folder ? 'selected' : ''}>${f.path}</option>`)}</select></label>
      <label>${t('Iteraciones')}<input type="number" id="runTimes" min="1" max="${maxIterations}" value="1"></label>
      <label>${t('Pausa entre solicitudes (ms)')}<input type="number" id="runDelay" min="0" max="60000" value="0"></label></div>
      <div class="runPick"><div class="toolLine"><strong>${t('Solicitudes')}</strong><button type="button" id="runAll">${t('Marcar todas')}</button><button type="button" id="runNone">${t('Desmarcar todas')}</button></div>
      <div id="runItems" class="specList"></div></div>
      <div class="toolLine"><label class="outline runFile">${t('Datos en CSV o JSON…')}<input type="file" id="runData" accept=".csv,.tsv,.json,text/csv,application/json"></label>
      <span id="runDataInfo" class="grow">${t('Opcional. Cada fila es una iteración y sus columnas se usan como {{variables}}.')}</span><button type="button" id="runDataClear" hidden>${t('Quitar datos')}</button></div>
      <div class="envChoices">
        ${
          scripts
            ? html`<label class="toolCheck"><input type="checkbox" id="runScripts" ${needsReview(collection) ? '' : 'checked'}>${t('Ejecutar scripts y pruebas')}</label>
        <label class="toolCheck"><input type="checkbox" id="runKeep" checked>${t('Conservar las variables que cambien')}</label>`
            : ''
        }
        <label class="toolCheck"><input type="checkbox" id="runStopFirst">${t('Detener al primer fallo')}</label></div>
      ${scripts && needsReview(collection) ? html`<p class="notice">${t('Esta colección es importada. Revisa sus scripts antes de activarlos: pueden leer variables y enviar peticiones a otros destinos.')}</p>` : ''}
      <p>${t('Entorno: {name}.', {name: environment})} ${t('Las solicitudes se envían de verdad y pueden modificar datos.')}
      ${unsaved ? t(unsaved === 1 ? 'Hay {n} solicitud con cambios sin guardar: se usa su versión guardada.' : 'Hay {n} solicitudes con cambios sin guardar: se usa su versión guardada.', {n: unsaved}) : ''}</p>
    </div>
    <div class="toolStack" id="runView" hidden>
      <div class="toolLine"><strong id="runState" role="status"></strong><label class="toolCheck"><input type="checkbox" id="runOnlyFailed">${t('Solo fallos')}</label></div>
      <progress id="runProgress"></progress>
      <div class="loadTiles" id="runTiles"></div>
      <div id="runRows"></div>
    </div>
    <div class="toolEnd">
      <button type="button" class="outline" id="runJunit" hidden>${t('Descargar JUnit')}</button>
      <button type="button" class="outline" id="runJson" hidden>${t('Descargar JSON')}</button>
      <button type="button" class="outline" id="runMarkdown" hidden>${t('Descargar Markdown')}</button>
      <button type="button" class="outline" id="runBack" hidden>${t('Cambiar opciones')}</button>
      <button type="button" class="outline danger" id="runStop" hidden>${t('Detener')}</button>
      <button type="button" class="primary" id="runStart"></button></div></div>`
  )
  const box = $('#runBox')
  const start = $('#runStart')
  const problem = message => {
    $('.dialogError').textContent = message
    $('.dialogError').hidden = !message
  }
  const picked = () => {
    const ids = new Set([...box.querySelectorAll('[data-run]:checked')].map(el => el.dataset.run))
    return everything.filter(r => ids.has(r.id))
  }
  function refresh() {
    const times = data?.rows.length ?? $('#runTimes').valueAsNumber
    const total = picked().length * (times || 0)
    start.textContent = t(total === 1 ? 'Ejecutar {n} solicitud' : 'Ejecutar {n} solicitudes', {n: total})
    start.disabled = !total
  }
  function listItems() {
    const chosen = folders.find(f => f.key === $('#runFolder').value)
    $('#runItems').innerHTML =
      html`${(chosen?.requests ?? everything).map(r => html`<label class="toolCheck"><input type="checkbox" data-run="${r.id}" checked><span class="verb ${r.method}">${r.method}</span><span>${[...(r.folders ?? []).slice(chosen?.names.length ?? 0), r.name].join(' / ')}</span></label>`)}`
    refresh()
  }
  const mark = checked => () => {
    for (const el of box.querySelectorAll('[data-run]')) el.checked = checked
    refresh()
  }
  $('#runAll').onclick = mark(true)
  $('#runNone').onclick = mark(false)
  $('#runFolder').onchange = listItems
  $('#runItems').onchange = refresh
  $('#runTimes').oninput = refresh
  function useData(next, name) {
    data = next
    $('#runTimes').disabled = !!data
    if (data) $('#runTimes').value = data.rows.length
    $('#runDataClear').hidden = !data
    $('#runDataInfo').textContent = data
      ? t(data.rows.length === 1 ? '{file} · {n} fila · {columns}' : '{file} · {n} filas · {columns}', {
          file: name,
          n: data.rows.length,
          columns: data.columns.join(', ')
        })
      : t('Opcional. Cada fila es una iteración y sus columnas se usan como {{variables}}.')
    refresh()
  }
  $('#runData').onchange = async event => {
    const [file] = event.target.files
    event.target.value = ''
    if (!file) return
    try {
      if (file.size > 5 * 1024 * 1024) throw Error(t('El archivo supera 5 MiB.'))
      const next = readData(await file.text())
      if (!box.isConnected) return
      problem('')
      useData(next, file.name)
    } catch (error) {
      problem(error.message)
    }
  }
  $('#runDataClear').onclick = () => {
    $('#runTimes').value = 1
    useData()
  }
  listItems()

  let controller, reports, started
  const running = value => {
    $('#runStop').hidden = !value
    start.hidden = value
    $('#runBack').hidden = value
    for (const id of reportButtons) $(id).hidden = value || !reports.length
  }
  function tiles(total) {
    const failed = reports.filter(r => !r.ok).length
    const skipped = reports.filter(r => r.ok && r.skipped).length
    const tests = reports.flatMap(r => r.tests).filter(test => !test.skipped)
    const ms = reports.reduce((sum, r) => sum + (r.ms ?? 0), 0)
    const rows = [
      [t('Correctas'), reports.length - failed - skipped, ''],
      [t('Fallidas'), failed, failed ? 'danger' : ''],
      [t('Omitidas'), skipped, ''],
      [t('Pruebas'), tests.filter(test => test.ok).length + ' / ' + tests.length, ''],
      [t('Tiempo de respuesta'), (ms / 1000).toFixed(2) + ' s', '']
    ]
    $('#runTiles').innerHTML =
      html`${rows.map(([name, value, style]) => html`<div>${name}<strong class="${style}">${value}</strong></div>`)}`
    $('#runProgress').max = total
    $('#runProgress').value = reports.length
  }
  function addRow(report) {
    const row = document.createElement('details')
    row.className = 'runRow'
    row.dataset.ok = String(report.ok)
    const passed = report.tests.filter(test => test.ok).length
    const counted = report.tests.filter(test => !test.skipped).length
    row.innerHTML = html`<summary><b class="${report.skipped ? '' : report.ok ? 'GET' : 'danger'}">${report.skipped ? '–' : report.ok ? '✓' : '✕'}</b>
      <span class="verb ${report.method}">${report.method}</span><span class="runName">${report.name}${report.iteration ? html` <small>${report.iteration}</small>` : ''}</span>
      <span>${report.status ?? (report.skipped ? t('Omitida') : t('Error'))}</span><span>${report.ms === undefined ? '' : report.ms + ' ms'}</span><span>${counted ? passed + '/' + counted : ''}</span></summary>`
    // El detalle se escribe al abrirlo: una ejecución larga puede tener miles de filas.
    row.ontoggle = () => {
      if (row.childElementCount > 1) return
      row.insertAdjacentHTML('beforeend', html`<div class="runDetail">${details(report)}</div>`)
    }
    if (!report.ok && $('#runRows').querySelectorAll('details[open]').length < 3) row.open = true
    $('#runRows').append(row)
  }
  start.onclick = async () => {
    problem('')
    const items = picked()
    const plan = {
      iterations: data?.rows.length ?? $('#runTimes').valueAsNumber,
      delay: $('#runDelay').valueAsNumber,
      failFast: $('#runStopFirst').checked,
      rows: data?.rows ?? []
    }
    try {
      checkPlan(plan)
    } catch (error) {
      return problem(error.message)
    }
    controller = new AbortController()
    const {signal} = controller
    reports = []
    started = new Date()
    $('#runSetup').hidden = true
    $('#runView').hidden = false
    $('#runRows').replaceChildren()
    $('#runState').textContent = t('Ejecutando…')
    running(true)
    const total = items.length * plan.iterations
    tiles(total)
    const run = begin({scripts: !!$('#runScripts')?.checked, keep: $('#runKeep')?.checked !== false})
    let state
    try {
      const ok = await runSteps(
        items,
        {...plan, signal},
        (r, report, iteration) => run(r, report, iteration, signal),
        report => {
          reports.push(report)
          if (!box.isConnected) return
          addRow(report)
          tiles(Math.max(total, reports.length))
        }
      )
      state = ok ? t('Terminó sin fallos') : t('Terminó con fallos')
    } catch (error) {
      state = signal.aborted ? t('Detenida') : error.message
    }
    if (!box.isConnected) return
    $('#runState').textContent = state
    start.textContent = t('Ejecutar de nuevo')
    running(false)
  }
  $('#runStop').onclick = () => controller.abort()
  $('#runBack').onclick = () => {
    $('#runSetup').hidden = false
    $('#runView').hidden = true
    for (const id of ['#runBack', ...reportButtons]) $(id).hidden = true
    refresh()
  }
  $('#runOnlyFailed').onchange = e => $('#runRows').classList.toggle('onlyFailed', e.target.checked)
  $('#runJunit').onclick = () =>
    download(collection.name + '.junit.xml', junit(collection.name, reports), 'application/xml')
  $('#runJson').onclick = () =>
    download(
      collection.name + '.run.json',
      JSON.stringify(
        {collection: collection.name, startedAt: started, ok: reports.every(r => r.ok), results: reports},
        null,
        2
      )
    )
  $('#runMarkdown').onclick = () => {
    const calls = reports.map(report => {
      const {name, iteration, status, reason, size, body, tests, logs, error, skipped, ok, ms} = report
      const request = options.requestOf(report)
      const response = status && {status, reason, bytes: size, body}
      const details = {request, response, tests, logs, error}
      return {
        name: name + (iteration ? ` [${iteration}]` : ''),
        ms,
        result: skipped ? t('Omitida') : ok ? t('Correcto') : t('Error'),
        details,
        issues: skipped ? [] : options.diagnose(details)
      }
    })
    const text = markdownReport({
      title: collection.name,
      facts: [
        [t('Resultado'), $('#runState').textContent],
        [t('Entorno'), environment],
        [t('Inicio'), started.toISOString()]
      ],
      calls,
      variables: options.variables()
    })
    download(collection.name + '.run.md', text, 'text/markdown')
  }
  // Al cerrar la ventana se detiene la ejecución.
  $('#modal').addEventListener('close', () => controller?.abort(), {once: true})
}
