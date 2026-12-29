import {language, t} from './i18n.js'
import {checkTarget, fields, loadPlan, maxRequests, gradeRules} from './load-plan.js'
import {generateTests, inferShape} from './generate-tests.js'
import {html, joinHtml} from './html.js'

const $ = selector => document.querySelector(selector)
const command = (body, signal) =>
  fetch('/load', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CuyMan-Language': language(),
      'X-CuyMan': $('meta[name=cuyman]').content
    },
    body: JSON.stringify(body),
    signal
  })

async function readProgress(response, render) {
  if (!response.ok) throw Error((await response.json()).error ?? t('No se pudo iniciar la carga.'))
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let pending = '',
    finished = false
  try {
    while (true) {
      const {done, value} = await reader.read()
      if (done) break
      pending += decoder.decode(value, {stream: true})
      const lines = pending.split('\n')
      pending = lines.pop()
      for (const line of lines) {
        const report = JSON.parse(line)
        if (report.error) throw Error(report.error)
        finished = report.state !== 'running'
        render(report)
      }
    }
    if (!finished) throw Error(t('Se interrumpió la conexión antes de completar la carga.'))
  } finally {
    reader.releaseLock()
  }
}

function generator({request, result, apply}) {
  const cases = request.responseCases ?? []
  const sample = result?.json && result.text.length <= 512000 ? result.text : ''
  const defaultSource = result ? 'observed' : cases.length ? '0' : 'custom'
  const host = $('#qaGenerator')
  host.innerHTML = html`<div class="toolLine">
    <label>${t('Generar desde')}<select id="qaSource">
      ${result ? html`<option value="observed">${t('Última respuesta')} · ${result.status}</option>` : ''}
      ${cases.map((c, i) => html`<option value="${i}">${t('Contrato')} · HTTP ${c.status}${c.status >= 400 ? ' · ' + t('Error') : ''}</option>`)}
      <option value="custom">${t('Ejemplo manual')}</option>
    </select></label>
    <label>${t('Estado esperado')}<input id="qaStatus" type="number" min="100" max="599"></label>
    <label>${t('Tiempo máximo (ms)')}<input id="qaBudget" type="number" min="1" max="120000" placeholder="${t('Opcional')}"></label>
    </div>
    <label id="qaSampleBox">${t('Ejemplo JSON opcional')}<textarea id="qaSample" spellcheck="false" placeholder="${t('{"id": 1, "nombre": "Ejemplo"}')}"></textarea></label>
    <div class="toolLine">
      <label class="toolCheck"><input type="checkbox" id="qaShape">${t('Validar estructura JSON')}</label>
      <label class="toolCheck"><input type="checkbox" id="qaMime">${t('Comprobar Content-Type JSON')}</label>
    </div>
    <p id="qaExplain"></p>
    <details open><summary>${t('Vista previa del script posterior')}</summary><pre id="qaPreview"></pre></details>
    <p class="danger" id="qaError" role="alert"></p>
    <div class="toolEnd"><button type="button" id="qaClone" class="outline">${t('Crear caso aparte')}</button>
    <button type="button" id="qaAdd" class="primary">${t('Añadir al script')}</button></div>
    <p>${t('Al añadir, se conservan tus pruebas. Un caso aparte abre un borrador con sus propias validaciones. Ajusta los datos para provocar el resultado esperado y guarda los cambios. Nada se envía desde aquí.')}</p>`
  const source = $('#qaSource'),
    status = $('#qaStatus'),
    body = $('#qaSample')
  const shape = $('#qaShape'),
    mime = $('#qaMime'),
    budget = $('#qaBudget')
  source.value = defaultSource
  let code
  function preview() {
    const c = cases[source.value]
    const acceptsBody = request.method !== 'HEAD' && ![204, 205, 304].includes(status.valueAsNumber)
    shape.disabled = !acceptsBody || (!!c && !c.json)
    mime.disabled = shape.disabled || !shape.checked
    $('#qaError').textContent = ''
    code = ''
    try {
      const json = !shape.disabled && shape.checked
      let rule = c?.rule
      if (json && !c && body.value.trim()) {
        let value
        try {
          value = JSON.parse(body.value)
        } catch {
          throw Error(t('El ejemplo no es JSON válido.'))
        }
        rule = inferShape(value)
      }
      code = generateTests({
        status: status.valueAsNumber,
        json,
        rule,
        contentType: mime.checked,
        thresholdMs: budget.value === '' ? undefined : budget.valueAsNumber
      })
    } catch (error) {
      $('#qaError').textContent = error.message
    }
    $('#qaPreview').textContent = code
    $('#qaAdd').disabled = $('#qaClone').disabled = !code
  }
  function choose() {
    const c = cases[source.value]
    const observed = source.value === 'observed'
    status.value = c?.status ?? (observed ? result.status : 200)
    status.disabled = !!c
    $('#qaSampleBox').hidden = !!c || request.method === 'HEAD'
    body.value = observed ? sample : ''
    shape.checked = c?.json ?? !!body.value
    mime.checked = shape.checked
    $('#qaExplain').textContent = c
      ? t(
          'Se usan los tipos y campos obligatorios declarados para este estado. Para probar un error, revisa el escenario en una copia.'
        )
      : t(
          'Las claves presentes en todos los objetos de la muestra se consideran obligatorias. Solo se copian nombres y tipos. Revisa la vista previa antes de compartir el script.'
        )
    preview()
  }
  source.onchange = choose
  body.oninput = () => {
    shape.checked = !!body.value.trim()
    preview()
  }
  for (const field of [status, budget, shape, mime]) field.oninput = preview
  for (const id of ['qaAdd', 'qaClone'])
    $('#' + id).onclick = () => {
      try {
        apply(code, status.valueAsNumber, id === 'qaClone')
      } catch (error) {
        $('#qaError').textContent = error.message
      }
    }
  choose()
}

