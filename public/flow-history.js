// Historial de ejecución, tiempos en los nodos, reejecución de fallidos y programación con cron.
import {$, progress, time, modeLabel, originLabel, states} from './flow-labels.js'
import {routes} from './flow-vars.js'
import {branchSteps} from './flow-guides.js'
import {retryEditor} from './retry-editor.js'
import {bindCall, callView, doctorView} from './flow-call.js'
import {diagnose} from './flow-doctor.js'
import {sourceOf} from './flow-requests.js'
import {flowCall} from './mock-capture.js'
import {html, joinHtml} from './html.js'
import {t} from './i18n.js'

// «2 de 3» sin plantilla: una clave «{n} de {total}» encajaría con cualquier mensaje que contenga « de ».
const of = (n, total) => n + ' ' + t('de') + ' ' + total

export function flowHistory(ctx) {
  const {api, apply, command, description, dialog, esc, icon, mark, node, notify, option, root} = ctx
  function cron() {
    dialog(
      t('Programar con cron'),
      html`<label class="wfCheck"><input type="checkbox" id="cronOn" ${ctx.current.enabled ? 'checked' : ''}>${t('Activar horario')}</label>
      <label>${t('Expresión cron')}<input id="cronExpr" value="${ctx.current.cron}" required></label>
      <p>${t('Minuto · Hora · Día del mes · Mes · Día de la semana')}</p>
      <div class="menu">${[
        ['*/5 * * * *', t('Cada 5 min')],
        ['0 * * * *', t('Cada hora')],
        ['0 9 * * 1-5', t('Lun–vie 9:00')]
      ].map(([v, label]) => html`<button type="button" class="outline" data-cron="${v}">${label}</button>`)}</div>
      <label>${t('Zona horaria')}<input id="cronZone" value="${ctx.current.zone}" required></label>
      <label>${t('Tiempo máximo por paso en segundos (HTTP hasta 120)')}<input type="number" min="1" max="3600" required id="cronTimeout" value="${ctx.current.timeout}"></label>
      <label class="wfCheck"><input type="checkbox" id="cronMac" ${ctx.current.mac ? 'checked' : ''} ${ctx.status.mac ? '' : 'disabled'}>${t('Notificaciones de macOS')}</label>
      <p>${ctx.status.background ? t('Segundo plano activo. El cron funciona con CuyMan cerrado mientras tu sesión esté abierta y la Mac despierta.') : t('Mantén activo el servidor.') + (ctx.status.mac ? ' ' + t('Para los puertos 4177 y 4178 puedes instalar el agente con cuyman background install.') : '')}</p>
      <p>${t('Guarda el flujo para aplicar los cambios. Se omiten ejecuciones simultáneas del mismo flujo.')}</p>`,
      t('Aplicar'),
      () => {
        Object.assign(ctx.current, {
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

  // Reescribir un botón mientras se pulsa haría perder el clic, y en marcha se actualiza varias veces por segundo.
  const painted = new WeakMap()
  function paint(el, markup) {
    const text = String(markup)
    if (painted.get(el) === text) return
    painted.set(el, text)
    el.innerHTML = markup
  }

  // Qué hace cada paso ahora mismo, o cómo terminó en la última ejecución.
  const landed = new Map() // Último resultado animado de cada paso, para no repetirlo al redibujar.
  let ticking
  function timings() {
    clearTimeout(ticking)
    const latest = ctx.events.find(e => e.flow === ctx.current.id)
    const live = ctx.status.running.includes(ctx.current.id)
    const now = Date.now()
    if ($('#wfTest')) {
      paint(
        $('#wfTest'),
        ctx.testing
          ? html`${icon('close', 15)}${t('Cancelar prueba')}`
          : html`${icon('send', 15)}${node(ctx.selected).forEach ? t('Probar primero') : t('Probar servicio')}`
      )
      $('#wfResponse').disabled = !ctx.available(node(ctx.selected))
    }
    let busy = false
    root.querySelectorAll('.wfNode').forEach(el => {
      const id = el.dataset.node
      const e = latest && ctx.events.find(e => e.run === latest.run && e.node === id)
      const test = ctx.testing?.step.id === id ? ctx.testing.step : undefined
      const active = !!test || (live && (['start', 'retrying'].includes(e?.state) || e?.active > 0))
      busy ||= active
      el.querySelector('.wfJson').hidden = !ctx.available(node(id))
      const seconds = active ? Math.floor((now - (test ?? e).time) / 1000) : 0
      const timing = el.querySelector('.wfTiming')
      timing.textContent = test
        ? seconds + ' s'
        : e?.completed != null
          ? e.completed + '/' + e.total
          : progress(e) || (active ? seconds + ' s' : e?.ms != null ? e.ms + ' ms' : '')
      timing.title =
        !test && e?.completed != null
          ? t('{completed} terminadas · {active} en curso · {errors} errores', {
              completed: e.completed,
              active: e.active,
              errors: e.errors
            })
          : active
            ? t('En curso')
            : ''
      el.dataset.state = test ? 'start' : e?.errors ? 'error' : e?.slow || e?.slowCount ? 'slow' : e?.state || ''
      el.classList.toggle('wfRunning', active)
      if (active) el.classList.remove('wfLanded')
      el.setAttribute('aria-busy', String(active))
      el.querySelector('.wfPulse').hidden = !active && (!e || e.state === 'start')
      if (active || !e || e.state === 'start' || landed.get(id) === e.id) return
      landed.set(id, e.id)
      if (now - e.time < 2000) el.classList.add('wfLanded')
    })
    if (busy) ticking = setTimeout(timings, 500)
  }

  const branchGroups = () => ctx.status.branchRetries?.filter(g => g.flow === ctx.current.id) ?? []

  function refreshBranchButtons() {
    const groups = branchGroups(),
      busy = ctx.status.running.includes(ctx.current.id)
    $('#wfRetryBranches').hidden = !groups.length
    $('#wfRetryBranches').disabled = busy
    if ($('#wfNodeRetry')) {
      const latest = groups.find(g => g.node === ctx.selected)
      $('#wfNodeRetry').hidden = !latest
      $('#wfNodeRetry').textContent = latest
        ? t('↻ Reejecutar ramas fallidas ({n})', {n: latest.failed.length})
        : t('↻ Reejecutar ramas fallidas')
      $('#wfNodeRetry').disabled = busy
    }
  }

  function retryBranches(id) {
    if (ctx.dirty) return notify(t('Guarda o descarta los cambios antes de reejecutar ramas.'))
    const groups = branchGroups().filter(g => !id || g.node === id)
    if (!groups.length) return notify(t('Ya no quedan ramas fallidas.'))
    let group
    dialog(
      t('Reejecutar ramas fallidas'),
      html`<label>${t('Paralelo y ejecución')}<select id="wfBranchRun">
      ${joinHtml(groups.map((g, i) => option(i, (node(g.node)?.name ?? t('Paralelo')) + ' · ' + time(g.time) + ' · ' + of(g.failed.length, g.total) + ' · ' + g.run.slice(0, 6), 0)))}
      </select></label><div id="wfRetryChoices"></div>
      <p>${t('Se ejecutarán las ramas marcadas desde su inicio hasta la unión. Se conservan los resultados correctos y no se ejecutan los pasos posteriores a la unión.')}</p>
      <p>${t('Revisa las operaciones que podrían repetirse dentro de cada rama.')}</p>`,
      t('Reejecutar selección'),
      () => {
        const selection = Array.from(document.querySelectorAll('#wfRetryChoices input:checked'), b => b.value)
        if (!selection.length) throw Error(t('Selecciona una rama fallida.'))
        command('retryBranches', {group: group.id, start: group.node, selection})
      }
    )
    function show() {
      group = groups[Number($('#wfBranchRun').value)]
      const fork = node(group.node)
      const choices = $('#wfRetryChoices')
      const submit = $('#dialogForm .primary')
      if (!fork || fork.type !== 'parallel') {
        choices.textContent = t('Restaura el paralelo original para reintentar.')
        submit.disabled = true
        return
      }
      choices.innerHTML = html`${joinHtml(
        group.failed.map(({key, status}) => {
          const first = node(routes(fork)[key])
          const steps = branchSteps(ctx.current, fork, key)
          const bash = steps ? [...steps].filter(s => s.type === 'bash') : []
          return html`<div><label><input type="checkbox" value="${key}" checked>
          <b>${t('Rama {key}', {key})}</b> ${first?.name || t('Sin destino')}<span>${status ?? '—'}</span></label>
          ${bash.map(n => html`<p>Bash · ${n.name}</p><pre class="wfPreview">${n.command}</pre>`)}</div>`
        })
      )}${group.volatile ? html`<p>${t('Disponible solo mientras el agente siga activo.')}</p>` : ''}`
      const count = () => {
        const size = choices.querySelectorAll('input:checked').length
        submit.disabled = !size
        submit.textContent = t('Reejecutar selección ({n})', {n: size})
      }
      choices.onchange = count
      count()
    }
    $('#wfBranchRun').onchange = show
    show()
  }

  // Borra lo registrado en esta Mac. No cambia el flujo ni su programación.
  function clearHistory() {
    const own = ctx.events.filter(e => e.flow === ctx.current.id).length
    const waiting = failedGroups().length + branchGroups().length
    if (!ctx.events.length && !waiting) return notify(t('No hay ejecuciones que borrar.'))
    dialog(
      t('Borrar historial'),
      html`<label>${t('Qué borrar')}<select id="wfClearScope"><option value="" ${own || waiting ? 'selected' : ''}>${t('Las ejecuciones de «{name}»', {name: ctx.current.name})}</option>
        <option value="all" ${own || waiting ? '' : 'selected'}>${t('Las de todos los flujos')}</option></select></label>
      <label class="wfCheck"><input type="checkbox" id="wfClearPending">${t('Borrar también los fallidos pendientes de reejecutar')}</label>
      <p>${t('Se borran los estados, tiempos, cuerpos y respuestas guardados. No se puede deshacer. Los flujos y sus horarios no cambian.')}</p>`,
      t('Borrar'),
      () => {
        command('clearHistory', {
          all: $('#wfClearScope').value === 'all',
          pending: $('#wfClearPending').checked
        })
      }
    )
  }

  // Un paso, o todos los de una ejecución en el orden en que ocurrieron.
  function exportRun(e, rows) {
    const steps = rows.map(({event, details}) => ({
      name: [
        event.step,
        progress(event),
        event.branch && t('Rama {key}', {key: event.branch}),
        event.maxAttempts > 1 && t('Intento {n}/{total}', {n: event.attempt, total: event.maxAttempts})
      ]
        .filter(Boolean)
        .join(' · '),
      ms: event.ms,
      result: states[event.state],
      details,
      issues: diagnose(event, details, {flow: ctx.current, node: node(event.node), db: ctx.db})
    }))
    const name = e.node ? e.name + ' · ' + e.step : e.name
    ctx.openReport(name, {
      title: name,
      facts: [
        [t('Resultado'), states[e.state]],
        [t('Origen'), originLabel(e)],
        [t('Entorno'), rows.map(({details}) => details?.setup?.environment).find(Boolean)],
        [t('Inicio'), new Date(e.started ?? rows[0].event.started ?? e.time).toISOString()],
        [t('Duración'), e.ms != null ? e.ms + ' ms' : null]
      ],
      calls: steps
    })
  }
  async function exportLast() {
    try {
      const last = ctx.events.find(e => e.flow === ctx.current.id && !e.node)
      const {event, steps} = last ? await api('detail', {id: last.id}) : {}
      if (!steps?.length) return notify(t('Ejecuta el flujo antes de exportarlo.'))
      exportRun(event, steps)
    } catch (e) {
      notify(e.message)
    }
  }

  const failedGroups = () => ctx.status.pending?.filter(g => g.flow === ctx.current.id) ?? []

  function retryDialog(preferred) {
    const groups = failedGroups()
    if (!groups.length) return notify(t('Ya no hay elementos pendientes.'))
    if (ctx.dirty) return notify(t('Guarda o descarta los cambios antes de volver a ejecutar los fallidos.'))
    retryEditor({
      groups,
      preferred,
      flow: ctx.current,
      api: api,
      apply: apply,
      dialog: dialog,
      esc: esc,
      time,
      option: option,
      notify: notify,
      modeLabel
    })
  }

  function refresh() {
    const active = ctx.status.running.includes(ctx.current.id)
    refreshBranchButtons()
    const pendingCount = failedGroups().reduce((sum, g) => sum + g.count, 0)
    $('#wfRetry').hidden = !pendingCount
    $('#wfRetry').disabled = active
    $('#wfRetry').textContent = t('↻ Reejecutar fallidos ({n})', {n: pendingCount})
    paint($('#wfRun'), active ? html`${icon('close')}${t('Detener')}` : html`${icon('send')}${t('Ejecutar')}`)
    $('#wfSave').disabled = active
    $('#wfLoad').disabled = active
    if ($('#wfRunFrom')) $('#wfRunFrom').disabled = active
    $('#wfDelete').disabled = active
    const next = ctx.status.next[ctx.current.id]
    $('#wfInfo').textContent =
      ctx.status.warning ||
      (ctx.current.enabled
        ? 'Cron · ' +
          ctx.current.cron +
          ' · ' +
          ctx.current.zone +
          ' · ' +
          (next ? t('Siguiente inicio {time}', {time: time(next)}) : t('Guarda para activar'))
        : t('Ejecución manual')) +
        '   ·   ' +
        (ctx.current.mac ? t('Avisos en CuyMan y macOS') : t('Avisos en CuyMan')) +
        (ctx.status.background
          ? '   ·   ' + t('Segundo plano activo')
          : ctx.current.enabled
            ? '   ·   ' + t('Cron local')
            : '')
    const history = ctx.events.filter(e => e.flow === ctx.current.id)
    $('#wfClear').disabled = active
    $('#wfReport').disabled = !history.length
    const count = new Set(history.map(e => e.run)).size
    $('#wfCount').textContent = t(count === 1 ? '{n} ejecución' : '{n} ejecuciones', {n: count})
    const box = $('#wfEvents')
    if (box.dataset.key !== ctx.current.id + '-' + history[0]?.id) {
      box.dataset.key = ctx.current.id + '-' + history[0]?.id
      box.innerHTML =
        joinHtml(
          history.map(
            e => html`<button data-log="${e.id}">
        <span>${time(e.time)}</span><span>${originLabel(e)}</span>
        <b class="clip">${progress(e) ? html`${progress(e)} · ` : ''}${e.step || e.name}${e.branchAttempts > 1 ? html` · ${e.branch} ${e.branchAttempt}/${e.branchAttempts}` : ''}${e.maxAttempts > 1 ? ' · ' + t('Intento {n}/{total}', {n: e.attempt, total: e.maxAttempts}) : ''}</b>
        <span>${e.status ?? '—'}</span><span>${e.ms != null ? e.ms + ' ms' : '—'}</span>
        <strong class="${e.slow ? 'slow' : e.state}">${e.state === 'retrying' ? states.retrying : e.slow ? t('Lento · {ms} ms', {ms: e.threshold}) : states[e.state]}</strong>${icon('right', 14)}</button>`
          )
        ) || html`<p class="muted">${t('Aquí verás el estado, el tiempo y los detalles de cada paso.')}</p>`
      box.querySelectorAll('button').forEach(
        b =>
          (b.onclick = async () => {
            try {
              const {event: e, details, steps} = await api('detail', {id: b.dataset.log})
              if (!e) throw new Error(t('Este registro ya no está disponible.'))
              const info = JSON.stringify({evento: e, detalle: details, pasos: steps}, null, 2)
              const group = failedGroups().find(g => g.run === (e.retryOf || e.run) && (!e.node || g.node === e.node))
              const fields = [
                [t('Origen'), originLabel(e)],
                [t('Programación'), e.scheduled ? e.cron + ' · ' + e.zone : t('Desactivada')],
                [t('Rama'), e.branch],
                [t('Intento de rama'), e.branchAttempts > 1 ? of(e.branchAttempt, e.branchAttempts) : null],
                [t('Espera de rama'), e.branchAttempts > 1 ? e.branchDelayMs + ' ms' : null],
                [
                  t('Intentos por rama'),
                  details?.attempts &&
                    Object.entries(details.attempts)
                      .map(([key, count]) => key + ' × ' + count)
                      .join(' · ')
                ],
                [t('Intento'), e.attempt ? of(e.attempt, e.maxAttempts) : null],
                [t('Espera entre intentos'), e.maxAttempts > 1 ? e.retryDelayMs + ' ms' : null],
                [t('Inicio'), time(e.started ?? e.time)],
                [t('Fin'), e.started ? time(e.time) : null],
                [t('Duración'), e.ms != null ? e.ms + ' ms' : null],
                [t('Umbral'), e.threshold ? e.threshold + ' ms' : null],
                [t('Estado'), e.status],
                [t('Elemento'), progress(e)],
                [t('Ramas ejecutadas'), details?.executed?.join(', ')],
                [t('Ejecución'), e.concurrency ? modeLabel(e.concurrency) : null],
                [t('Terminadas'), e.completed],
                [t('En curso'), e.active],
                [t('Errores acumulados'), e.errors],
                [t('Respuestas lentas acumuladas'), e.slowCount],
                [t('Decisión'), details?.route || details?.action],
                [t('Motivo'), details?.error || details?.reason],
                [t('Siguiente paso'), e.node && e.started ? e.next || t('Finalizar') : null],
                [
                  t('Ruta seguida'),
                  steps?.map(s => s.event.step + (progress(s.event) ? ' ' + progress(s.event) : '')).join(' → ')
                ]
              ]
              const doctor = row =>
                diagnose(row.event, row.details, {flow: ctx.current, node: node(row.event.node), db: ctx.db})
              // Llamadas HTTP en el orden en que ocurrieron, para simularlas.
              const calls = (e.node ? [{event: e, details}] : (steps ?? []))
                .filter(row => row.details?.request)
                .map(row => flowCall(row))
              const report = e.state === 'start' && e.node ? [] : e.node ? [{event: e, details}] : (steps ?? [])
              const source = node(e.node)?.request && sourceOf(node(e.node), ctx.db)
              dialog(
                e.step || e.name,
                html`<div class="wideTool"></div><p>${description(e)}</p>
            ${group ? html`<button type="button" class="outline" id="wfRetryGroup">${t('Reejecutar fallidos de este servicio ({n})', {n: group.count})}</button>` : ''}
            ${['http', 'join'].includes(node(e.node)?.type) && typeof details?.response?.body === 'object' && details.response.body !== null ? html`<button type="button" class="outline" id="wfHistoryJson">${icon('braces')}${t('Ver JSON y vincular campos')}</button>` : ''}
            ${
              e.state === 'start'
                ? ''
                : e.node
                  ? html`${details ? doctorView([{issues: doctor({event: e, details})}], t('No se detectó ningún problema de configuración.')) : ''}${callView(e, details, node(e.node))}`
                  : steps?.length
                    ? html`${doctorView(
                        steps.map(row => ({name: row.event.step, issues: doctor(row)})),
                        t('No se detectó ningún problema de configuración.')
                      )}<section class="wfExchange"><h3>${t('Respuestas de los pasos')}</h3>${steps.map(
                        row =>
                          html`<details class="wfStepAnswer"><summary><b>${row.event.step}${progress(row.event) ? ' ' + progress(row.event) : ''}</b> <span>${row.event.status ?? '—'}</span> <strong class="${row.event.state}">${states[row.event.state]}</strong></summary>${callView(row.event, row.details, node(row.event.node))}</details>`
                      )}</section>`
                    : ''
            }
            <details><summary>${t('Datos de la ejecución')}</summary><div class="wfDetails">${fields
              .filter(([, v]) => v != null && v !== '')
              .map(([k, v]) => html`<span>${k}</span><b>${v}</b>`)}</div></details>
            <details><summary>${t('Registro completo en JSON')}</summary><textarea readonly id="preview" aria-label="${t('Detalle de ejecución')}">${info}</textarea></details>
            ${source ? html`<button type="button" class="outline" id="wfCallOpen">${icon('edit')}${t('Abrir solicitud')}</button>` : ''}
            ${calls.length ? html`<button type="button" class="outline" id="wfMock">${icon('terminal')}${e.node ? t('Crear mock de esta llamada') : t('Crear mocks de esta ejecución')}</button>` : ''}
            ${report.length ? html`<button type="button" class="outline" id="wfExport">${icon('report')}${e.node ? t('Exportar este paso a Markdown') : t('Exportar la ejecución a Markdown')}</button>` : ''}
            <button type="button" class="outline" id="wfClearRun">${icon('trash')}${t('Borrar esta ejecución')}</button>`,
                t('Descargar JSON'),
                () => {
                  const a = document.createElement('a')
                  a.href = URL.createObjectURL(new Blob([info], {type: 'application/json'}))
                  a.download = 'CuyMan-' + e.id + '.json'
                  a.click()
                  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
                }
              )
              bindCall($('#dialogForm'))
              if ($('#wfExport')) $('#wfExport').onclick = () => exportRun(e, report)
              if ($('#wfMock'))
                $('#wfMock').onclick = () => {
                  $('#modal').close()
                  ctx.openMock(calls)
                }
              if ($('#wfCallOpen'))
                $('#wfCallOpen').onclick = () => {
                  $('#modal').close()
                  ctx.openRequest(source.r, source.c.id)
                }
              if ($('#wfHistoryJson'))
                $('#wfHistoryJson').onclick = () => ctx.showResponse(node(e.node), undefined, undefined, e)
              $('#wfClearRun').onclick = () => {
                $('#modal').close()
                command('clearHistory', {run: e.run})
              }
              if ($('#wfRetryGroup')) $('#wfRetryGroup').onclick = () => retryDialog(group.id)
            } catch (e) {
              notify(e.message)
            }
          })
      )
    }
    timings()
  }

  return {refresh, cron, clearHistory, exportLast, retryDialog, retryBranches, timings, refreshBranchButtons}
}
