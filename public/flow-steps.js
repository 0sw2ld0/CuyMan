// Añadir, conectar, anidar y quitar pasos y ramas del canvas.
import {routes, setRoute, sensitive} from './flow-vars.js'
import {portName, $} from './flow-labels.js'
import {curlDialog} from './curl-import.js'
import {linkProblem, linkStep, syncRequests} from './flow-requests.js'
import {activeScripts, needsReview} from './runner.js'
import {folderList, orderedItems} from './tree.js'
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

  // Elige solicitudes de las colecciones y las añade en orden, cada una conectada a la siguiente.
  function pickRequests({collection, folder} = {}) {
    const {db} = ctx
    const groups = db.collections.filter(c => c.items.length).map(c => ({c, items: orderedItems(c)}))
    if (!groups.length) return notify(t('Crea o importa una colección para usar sus solicitudes.'))
    const from = node(ctx.selected)
    const preset = new Set(
      collection
        ? (folder ? folderList(collection).find(f => f.key === folder).requests : orderedItems(collection)).map(
            r => r.id
          )
        : []
    )
    const rows = groups.flatMap(({c, items}) =>
      items.map(r => ({r, c, problem: linkProblem(r, c), scripts: activeScripts(r, c).length}))
    )
    dialog(
      t('Usar solicitudes de tus colecciones'),
      html`<div class="toolStack" id="reqPicker">
      <input type="search" id="reqFilter" placeholder="${t('Buscar solicitudes')}" aria-label="${t('Buscar solicitudes')}">
      <div id="reqList" class="specList pickList">${groups.map(
        ({
          c
        }) => html`<fieldset data-group="${c.id}"><legend><label class="toolCheck"><input type="checkbox" data-all="${c.id}"><strong>${c.name}</strong></label></legend>
        ${rows.map((row, i) => (row.c === c ? html`<label class="toolCheck" title="${row.problem ?? ''}"><input type="checkbox" data-req="${i}" ${row.problem ? 'disabled' : preset.has(row.r.id) ? 'checked' : ''}><span class="verb ${row.r.method}">${row.r.method}</span><span class="grow">${[...(row.r.folders ?? []), row.r.name].join(' / ')}</span><small>${row.problem ?? (row.scripts ? t(row.scripts === 1 ? '{n} script' : '{n} scripts', {n: row.scripts}) : '')}</small></label>` : ''))}</fieldset>`
      )}</div>
      <label>${t('Dónde')}<select id="reqPlace">${html`<option value="here" ${collection ? '' : 'selected'}>${t('Después de «{name}»', {name: from.name})}</option><option value="new" ${collection ? 'selected' : ''}>${t('En un flujo nuevo')}</option>`}</select></label>
      <label class="toolCheck" id="reqScriptsRow"><input type="checkbox" id="reqScripts">${t('Ejecutar sus scripts y pruebas')}</label>
      <p id="reqWarning" class="notice" hidden>${t('Hay solicitudes importadas. Revisa sus scripts antes de activarlos: pueden leer variables y enviar peticiones a otros destinos.')}</p>
      <p>${t('Cada paso conserva su cuerpo, su autorización y sus scripts, y comparte variables y cookies con los demás.')}</p></div>`,
      t('Añadir'),
      () => {
        const chosen = picked()
        if (!chosen.length) throw new Error(t('Elige al menos una solicitud.'))
        const scripts = $('#reqScripts').checked
        const fresh = $('#reqPlace').value === 'new'
        if (chosen.length > 60) throw new Error(t('Cada flujo admite entre 1 y 60 pasos.'))
        if (!fresh && !capacity(chosen.length)) return false
        const steps = chosen.map(({r, c}, i) => {
          const n = ctx.make('http', from.x + 300 * (i + 1), from.y)
          linkStep(n, r, c, db, scripts)
          return n
        })
        // El diálogo se cierra después de aplicar, y abrir otro flujo puede pedir confirmación.
        setTimeout(() => (fresh ? newFlow(steps, chosen) : insertSteps(from, steps)), 0)
      }
    )
    const box = $('#reqPicker')
    const checks = () => [...box.querySelectorAll('[data-req]:not(:disabled)')]
    const picked = () =>
      checks()
        .filter(el => el.checked)
        .map(el => rows[el.dataset.req])
    let touched = false
    function refresh() {
      const chosen = picked()
      const withScripts = chosen.filter(row => row.scripts)
      const imported = withScripts.some(row => needsReview(row.c))
      $('#reqScriptsRow').hidden = !withScripts.length
      $('#reqWarning').hidden = !imported
      if (!touched) $('#reqScripts').checked = !imported
      for (const all of box.querySelectorAll('[data-all]')) {
        const own = checks().filter(el => rows[el.dataset.req].c.id === all.dataset.all)
        const on = own.filter(el => el.checked).length
        all.checked = !!on && on === own.length
        all.indeterminate = !!on && on < own.length
        all.disabled = !own.length
      }
      const submit = $('#dialogForm .primary')
      submit.disabled = !chosen.length
      submit.textContent = chosen.length
        ? t(chosen.length === 1 ? 'Añadir {n} solicitud' : 'Añadir {n} solicitudes', {n: chosen.length})
        : t('Añadir')
    }
    box.onchange = e => {
      if (e.target.id === 'reqScripts') touched = true
      const {all} = e.target.dataset
      if (all)
        for (const el of checks())
          if (rows[el.dataset.req].c.id === all && !el.closest('label').hidden) el.checked = e.target.checked
      refresh()
    }
    $('#reqFilter').oninput = e => {
      const text = e.target.value.trim().toLowerCase()
      for (const group of box.querySelectorAll('fieldset')) {
        for (const el of group.querySelectorAll('[data-req]')) {
          const {r, c} = rows[el.dataset.req]
          const name = [c.name, ...(r.folders ?? []), r.name, r.method, r.url].join(' ').toLowerCase()
          el.closest('label').hidden = !name.includes(text)
        }
        group.hidden = !group.querySelector('label:not([hidden]) [data-req]')
      }
    }
    refresh()
    box.querySelector('[data-req]:checked')?.closest('label').scrollIntoView({block: 'nearest'})
  }
  const chain = steps => {
    for (const [i, n] of steps.entries()) if (i) steps[i - 1].success = n.id
  }
  function insertSteps(from, steps) {
    if (from.type === 'parallel') {
      // En un paralelo cada solicitud es una rama.
      for (const n of steps) {
        const own = addBranch(ctx.current, from, ctx.make)
        Object.assign(own, {...n, id: own.id, success: own.success, x: own.x, y: own.y})
      }
      syncRequests(ctx.current, ctx.db)
      return editBlock(from)
    }
    chain(steps)
    steps.at(-1).success = from.success
    from.success = steps[0].id
    for (const n of steps) {
      avoidOverlap(n)
      ctx.current.nodes.push(n)
    }
    syncRequests(ctx.current, ctx.db)
    ctx.selected = steps[0].id
    ctx.link = null
    mark()
    ctx.draw()
    ctx.inspector()
    if (steps.length > 1) ctx.viewport.fit()
    else ctx.viewport.focus(steps[0])
  }
  function newFlow(steps, chosen) {
    chain(steps)
    const names = [...new Set(chosen.map(({c}) => c.name))]
    const flow = {...ctx.create(false), name: names.join(' + ').slice(0, 100), nodes: steps, entry: steps[0].id}
    arrangeFlow(flow)
    syncRequests(flow, ctx.db)
    ctx.openDraft(flow)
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

  // Por qué un paso no se puede quitar, o una cadena vacía si se puede.
  function keepReason(n) {
    if (ctx.current.nodes.length < 2) return t('El flujo necesita al menos un paso.')
    if (n.type === 'join' && ctx.current.nodes.some(p => p.join === n.id))
      return t('La unión se quita junto con su paralelo.')
    return ''
  }
  function removeStep(n) {
    const removed = new Set([n.id])
    if (n.type === 'parallel') removed.add(n.join)
    ctx.current.nodes = ctx.current.nodes.filter(p => !removed.has(p.id))
    let previous
    for (const p of ctx.current.nodes)
      for (const [key, id] of Object.entries(routes(p)))
        if (removed.has(id)) {
          previous ??= p.id
          setRoute(p, key, n.type === 'condition' ? n[key] || '' : '')
        }
    for (const id of removed) samples.delete(id)
    if (removed.has(ctx.current.entry)) ctx.current.entry = ctx.current.nodes[0].id
    ctx.selected = previous ?? ctx.current.entry
    ctx.link = null
    mark()
    ctx.draw()
    ctx.inspector()
  }
  // Suprimir: con una salida elegida quita su conexión; si no, quita el paso seleccionado.
  function removeSelection() {
    const {link} = ctx
    const n = node(link?.id ?? ctx.selected)
    if (!n) return
    if (link) {
      const linked = routes(n)[link.route]
      ctx.link = null
      if (linked) {
        setRoute(n, link.route, '')
        mark()
      }
      ctx.draw()
      ctx.inspector()
      if (linked) notify(t('Conexión quitada. Puedes deshacer el cambio.'))
      return
    }
    const reason = keepReason(n)
    if (!reason) removeStep(n)
    notify(reason || t('Se quitó «{name}». Puedes deshacer el cambio.', {name: n.name}))
  }

  return {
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
  }
}