const statusLabels = {
  success: t('Flujos correctos'),
  error: t('Flujos fallidos'),
  execution: t('Fallo de ejecución'),
  network: t('Conexión o ejecución'),
  size: t('Tamaño excedido'),
  timeout: t('Tiempo agotado'),
  input: t('Datos de entrada'),
  token: t('Token inválido'),
  threshold: t('Umbral superado'),
  tests: t('Pruebas fallidas'),
  skipped: t('Omitido por un script')
}
const label = status =>
  statusLabels[status] ??
  (String(status).startsWith('exit ') ? t('Salida {code}', {code: status.slice(5)}) : 'HTTP ' + status)
const duration = ms => (ms == null ? '—' : ms + ' ms')

function serviceTable(services, esc) {
  const rows = services.map(({method, name, stats: s, skipped, recovered, listErrors, thresholdMs, samples}, i) => {
    const outcomes = Object.entries(s.statuses).map(([code, count]) => label(code) + ' × ' + count)
    if (recovered) outcomes.push(t('Recuperados') + ' · ' + recovered)
    if (skipped) outcomes.push(t('Lista vacía') + ' × ' + skipped)
    if (listErrors) outcomes.push(t('Error de lista') + ' × ' + listErrors)
    const title = method + ' · ' + name
    const drill = samples?.length
    return html`<tr><th scope="row">${drill ? html`<button type="button" aria-expanded="false" aria-controls="attempts-${i}" data-attempts>${title}</button>` : title}
        <small>${outcomes.join(' · ') || t('Sin ejecutar')}</small></th>
      <td>${s.count}</td><td class="${s.errors ? 'danger' : ''}">${s.errors} <small>${s.errorPercent} %</small></td>
      <td>${duration(s.mean)}</td><td>${duration(s.p50)}</td><td>${duration(s.p95)}</td><td>${duration(s.p99)}</td><td>${duration(s.max)}</td>
      <td>${s.slow}<small>&gt; ${thresholdMs} ms</small></td></tr>${
        drill
          ? html`<tr id="attempts-${i}" hidden><td colspan="9">
      <div class="loadAttempts"><table><thead><tr><th>${t('Usuario')}</th><th>${t('Vuelta')}</th><th>${t('Elemento')}</th><th>${t('Intento')}</th><th>${t('Tiempo')}</th><th>${t('Resultado')}</th></tr></thead>
      <tbody>${[...samples]
        .sort((a, b) => Number(a.ok) - Number(b.ok))
        .map(
          a => html`<tr>
        <td>${a.user}</td><td>${a.iteration}</td><td>${a.item ?? '—'}</td><td>${a.attempt}</td><td>${duration(a.ms)}</td>
        <td class="${a.ok ? '' : 'danger'}">${label(a.status) + (a.issue && a.issue !== a.status ? ' · ' + label(a.issue) : '')}</td></tr>`
        )}</tbody></table></div>
      </td></tr>`
          : ''
      }`
  })
  return html`<div class="toolLine"><strong>${t('Servicios del flujo')}</strong><small>${services[0]?.samples ? t('Selecciona un servicio para ver los intentos, con los errores primero.') : t('Los reintentos cuentan por separado.')}</small></div>
    <div class="loadServices"><table><thead><tr><th>${t('Servicio')}</th><th>${t('Intentos')}</th><th>${t('Errores')}</th><th>${t('Media')}</th><th>p50</th><th>p95</th><th>p99</th><th>${t('Máx.')}</th><th>${t('Lentos')}</th></tr></thead>
    <tbody>${joinHtml(rows)}</tbody></table></div>`
}

