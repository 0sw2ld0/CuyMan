// Dibujo del canvas: nodos, conexiones y resultados de la prueba de carga.
import {$, title, modeLabel, controlHint, portName} from './flow-labels.js'
import {routes, dependencies, listLabel} from './flow-vars.js'
import {dragConnection, createsCycle} from './flow-view.js'
import {requestParts} from './flow-requests.js'
import {serviceGrade} from './load-plan.js'
import {gradeMarks, gradeLabels} from './testing.js'
import {html} from './html.js'
import {t} from './i18n.js'

export function flowCanvas(ctx) {
  const {icon, mark, node, points, root} = ctx
  function createEdges() {
    const svg = $('#wfLines')
    const paths = []
    for (const n of ctx.current.nodes)
      for (const [route, id] of Object.entries(routes(n))) {
        const dest = node(id)
        if (!dest) continue
        paths.push({n, route, dest})
      }
    svg.innerHTML = html`${html`<defs>${['success', 'error', 'parallel'].map(s => html`<marker id="wf-${s}" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path class="${s}" d="M0 0L6 3L0 6Z"/></marker>`)}</defs>`}${paths.map(
      ({n, route}) =>
        n.type === 'parallel'
          ? html`<path class="parallel" marker-end="url(#wf-parallel)"/>`
          : html`<path class="${route}" marker-end="url(#wf-${route})"/>`
    )}`
    const lines = svg.querySelectorAll(':scope > path')
    return () =>
      paths.forEach(({n, route, dest}, i) => {
        lines[i].setAttribute('d', ctx.viewport.path(n, route, {x: dest.x - 4, y: dest.y + 78}))
      })
  }

  function draw() {
    const plan = dependencies(ctx.current)
    const stale = new Set(ctx.showOutdated())
    const canvas = $('#wfCanvas')
    const positions = []
    $('#wfHint').classList.toggle('linking', !!ctx.link)
    $('#wfHint').textContent = ctx.link
      ? t('Elige el destino o pulsa la misma salida para cancelar')
      : t('Arrastra un punto de salida hasta otro paso')
    canvas.innerHTML = html`<svg id="wfLines" width="100%" height="100%"></svg>`
    const edges = createEdges()
    for (const n of ctx.current.nodes) {
      const el = document.createElement('article')
      el.className = 'wfNode' + (n.id === ctx.selected ? ' selected' : '')
      el.dataset.node = n.id
      el.dataset.kind = n.type
      const position = () => ctx.viewport.position(el, n)
      positions.push(position)
      el.innerHTML = html`<div class="wfHandle"><span class="wfKind ${n.type}">${icon(n.request ? 'folder' : n.type === 'bash' ? 'terminal' : n.type === 'http' ? 'code' : 'layers', 16)} ${title(n)}</span>
      ${ctx.current.entry === n.id ? html`<small>${t('Inicio')}</small>` : ''}<span class="grow"></span><button class="breakpoint ${points().has(n.id) ? 'marked' : ''}" title="${t('Alternar punto de interrupción')}" aria-label="${t('Punto de interrupción en {name}', {name: n.name})}" aria-pressed="${points().has(n.id)}">●</button><i class="wfPulse" aria-hidden="true" hidden></i><b class="wfTiming"></b>
      <button hidden class="wfJson" title="${t('Ver respuesta JSON')}" aria-label="${t('Ver JSON de {name}', {name: n.name})}">${icon('braces', 14)}</button></div>
      <strong class="clip">${n.name}</strong>
      <div class="wfNeeds clip"></div>
      ${Object.entries(routes(n)).map(
        ([route, id]) =>
          html`<button class="wfPort ${n.type === 'parallel' ? 'parallel' : route}" data-route="${route}">${portName(n, route)}<span class="clip">${node(id)?.name || (n.type === 'condition' && n.mode !== 'route' && route === 'success' ? t('Éxito original') : t('Fin'))}</span><i></i></button>`
      )}`
      const {needs, missing} = plan.get(n.id)
      el.querySelector('.breakpoint').onclick = () => {
        if (!points().delete(n.id)) points().add(n.id)
        draw()
      }
      el.querySelector('.wfJson').onclick = () => ctx.showResponse(n)
      const hint = el.querySelector('.wfNeeds')
      hint.classList.toggle('error', !!missing.length)
      hint.textContent = missing.length
        ? t('Falta · {keys}', {keys: missing.map(i => i.key).join(', ')})
        : n.forEach
          ? '↻ ' +
            modeLabel(n.forEach.concurrency) +
            ' · ' +
            listLabel(n.forEach.path) +
            '[*]' +
            (needs.length ? ' · ' + needs.map(i => i.key).join(', ') : '')
          : n.request
            ? [n.request.collection, ...requestParts(n.request)].join(' · ')
            : controlHint(n) || (needs.length ? '↳ ' + needs.map(i => i.key).join(', ') : t('Sin variables'))
      const unsaved = !!n.request && ctx.unsaved(n.request.id)
      if (!missing.length && (stale.has(n) || unsaved)) {
        hint.classList.add('wfStale')
        hint.textContent = unsaved ? t('Con cambios sin guardar en Solicitudes') : t('Cambió en la colección')
      }
      hint.title = needs
        .map(i => i.key + ' · ' + i.fields.join(', ') + ' · ' + (i.ready ? i.origin : t('Falta asignar')))
        .join('\n')
      el.querySelectorAll('.wfPort').forEach(b => {
        const route = b.dataset.route
        b.title = t('Arrastra hasta el paso de destino o haz clic para elegirlo')
        b.setAttribute('aria-pressed', String(ctx.link?.id === n.id && ctx.link.route === route))
        dragConnection(b, n, {
          point: ctx.viewport.point,
          path: ctx.viewport.path,
          target: node,
          valid: id => !createsCycle(ctx.current.nodes, n.id, id),
          finish: (id, empty) => (empty ? ctx.dropStep(n, route, empty) : ctx.connect(n, route, id))
        })
        b.onclick = () => {
          ctx.link = ctx.link?.id === n.id && ctx.link.route === route ? null : {id: n.id, route}
          ctx.selected = n.id
          draw()
          ctx.inspector()
        }
      })
      el.onpointerdown = e => {
        if (e.target.closest('button') || e.button !== 0 || !e.isPrimary) return
        e.preventDefault()
        // Sin esto el teclado seguiría en el campo que se editaba antes.
        document.activeElement?.blur()
        if (ctx.link) {
          ctx.connect(node(ctx.link.id), ctx.link.route, n.id)
          return
        }
        ctx.selected = n.id
        $('#wfCanvas .selected')?.classList.remove('selected')
        el.classList.add('selected')
        ctx.inspector()
        const start = ctx.viewport.point(e)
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
          move(ctx.viewport.point(event))
          if (moved) ctx.viewport.follow(event, move)
        }
        el.onlostpointercapture = () => {
          ctx.viewport.stopFollowing()
          el.onpointermove = null
          if (moved) {
            mark()
            draw()
          }
        }
      }
      el.ondblclick = e => {
        if (!e.target.closest('button')) ctx.viewport.showPanel()
      }
      canvas.append(el)
    }
    ctx.viewport.scene(() => {
      for (const position of positions) position()
      edges()
    })
    ctx.timings()
    paintLoad()
  }

  // Resultados en directo de la prueba de carga. No forman parte del flujo ni marcan cambios.
  function paintLoad() {
    root.querySelectorAll('.wfNode').forEach(el => {
      const service = ctx.live?.get(el.dataset.node)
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
      badge.innerHTML = html`${html`<i aria-hidden="true">${gradeMarks[grade]}</i>`}${s.count ? html`<b>p95 ${ms(s.p95)}</b><span>${s.errors ? s.errors + ' err · ' + s.errorPercent + ' %' + (recovered ? ' · ' + recovered + ' rec.' : '') : '0 err'}</span><small>${s.count}×</small>` : html`<b>${gradeLabels.idle}</b>`}`
      badge.title = [
        gradeLabels[grade],
        t(s.count === 1 ? '{n} intento' : '{n} intentos', {n: s.count}),
        t(s.errors === 1 ? '{n} error ({percent} %)' : '{n} errores ({percent} %)', {
          n: s.errors,
          percent: s.errorPercent
        }) + (recovered ? ', ' + t(recovered === 1 ? '{n} recuperado' : '{n} recuperados', {n: recovered}) : ''),
        t('{n} lentos > {ms} ms', {n: s.slow, ms: thresholdMs}),
        t('Media {value}', {value: ms(s.mean)}),
        'p50 ' + ms(s.p50),
        'p95 ' + ms(s.p95) + ' · ' + t('objetivo {ms} ms', {ms: thresholdMs}),
        'p99 ' + ms(s.p99),
        t('Máx. {value}', {value: ms(s.max)})
      ].join('\n')
      badge.setAttribute('aria-label', t('Carga') + ' · ' + badge.title.replaceAll('\n', ' · '))
      badge.setAttribute('role', 'img')
    })
  }

  return {draw, paintLoad}
}
