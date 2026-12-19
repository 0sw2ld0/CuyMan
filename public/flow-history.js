// Historial de ejecución, tiempos en los nodos, reejecución de fallidos y programación con cron.
import {$, progress, time, modeLabel, originLabel, states} from './flow-labels.js'
import {routes} from './flow-vars.js'
import {branchSteps} from './flow-guides.js'
import {retryEditor} from './retry-editor.js'

export function flowHistory(ctx) {
  const {api, apply, command, description, dialog, esc, icon, mark, node, notify, option, root} = ctx
  function cron() {
    dialog(
      'Programar con cron',
      `<label class="wfCheck"><input type="checkbox" id="cronOn" ${ctx.current.enabled ? 'checked' : ''}>Activar horario</label>
      <label>Expresión cron<input id="cronExpr" value="${esc(ctx.current.cron)}" required></label>
      <p>Minuto · Hora · Día del mes · Mes · Día de la semana</p>
      <div class="menu">${[
        ['*/5 * * * *', 'Cada 5 min'],
        ['0 * * * *', 'Cada hora'],
        ['0 9 * * 1-5', 'Lun–vie 9:00']
      ]
        .map(([v, t]) => `<button type="button" class="outline" data-cron="${v}">${t}</button>`)
        .join('')}</div>
      <label>Zona horaria<input id="cronZone" value="${esc(ctx.current.zone)}" required></label>
      <label>Tiempo máximo por paso en segundos (HTTP hasta 120)<input type="number" min="1" max="3600" required id="cronTimeout" value="${ctx.current.timeout}"></label>
      <label class="wfCheck"><input type="checkbox" id="cronMac" ${ctx.current.mac ? 'checked' : ''} ${ctx.status.mac ? '' : 'disabled'}>Notificaciones de macOS</label>
      <p>${ctx.status.background ? 'Segundo plano activo. El cron funciona con CuyMan cerrado mientras tu sesión esté abierta y la Mac despierta.' : 'Mantén activo el servidor.' + (ctx.status.mac ? ' Para los puertos 4177 y 4178 puedes instalar el agente con cuyman background install.' : '')}</p>
      <p>Guarda el flujo para aplicar los cambios. Se omiten ejecuciones simultáneas del mismo flujo.</p>`,
      'Aplicar',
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

  function timings() {
    const latest = ctx.events.find(e => e.flow === ctx.current.id)
    if ($('#wfTest')) {
      $('#wfTest').innerHTML = ctx.testing
        ? icon('close', 15) + 'Cancelar prueba'
        : icon('send', 15) + (node(ctx.selected).forEach ? 'Probar primero' : 'Probar servicio')
      $('#wfResponse').disabled = !ctx.available(node(ctx.selected))
    }
    root.querySelectorAll('.wfNode').forEach(el => {
      const e = latest && ctx.events.find(e => e.run === latest.run && e.node === el.dataset.node)
      el.querySelector('.wfJson').hidden = !ctx.available(node(el.dataset.node))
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
        ? '↻ Reejecutar ramas fallidas (' + latest.failed.length + ')'
        : '↻ Reejecutar ramas fallidas'
      $('#wfNodeRetry').disabled = busy
    }
  }

  function retryBranches(id) {
    if (ctx.dirty) return notify('Guarda o descarta los cambios antes de reejecutar ramas.')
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
            const steps = branchSteps(ctx.current, fork, key)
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

  const failedGroups = () => ctx.status.pending?.filter(g => g.flow === ctx.current.id) ?? []

  function retryDialog(preferred) {
    const groups = failedGroups()
    if (!groups.length) return notify('Ya no hay elementos pendientes.')
    if (ctx.dirty) return notify('Guarda o descarta los cambios antes de volver a ejecutar los fallidos.')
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
    $('#wfRetry').textContent = '↻ Reejecutar fallidos (' + pendingCount + ')'
    $('#wfRun').innerHTML = active ? icon('close') + 'Detener' : icon('send') + 'Ejecutar'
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
          (next ? ' · Siguiente inicio ' + time(next) : ' · Guarda para activar')
        : 'Ejecución manual') +
        '   ·   Avisos en CuyMan' +
        (ctx.current.mac ? ' y macOS' : '') +
        (ctx.status.background ? '   ·   Segundo plano activo' : ctx.current.enabled ? '   ·   Cron local' : '')
    const history = ctx.events.filter(e => e.flow === ctx.current.id)
    const count = new Set(history.map(e => e.run)).size
    $('#wfCount').textContent = count + (count === 1 ? ' ejecución' : ' ejecuciones')
    const box = $('#wfEvents')
    if (box.dataset.key !== ctx.current.id + '-' + history[0]?.id) {
      box.dataset.key = ctx.current.id + '-' + history[0]?.id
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
                $('#wfHistoryJson').onclick = () => ctx.showResponse(node(e.node), undefined, undefined, e)
              if ($('#wfRetryGroup')) $('#wfRetryGroup').onclick = () => retryDialog(group.id)
            } catch (e) {
              notify(e.message)
            }
          })
      )
    }
    timings()
  }

  return {refresh, cron, retryDialog, retryBranches, timings, refreshBranchButtons}
}
