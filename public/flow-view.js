import {routes, destinations} from './flow-vars.js'
import {html} from './html.js'
import {t} from './i18n.js'

export const nodeHeight = n => 160 + 28 * Math.max(0, Object.keys(routes(n)).length - 2)
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))

// Proyectar solo al dibujar evita crear una superficie del tamaño de todo el flujo.
export const project = (view, p) => ({x: view.x + p.x * view.z, y: view.y + p.y * view.z})
export const unproject = (view, p) => ({x: (p.x - view.x) / view.z, y: (p.y - view.y) / view.z})

export function edgeSpeed(position, size) {
  const margin = Math.min(36, size / 4)
  if (!margin) return 0
  const strength = clamp((margin - Math.min(position, size - position)) / margin, 0, 1)
  if (!strength) return 0
  return (position < size / 2 ? 1 : -1) * strength * strength * 720
}

// Las posiciones de los servicios siempre se guardan en unidades del diagrama.
export function zoomAt(view, scale, x, y) {
  const z = clamp(scale, Math.min(view.z, 0.02), 3)
  return {z, x: x - ((x - view.x) * z) / view.z, y: y - ((y - view.y) * z) / view.z}
}

export function fitView(nodes, width, height, maxZoom = 1.5) {
  const left = Math.min(...nodes.map(n => n.x)),
    top = Math.min(...nodes.map(n => n.y))
  const right = Math.max(...nodes.map(n => n.x)) + 232,
    bottom = Math.max(...nodes.map(n => n.y + nodeHeight(n)))
  const z = Math.min(Math.max(1, width - 52) / (right - left), Math.max(1, height - 52) / (bottom - top), maxZoom)
  return {z, x: width / 2 - (left / 2 + right / 2) * z, y: height / 2 - (top / 2 + bottom / 2) * z}
}

