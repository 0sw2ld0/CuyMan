// Añadir, conectar, anidar y quitar pasos y ramas del canvas.
import {routes, setRoute, sensitive} from './flow-vars.js'
import {portName, $} from './flow-labels.js'
import {curlDialog} from './curl-import.js'
import {nodeHeight, arrangeFlow, createsCycle} from './flow-view.js'
import {parallelBlock, addBranch, nestBranch, branchSteps} from './flow-guides.js'
import {html} from './html.js'
import {t} from './i18n.js'

export function flowSteps(ctx) {
  const {dialog, icon, mark, node, notify, samples} = ctx
  function insertCondition(from, route, mode, point) {
    const n = ctx.make(
      'condition',
      point ? Math.round(point.x) : from.x + 315,
      point ? Math.round(point.y - 78) : from.y + (route === 'error' ? 185 : 0)
    )
    n.mode = mode
    if (mode === 'route') n.success = routes(from)[route]
    else {
      n.error = from.error
      n.success = from.success
      n.name = mode === 'refresh' ? t('Renovar sesión') : t('Reintentar servicio')
      n.codes = '500-599'
    }
    avoidOverlap(n)
    setRoute(from, route, n.id)
    ctx.current.nodes.push(n)
    ctx.selected = n.id
    ctx.link = null
    mark()
    ctx.draw()
    ctx.inspector()
    ctx.viewport.showPanel()
    ctx.viewport.focus(n)
  }

  function dropStep(source, route, point) {
    ctx.link = null
    ctx.draw()
    const name = portName(source, route)
    const existing = node(routes(source)[route])
    dialog(
      t('Conectar un paso'),
      html`<p>${source.name} · ${name}${existing ? ' · ' + t('Reemplazará la conexión a {name}', {name: existing.name}) : ''}</p>
      <div class="menu"><button id="wfDropHttp" type="button" class="outline">${icon('code')}${t('Servicio HTTP')}</button>
      <button id="wfDropBash" type="button" class="outline">${icon('terminal')}${t('Tarea Bash')}</button><button id="wfDropCondition" type="button" class="outline">${t('Condición')}</button><button id="wfDropParallel" type="button" class="outline">${t('Paralelo')}</button></div>
      <p>${t('Cierra esta ventana para conservar el flujo actual.')}</p>`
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
        const n = ctx.make(type, Math.round(point.x), Math.round(point.y - 78))
        avoidOverlap(n)
        if (source.type === 'parallel') n.success = existing?.id || source.join
        setRoute(source, route, n.id)
        ctx.current.nodes.push(n)
        ctx.selected = n.id
        mark()
        ctx.draw()
        ctx.inspector()
        ctx.viewport.showPanel()
        ctx.viewport.focus(n)
      }
    }
  }

  function pasteStep(n, initial = '') {
    curlDialog({
      dialog: dialog,
      initial,
      flow: true,
      accept(r) {
        if (r.parts.length || r.file)
          throw new Error(t('Importa los formularios en Solicitudes para elegir los archivos.'))
        if (r.auth.type === 'bearer' && /^{{[^{}]+}}$/.test(r.auth.secret)) {
          r.headers.push({key: 'Authorization', value: 'Bearer ' + r.auth.secret})
          r.auth.type = 'none'
        }
        if (r.auth.type !== 'none' || r.headers.some(h => sensitive.test(h.key) && !h.value.includes('{{'))) {
          throw new Error(t('Para un flujo, usa una variable como {{token}} en lugar de una credencial directa.'))
        }
        const headers = Object.fromEntries(r.headers.map(h => [h.key, h.value]))
        if (r.format === 'JSON' && !r.headers.some(h => h.key.toLowerCase() === 'content-type'))
          headers['Content-Type'] = 'application/json'
        Object.assign(n, {method: r.method, url: r.url, headers: JSON.stringify(headers, null, 2), body: r.body})
        samples.delete(n.id)
        mark()
        ctx.draw()
        ctx.inspector()
      }
    })
  }

  function avoidOverlap(n) {
    const column = ctx.current.nodes.filter(t => Math.abs(t.x - n.x) < 230).sort((a, b) => a.y - b.y)
    for (const t of column)
      if (t.y < n.y + nodeHeight(n) + 4 && n.y < t.y + nodeHeight(t) + 4) n.y = t.y + nodeHeight(t) + 18
  }

  function add(type) {
    const from = node(ctx.selected)
    if (from.type === 'parallel') return appendBranch(from, type)
    const n = ctx.make(type, from.x + 300, from.y)
    if (node(from.success)?.type === 'join') {
      n.success = from.success
      from.success = n.id
    } else if (!from.success) from.success = n.id
    else if (!from.error) {
      from.error = n.id
      n.y += 170
    }
    avoidOverlap(n)
    ctx.current.nodes.push(n)
    ctx.selected = n.id
    ctx.link = null
    mark()
    ctx.draw()
    ctx.inspector()
    ctx.viewport.focus(node(ctx.selected))
  }

  function arrange() {
    arrangeFlow(ctx.current)
    mark()
    ctx.draw()
    ctx.viewport.fit()
  }

  function editBlock(fork) {
    ctx.selected = fork.id
    ctx.link = null
    arrange()
    ctx.inspector()
    ctx.viewport.showPanel()
  }

  function capacity(count) {
    if (ctx.current.nodes.length + count <= 60) return true
    notify(t('Cada flujo admite hasta 60 pasos. Para esta acción necesitas {n} más.', {n: count}))
    return false
  }

  function insertParallel(from, route) {
    if (!capacity(4)) return
    const block = parallelBlock(ctx.make, from.x + 315, from.y)
    block[3].success = routes(from)[route]
    setRoute(from, route, block[0].id)
    ctx.current.nodes.push(...block)
    editBlock(block[0])
  }

  function appendBranch(fork, type) {
    if (!capacity(1)) return
    addBranch(ctx.current, fork, ctx.make, type)
    editBlock(fork)
  }

  function nested(fork, key) {
    if (!capacity(3)) return
    try {
      editBlock(nestBranch(ctx.current, fork, key, ctx.make))
    } catch (e) {
      notify(e.message)
    }
  }

  function removeBranch(fork, key) {
    if (Object.keys(routes(fork)).length <= 2) return
    const steps = branchSteps(ctx.current, fork, key)
    const names = steps ? [...steps].map(n => n.name).join(', ') : ''
    dialog(
      t('Quitar rama {key}', {key}),
      names
        ? html`<p>${t('Se quitarán estos pasos del borrador.')}</p><p>${names}</p><p>${t('Revisa las condiciones y variables que dependan de esta rama. Puedes deshacer el cambio.')}</p>`
        : html`<p>${t('Se quitará solo el puerto. Los pasos sin conexión quedarán en el canvas para que puedas reconectarlos.')}</p>`,
      t('Quitar rama'),
      () => {
        fork.branches = {...routes(fork)}
        delete fork.branches[key]
        if (fork.retryOverrides) delete fork.retryOverrides[key]
        if (fork.concurrency > Object.keys(fork.branches).length) fork.concurrency = Object.keys(fork.branches).length
        if (steps) {
          for (const s of steps) samples.delete(s.id)
          ctx.current.nodes = ctx.current.nodes.filter(n => !steps.has(n))
        }
        editBlock(fork)
      }
    )
  }

  function connect(source, route, id) {
    ctx.link = null
    if (id && createsCycle(ctx.current.nodes, source.id, id)) {
      notify(t('Esta conexión formaría un ciclo. Elige otro paso.'))
    } else if (id && routes(source)[route] !== id) {
      setRoute(source, route, id)
      mark()
    }
    ctx.selected = source.id
    ctx.draw()
    ctx.inspector()
  }

  return {
    arrange,
    add,
    insertCondition,
    insertParallel,
    nested,
    dropStep,
    connect,
    appendBranch,
    removeBranch,
    pasteStep
  }
}