function flowPreview(flow, esc) {
  const shell = flow.nodes.filter(n => n.type === 'bash')
  const requests = flow.nodes.filter(n => n.type === 'http' || (n.type === 'condition' && n.mode === 'refresh'))
  return html`<p>${t('Cada vuelta ejecuta el canvas actual desde el inicio, sin guardar cambios ni modificar cron. Máximo de 2 minutos, {users} intentos simultáneos y {max} intentos entre todos los servicios, ramas, listas y reintentos.', {users: fields.users.max, max: maxRequests})}</p>
    <details><summary>${t('Revisar destinos')} · ${requests.length} HTTP · ${shell.length} Bash</summary>
      ${requests.map(n => html`<div class="toolEndpoint">${n.name + ' · ' + n.method + ' ' + n.url.split(/[?#]/)[0]}</div>`)}</details>
    ${
      shell.length
        ? html`${shell.map(n => html`<div><b>${n.name}</b><pre>${n.command}</pre></div>`)}
      <label class="toolCheck"><input type="checkbox" id="loadBash">${t('Autorizo repetir estos comandos Bash con mi usuario.')}</label>`
        : ''
    }`
}

export const gradeLabels = {
  idle: t('Esperando'),
  good: t('Dentro del objetivo'),
  warn: t('Cerca del límite'),
  bad: t('Crítico')
}
export const gradeMarks = {idle: '…', good: '✓', warn: '!', bad: '✕'}

// Una sola carga de flujo visible en el canvas. Sigue activa aunque se cierre el detalle.
let session
export function closeFlowLoad() {
  const active = session
  session = undefined
  active?.end()
}
export function redrawFlowLoad() {
  session?.redraw()
}

export function flowLoadDialog(options) {
  if (session?.flowId === options.flow.id && session.running()) return session.detail()
  closeFlowLoad()
  options.dialog(
    t('Prueba de carga') + ' · ' + options.flow.name,
    html`<div class="toolStack wideTool" id="qaPanel"><div id="qaLoad" class="toolStack"></div></div>`
  )
  performancePanel(options)
}

const states = {
  budget: t('Límite de intentos'),
  running: t('En curso'),
  completed: t('Finalizada'),
  cancelled: t('Cancelada'),
  deadline: t('Límite de tiempo')
}
function display(report, esc, box) {
  const {stats: s, plan, state} = report
  const tiles = [
    [report.services ? t('Flujos/s') : t('Peticiones/s'), s.rps],
    [report.services ? t('Flujos fallidos') : t('Errores'), s.errors + ' · ' + s.errorPercent + ' %'],
    [t('Tiempo total'), (s.elapsedMs / 1000).toFixed(2) + ' s'],
    [t('Media'), duration(s.mean)],
    ['p50', duration(s.p50)],
    ['p90', duration(s.p90)],
    ['p95', duration(s.p95)],
    ['p99', duration(s.p99)],
    [t('Máximo'), duration(s.max)]
  ]
  const grade = state === 'completed' ? ' · ' + (report.ok ? t('Objetivo cumplido') : t('Revisar resultados')) : ''
  const outcomes = Object.entries(s.statuses).map(([status, count]) => {
    return html`<div><span>${label(status)}</span><progress value="${count}" max="${s.count}"></progress><b>${count}</b></div>`
  })
  box.innerHTML = html`<div class="toolLine"><strong role="status">${states[state]}${grade}</strong>
    <b>${s.count} / ${plan.total}</b></div><progress value="${s.count}" max="${plan.total}"></progress>
    <div class="loadTiles">${tiles.map(([k, v]) => html`<div>${k}<strong>${v}</strong></div>`)}</div>
    <div class="loadOutcomes">${joinHtml(outcomes)}</div>
    <p>${t(
      report.services
        ? '{n} por encima de {ms} ms. El objetivo exige p95 dentro del límite y cero flujos fallidos. Un intento recuperado sigue visible en el servicio.'
        : '{n} por encima de {ms} ms. El objetivo exige p95 dentro del límite y cero errores.',
      {n: s.slow, ms: plan.thresholdMs}
    )}</p>
    ${report.services ? serviceTable(report.services, esc) : ''}`
  for (const button of box.querySelectorAll('[data-attempts]')) {
    button.onclick = () => {
      const row = box.querySelector('#' + button.getAttribute('aria-controls'))
      row.hidden = !row.hidden
      button.setAttribute('aria-expanded', String(!row.hidden))
    }
  }
}

function performancePanel({prepareTarget, download, esc, hasScripts, flow, canvas, dialog}) {
  const host = $('#qaLoad')
  const q = selector => host.querySelector(selector)
  let payload
  try {
    if (!flow) {
      payload = prepareTarget()
      checkTarget(payload)
    }
  } catch (error) {
    host.textContent = error.message
    return
  }
  const target = payload && new URL(payload.url)
  const preview = flow
    ? flowPreview(flow, esc)
    : html`<div class="toolEndpoint">${payload.method + ' ' + target.origin + target.pathname + (target.search ? '?…' : '')}</div>
    <p>${t('Se repite la petición actual con sus variables ya resueltas.')} ${hasScripts ? t('Esta solicitud tiene scripts.') + ' ' : ''}${t('La carga omite scripts, pruebas y redirecciones. Duración máxima de dos minutos.')}</p>`
  host.innerHTML = html`${preview}
    <div class="loadInputs">${Object.entries(fields).map(
      ([key, f]) =>
        html`<label>${flow && key === 'iterations' ? t('Vueltas por usuario') : f.label}<input type="number" id="load-${key}" min="${f.min}" max="${f.max}" value="${f.initial}"></label>`
    )}</div>
    <p id="loadTotal"></p>
    <label class="toolCheck"><input type="checkbox" id="loadConsent">${flow ? t('Tengo permiso para probar este flujo y sus servicios.') : t('Tengo permiso para probar este servicio.')}${['GET', 'HEAD', 'OPTIONS'].includes(payload?.method) ? '' : ' ' + t('Entiendo que cada envío puede modificar datos.')}</label>
    ${canvas ? html`<p>${t('Los tiempos y errores de cada servicio se ven en directo sobre el canvas.')} ${t('Pulsa')} <b>${t('Ver en el canvas')}</b> ${t('durante la carga.')}</p>` : ''}
    <div class="toolEnd"><button type="button" id="loadDownload" class="outline" hidden>${t('Exportar JSON')}</button>
    ${canvas ? html`<button type="button" id="loadCanvas" class="outline" hidden>${t('Ver en el canvas')}</button>` : ''}
    <button type="button" id="loadStop" class="outline danger" hidden>${t('Detener')}</button>
    <button type="button" id="loadStart" class="primary">${t('Iniciar carga')}</button></div>
    <p id="loadError" role="alert" class="danger"></p><div id="loadResult" class="toolStack"></div>`
  const controls = Object.keys(fields).map(key => [key, q('#load-' + key)])
  const consent = q('#loadConsent'),
    start = q('#loadStart'),
    stop = q('#loadStop'),
    save = q('#loadDownload')
  const modal = $('#modal'),
    error = q('#loadError'),
    bash = q('#loadBash'),
    result = q('#loadResult')
  const inputs = [consent, bash, $('#qaGenerateTab'), ...controls.map(([, el]) => el)].filter(Boolean)
  const plan = () => loadPlan(Object.fromEntries(controls.map(([k, input]) => [k, input.valueAsNumber])))
  // Mientras el detalle está en el canvas, el panel sigue vivo fuera del documento.
  let docked = false,
    running = false,
    last,
    outcome,
    controller
  const alive = () => host.isConnected || docked
  const live = canvas && liveCanvas()
  function refresh() {
    start.disabled = true
    error.textContent = ''
    try {
      const config = plan()
      q('#loadTotal').textContent = flow
        ? t(
            '{total} ejecuciones · {users} usuarios × {iterations} vueltas. El p95 objetivo corresponde al flujo completo.',
            {total: config.total, users: config.users, iterations: config.iterations}
          )
        : t('{total} peticiones · {users} usuarios × {iterations} envíos.', {
            total: config.total,
            users: config.users,
            iterations: config.iterations
          }) + (config.total > 1 ? ' ' + t('Se usarán las mismas credenciales en todas las peticiones.') : '')
      start.disabled = !consent.checked || (bash !== null && !bash.checked)
    } catch (e) {
      q('#loadTotal').textContent = ''
      error.textContent = e.message
    }
  }
  function resetConsent() {
    consent.checked = false
    if (bash) bash.checked = false
    refresh()
  }
  for (const [, input] of controls) input.oninput = resetConsent
  if (bash) bash.onchange = refresh
  consent.onchange = refresh
  refresh()

  function liveCanvas() {
    const panel = host.closest('#qaPanel'),
      title = $('#dialogForm h2')?.textContent ?? t('Prueba de carga')
    function dock() {
      const box = canvas.dock()
      if (!box || !last) return
      box.hidden = false
      if (!box.firstChild) {
        box.innerHTML = html`<div class="toolLine"><strong role="status" data-dock="state"></strong><b data-dock="count"></b><span class="grow"></span>
          <button type="button" class="outline danger" data-dock="stop">${t('Detener')}</button>
          <button type="button" class="outline" data-dock="detail">${t('Ver detalle')}</button>
          <button type="button" class="square" data-dock="close" title="${t('Quitar resultados del canvas')}" aria-label="${t('Quitar resultados del canvas')}">×</button></div>
          <progress data-dock="progress"></progress><p class="danger" data-dock="error"></p>
          <div class="loadLegend" title="${t(
            'Verde: p95 bajo el {warn} % del objetivo y sin errores ni lentos. Ámbar: p95 sobre el {warn} %, lentos o errores recuperados o aislados. Rojo: p95 fuera del objetivo o al menos un {bad} % de errores sin recuperar.',
            {warn: gradeRules.warnRatio * 100, bad: gradeRules.badErrorPercent}
          )}"><span data-load="good"><i aria-hidden="true">${gradeMarks.good}</i>${gradeLabels.good}</span>
          <span data-load="warn"><i aria-hidden="true">${gradeMarks.warn}</i>${gradeLabels.warn}</span>
          <span data-load="bad"><i aria-hidden="true">${gradeMarks.bad}</i>${gradeLabels.bad}</span></div>`
        box.onclick = e => {
          const action = e.target.closest('[data-dock]')?.dataset.dock
          if (action === 'stop') stop.click()
          if (action === 'detail') detail()
          if (action === 'close') closeFlowLoad()
        }
      }
      const part = name => box.querySelector(`[data-dock=${name}]`)
      const state = running ? 'running' : (outcome ?? last.state)
      const s = last.stats
      part('state').textContent =
        t('Carga') +
        ' · ' +
        states[state] +
        (state === 'completed' ? ' · ' + (last.ok ? t('Objetivo cumplido') : t('Revisar resultados')) : '')
      part('count').textContent = s.count + ' / ' + last.plan.total
      part('progress').max = last.plan.total
      part('progress').value = s.count
      part('error').textContent = running ? '' : error.textContent
      part('stop').hidden = !running
      part('stop').disabled = stop.disabled
      part('close').hidden = running
    }
    function toCanvas() {
      if (docked) return
      docked = true
      panel.remove()
      if (modal.open) modal.close()
      dock()
    }
    function detail() {
      if (!docked) return
      dialog(title, html`<div id="qaSlot"></div>`)
      $('#qaSlot').replaceWith(panel)
      docked = false
      const box = canvas.dock()
      if (box) box.hidden = true
    }
    // Cerrar el detalle detiene una carga en curso, pero deja sus resultados en el canvas.
    function closed() {
      if (docked || !modal.contains(panel)) return
      if (running) controller.abort()
      if (last) toCanvas()
      else closeFlowLoad()
    }
    modal.addEventListener('close', closed)
    function end() {
      if (running) controller.abort()
      modal.removeEventListener('close', closed)
      if (modal.open && modal.contains(panel)) modal.close()
      docked = false
      const box = canvas.dock()
      if (box) {
        box.hidden = true
        box.replaceChildren()
      }
      canvas.onClear()
    }
    session = {
      flowId: flow.id,
      running: () => running,
      detail,
      end,
      redraw: () => {
        if (docked) dock()
      }
    }
    return {dock, toCanvas}
  }

  start.onclick = async () => {
    if (start.disabled || start.hidden) return
    const config = plan()
    const id = crypto.randomUUID()
    controller = new AbortController()
    const run = controller
    const close = () => {
      if (!docked && (!modal.open || !host.isConnected)) run.abort()
    }
    modal.addEventListener('close', close)
    running = true
    last = outcome = undefined
    canvas?.onClear()
    stop.hidden = stop.disabled = false
    save.hidden = start.hidden = true
    result.replaceChildren()
    for (const input of inputs) input.disabled = true
    stop.onclick = async () => {
      stop.disabled = true
      if (docked) live.dock()
      try {
        const response = await command({id, action: 'stop'})
        if (!response.ok) run.abort()
      } catch {
        run.abort()
      }
    }
    const view = q('#loadCanvas')
    if (view) view.onclick = () => live.toCanvas()
    try {
      const response = await command(
        {action: 'start', id, plan: config, payload, flow, allowBash: bash?.checked, confirmed: true},
        run.signal
      )
      await readProgress(response, report => {
        if (!alive() || run.signal.aborted) return
        last = report
        display(report, esc, result)
        if (view) view.hidden = false
        canvas?.onReport(report)
        if (docked) live.dock()
        if (report.samples) {
          save.hidden = false
          save.onclick = () => download('carga-cuyman.json', JSON.stringify(report, null, 2))
        }
      })
    } catch (e) {
      run.abort()
      outcome = 'cancelled'
      error.textContent = e.name === 'AbortError' ? t('Carga detenida.') : e.message
    } finally {
      modal.removeEventListener('close', close)
      running = false
      if (alive()) {
        for (const input of inputs) input.disabled = false
        stop.hidden = true
        start.hidden = false
        consent.checked = false
        if (bash) bash.checked = false
        start.disabled = true
        if (docked) live.dock()
      }
    }
  }
}

export function testingDialog(options) {
  options.dialog(
    t('Pruebas') + ' · ' + options.request.name,
    html`<div class="toolStack wideTool" id="qaPanel">
    <div class="toolLine"><button type="button" id="qaGenerateTab">${t('Generar pruebas')}</button>
      <button type="button" id="qaLoadTab">${t('Prueba de carga')}</button></div>
    <div id="qaGenerator" class="toolStack"></div><div id="qaLoad" class="toolStack" hidden></div>
    </div>`
  )
  let ready = false
  function select(load) {
    $('#qaGenerator').hidden = load
    $('#qaLoad').hidden = !load
    $('#qaGenerateTab').classList.toggle('selectedTool', !load)
    $('#qaLoadTab').classList.toggle('selectedTool', load)
    if (load && !ready) {
      performancePanel(options)
      ready = true
    }
  }
  $('#qaGenerateTab').onclick = () => select(false)
  $('#qaLoadTab').onclick = () => select(true)
  generator(options)
  select(false)
}