export function flowView(root, nodes, icon) {
  const $ = s => root.querySelector(s)
  const pane = $('#wfScroll'),
    canvas = $('#wfCanvas'),
    tools = $('#wfView')
  const control = (id, name, label) =>
    html`<button id="${id}" title="${label}" aria-label="${label}">${icon(name, 16)}</button>`
  tools.innerHTML = html`<div class="wfScale">
    ${control('wfOut', 'minus', t('Alejar'))}
    <button id="wfPercent" aria-label="${t('Restablecer al 100 %')}" title="${t('Restablecer al 100 %')}"></button>
    ${control('wfIn', 'plus', t('Acercar'))}</div>
    ${control('wfFit', 'fit', t('Encuadrar todo el flujo'))}
    ${control('wfPanel', 'panel', t('Mostrar u ocultar el editor del servicio'))}
    ${control('wfExpand', 'expand', t('Ampliar canvas'))}`
  let view = {x: 0, y: 0, z: 1},
    fitting = false,
    drag,
    gesture
  let renderScene, followFrame, tracking
  const wide = () => root.classList.contains('wfWide')
  const expand = $('#wfExpand'),
    panel = $('#wfPanel')
  function paint(next) {
    view = next
    canvas.style.setProperty('--wfZoom', view.z)
    renderScene?.()
    const spacing = 19 * view.z
    const dots = spacing < 9 ? spacing * Math.ceil(9 / spacing) : spacing
    pane.style.backgroundSize = dots + 'px ' + dots + 'px'
    pane.style.backgroundPosition = (view.x % dots) + 'px ' + (view.y % dots) + 'px'
    $('#wfPercent').textContent = view.z < 0.01 ? '<1%' : Math.round(view.z * 100) + '%'
    $('#wfIn').disabled = view.z >= 3
    $('#wfOut').disabled = view.z <= 0.02
  }
  function zoom(z, x = pane.clientWidth / 2, y = pane.clientHeight / 2) {
    fitting = false
    paint(zoomAt(view, z, x, y))
  }
  function fit() {
    if (!pane.clientWidth || !pane.clientHeight) return
    fitting = true
    paint(fitView(nodes(), pane.clientWidth, pane.clientHeight))
  }
  function focus(node) {
    const x = view.x + node.x * view.z,
      y = view.y + node.y * view.z
    if (
      x < 12 ||
      y < 12 ||
      x + 232 * view.z > pane.clientWidth - 12 ||
      y + nodeHeight(node) * view.z > pane.clientHeight - 12
    ) {
      fitting = false
      paint({
        ...view,
        x: pane.clientWidth / 2 - (node.x + 116) * view.z,
        y: pane.clientHeight / 2 - (node.y + nodeHeight(node) / 2) * view.z
      })
    }
  }
  function point(e) {
    const rect = pane.getBoundingClientRect()
    return unproject(view, {x: e.clientX - rect.left, y: e.clientY - rect.top})
  }
  // La velocidad se mide en píxeles de pantalla por segundo, incluso con zoom.
  function follow(event, move) {
    tracking = {event, move}
    if (followFrame != null) return
    let last = performance.now()
    function step(now) {
      followFrame = null
      const {event, move} = tracking
      const rect = pane.getBoundingClientRect()
      const vx = edgeSpeed(event.clientX - rect.left, rect.width)
      const vy = edgeSpeed(event.clientY - rect.top, rect.height)
      if ((!vx && !vy) || !pane.isConnected || root.hidden || !event.target.isConnected) return
      const dt = clamp(now - last, 0, 50) / 1000
      last = now
      fitting = false
      paint({...view, x: view.x + vx * dt, y: view.y + vy * dt})
      move(point(event))
      followFrame = requestAnimationFrame(step)
    }
    followFrame = requestAnimationFrame(step)
  }
  function stopFollowing() {
    cancelAnimationFrame(followFrame)
    followFrame = null
    tracking = null
  }
  window.addEventListener('blur', stopFollowing)
  function layout() {
    const active = wide()
    expand.innerHTML = html`${icon(active ? 'shrink' : 'expand', 16)}<span>${active ? t('Restaurar') : t('Ampliar')}</span>`
    expand.title = active ? t('Restaurar canvas (Esc)') : t('Ampliar canvas')
    expand.setAttribute('aria-label', expand.title)
    expand.setAttribute('aria-pressed', String(active))
    panel.setAttribute('aria-pressed', String(!root.classList.contains('wfNoPanel')))
  }
  function toggleWide() {
    const active = root.classList.toggle('wfWide')
    root.classList.toggle('wfNoPanel', active)
    layout()
    if (fitting) fit()
  }
  expand.onclick = toggleWide
  panel.onclick = () => {
    root.classList.toggle('wfNoPanel')
    layout()
    if (fitting) fit()
  }
  $('#wfIn').onclick = () => zoom(view.z * 1.2)
  $('#wfOut').onclick = () => zoom(view.z / 1.2)
  $('#wfPercent').onclick = () => zoom(1)
  $('#wfFit').onclick = fit

  function anchored(event, z) {
    const bounds = pane.getBoundingClientRect()
    zoom(z, event.clientX - bounds.left, event.clientY - bounds.top)
  }
  pane.addEventListener(
    'wheel',
    e => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        if (!gesture) anchored(e, view.z * Math.exp(-clamp(e.deltaY * (e.deltaMode ? 16 : 1), -150, 150) * 0.005))
      } else if (wide() || !matchMedia('(max-width:780px)').matches || e.deltaX) {
        e.preventDefault()
        fitting = false
        const unit = e.deltaMode ? 16 : 1
        paint({...view, x: view.x - e.deltaX * unit, y: view.y - e.deltaY * unit})
      }
    },
    {passive: false}
  )
  // WebKit usa eventos de gesto para la pinza del trackpad.
  pane.addEventListener('gesturestart', e => {
    e.preventDefault()
    gesture = view.z
  })
  pane.addEventListener('gesturechange', e => {
    e.preventDefault()
    if (gesture) anchored(e, gesture * e.scale)
  })
  pane.addEventListener('gestureend', e => {
    e.preventDefault()
    gesture = null
  })
  pane.onpointerdown = e => {
    if (e.button !== 0 || e.target.closest('.wfNode') || !e.isPrimary) return
    e.preventDefault()
    document.activeElement?.blur()
    drag = {x: e.clientX - view.x, y: e.clientY - view.y}
    pane.setPointerCapture(e.pointerId)
    pane.classList.add('panning')
  }
  pane.onpointermove = e => {
    if (!drag || !pane.hasPointerCapture(e.pointerId)) return
    fitting = false
    paint({...view, x: e.clientX - drag.x, y: e.clientY - drag.y})
  }
  pane.onlostpointercapture = e => {
    if (e.target !== pane) return
    drag = null
    pane.classList.remove('panning')
  }
  const keys = e => {
    if (root.hidden || document.querySelector('dialog[open]')) return
    if (e.key === 'Escape' && wide()) {
      toggleWide()
      return
    }
    if (e.target.closest('input,textarea,select,[contenteditable]') || e.altKey || e.metaKey || e.ctrlKey) return
    const id = {'+': 'wfIn', '=': 'wfIn', '-': 'wfOut', 0: 'wfPercent', 1: 'wfFit'}[e.key]
    if (id) {
      e.preventDefault()
      $('#' + id).click()
    }
  }
  document.addEventListener('keydown', keys)
  let width = pane.clientWidth,
    height = pane.clientHeight
  const observer = new ResizeObserver(() => {
    if (!pane.clientWidth || !pane.clientHeight) return
    const dx = (pane.clientWidth - width) / 2,
      dy = (pane.clientHeight - height) / 2
    width = pane.clientWidth
    height = pane.clientHeight
    if (fitting) fit()
    else paint({...view, x: view.x + dx, y: view.y + dy})
  })
  observer.observe(pane)
  layout()
  const initial = fitView(nodes(), width, height, 1)
  paint(initial)
  return {
    focus,
    fit,
    point,
    follow,
    stopFollowing,
    showPanel() {
      if (root.classList.contains('wfNoPanel')) panel.click()
    },
    scene(render) {
      stopFollowing()
      renderScene = render
      render()
    },
    position(el, n) {
      const {x, y} = project(view, n)
      el.style.transform = `translate(${x}px,${y}px) scale(${view.z})`
    },
    path: (source, route, end) => connectionPath(source, route, end, view),
    destroy() {
      stopFollowing()
      observer.disconnect()
      window.removeEventListener('blur', stopFollowing)
      document.removeEventListener('keydown', keys)
    }
  }
}

