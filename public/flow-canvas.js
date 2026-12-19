// Dibujo del canvas: nodos, conexiones y resultados de la prueba de carga.
import {$, title, modeLabel, controlHint, portName} from './flow-labels.js'
import {routes, dependencies, listLabel} from './flow-vars.js'
import {dragConnection, createsCycle} from './flow-view.js'
import {serviceGrade} from './load-plan.js'
import {gradeMarks, gradeLabels} from './testing.js'

export function flowCanvas(ctx) {
  const {esc, icon, mark, node, points, root} = ctx
  function createEdges() {
    const svg = $('#wfLines')
    const paths = []
    for (const n of ctx.current.nodes)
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
        lines[i].setAttribute('d', ctx.viewport.path(n, route, {x: dest.x - 4, y: dest.y + 78}))
      })
  }

  function draw() {
    const plan = dependencies(ctx.current)
    const canvas = $('#wfCanvas')
    const positions = []
    $('#wfHint').classList.toggle('linking', !!ctx.link)
    $('#wfHint').textContent = ctx.link
      ? 'Elige el destino o pulsa la misma salida para cancelar'
      : 'Arrastra un punto de salida hasta otro paso'
    canvas.innerHTML = '<svg id="wfLines" width="100%" height="100%"></svg>'
    const edges = createEdges()
    for (const n of ctx.current.nodes) {
      const el = document.createElement('article')
      el.className = 'wfNode' + (n.id === ctx.selected ? ' selected' : '')
      el.dataset.node = n.id
      el.dataset.kind = n.type
      const position = () => ctx.viewport.position(el, n)
      positions.push(position)
      el.innerHTML = `<div class="wfHandle"><span class="wfKind ${n.type}">${icon(n.type === 'bash' ? 'terminal' : n.type === 'http' ? 'code' : 'layers', 16)} ${esc(title(n))}</span>
      ${ctx.current.entry === n.id ? '<small>Inicio</small>' : ''}<span class="grow"></span><button class="breakpoint ${points().has(n.id) ? 'marked' : ''}" title="Alternar punto de interrupción" aria-label="Punto de interrupción en ${esc(n.name)}" aria-pressed="${points().has(n.id)}">●</button><b class="wfTiming"></b>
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
      el.querySelector('.wfJson').onclick = () => ctx.showResponse(n)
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

  return {draw, paintLoad}
}