// Una salida no puede volver al origen, ni siquiera por otra rama.
export function createsCycle(nodes, source, destination) {
  const byId = new Map(nodes.map(n => [n.id, n]))
  const seen = new Set(),
    pending = [destination]
  while (pending.length) {
    const id = pending.pop()
    if (id === source) return true
    if (seen.has(id)) continue
    seen.add(id)
    const n = byId.get(id)
    if (n) pending.push(...destinations(n))
  }
  return false
}

export function connectionPath(n, route, end, view = {x: 0, y: 0, z: 1}) {
  const index = Object.keys(routes(n)).indexOf(route)
  const {x, y} = project(view, {x: n.x + 226, y: n.y + 111 + 28 * index})
  end = project(view, end)
  const d = Math.max(40 * view.z, Math.abs(end.x - x) * 0.45)
  return `M${x} ${y} C${x + d} ${y} ${end.x - d} ${end.y} ${end.x} ${end.y}`
}

// La captura mantiene el arrastre aunque el puntero ya esté fuera del botón.
export function dragConnection(port, source, {point, path, target, valid, finish}) {
  const route = port.dataset.route
  const color = source.type === 'parallel' ? 'parallel' : route
  port.onpointerdown = e => {
    if (e.button !== 0 || !e.isPrimary) return
    const canvas = port.closest('#wfCanvas')
    const svg = canvas.querySelector('#wfLines')
    let line, hover
    const controller = new AbortController()
    const options = {signal: controller.signal}
    port.setPointerCapture(e.pointerId)
    const destination = event => {
      const card = document.elementFromPoint(event.clientX, event.clientY)?.closest('.wfNode')
      return card && canvas.contains(card) ? card : null
    }
    function move(event) {
      if (event.pointerId !== e.pointerId) return
      if (!line) {
        if (Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) < 4) return
        line = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        line.setAttribute('class', color + ' wfPreviewLine')
        line.setAttribute('marker-end', 'url(#wf-' + color + ')')
        svg.append(line)
        port.classList.add('wiring')
        canvas.classList.add('wiring')
      }
      const card = destination(event)
      if (hover !== card) {
        hover?.classList.remove('wfTarget', 'wfBlocked', color + 'Target')
        hover = card
        if (hover) {
          if (valid(hover.dataset.node)) hover.classList.add('wfTarget', color + 'Target')
          else hover.classList.add('wfBlocked')
        }
      }
      const dest = hover?.classList.contains('wfTarget') && target(hover.dataset.node)
      line.setAttribute('d', path(source, route, dest ? {x: dest.x - 4, y: dest.y + 78} : point(event)))
    }
    function end(event) {
      if (event && event.pointerId !== e.pointerId) return
      controller.abort()
      if (event?.type === 'pointerup') move(event)
      if (!line) return
      const id = event?.type === 'pointerup' ? destination(event)?.dataset.node : null
      line.remove()
      port.classList.remove('wiring')
      canvas.classList.remove('wiring')
      hover?.classList.remove('wfTarget', 'wfBlocked', color + 'Target')
      const blank =
        !id &&
        event?.type === 'pointerup' &&
        document.elementFromPoint(event.clientX, event.clientY)?.closest('#wfScroll')
      finish(id, blank ? point(event) : null)
    }
    port.addEventListener('pointermove', move, options)
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) port.addEventListener(event, end, options)
    document.addEventListener(
      'keydown',
      event => {
        if (event.key === 'Escape' && line) {
          event.preventDefault()
          event.stopImmediatePropagation()
          end()
        }
      },
      {capture: true, signal: controller.signal}
    )
    window.addEventListener('blur', () => end(), options)
  }
}

// Cada bloque reserva una franja para sus ramas. El recorrido del hijo se
// detiene en su unión y reanuda el recorrido del padre desde esa misma tarjeta.
export function arrangeFlow(flow) {
  const nodes = new Map(flow.nodes.map(n => [n.id, n]))
  const seen = new Set()
  let top = 40
  function place(id, column, stop) {
    const n = nodes.get(id)
    if (!n || id === stop || seen.has(id)) return column
    seen.add(id)
    n.x = 40 + column * 305
    const start = top
    const height = nodeHeight(n)
    let depth = column + 1
    const parallel = n.type === 'parallel'
    for (const next of destinations(n)) {
      if (next) depth = Math.max(depth, place(next, column + 1, parallel ? n.join : stop))
    }
    top = Math.max(top, start + height + 32)
    n.y = Math.round(start + (top - start - height - 32) / 2)
    if (parallel && n.join !== stop && !seen.has(n.join)) {
      const bottom = top
      top = n.y + Math.round((height - 160) / 2)
      depth = place(n.join, depth, stop)
      top = Math.max(top, bottom)
    }
    return depth
  }
  place(flow.entry, 0)
  for (const n of flow.nodes) place(n.id, 0)
}
