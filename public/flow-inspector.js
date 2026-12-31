import {language, t} from './i18n.js'
// Panel lateral del paso seleccionado: campos, variables, prueba del servicio y respuesta JSON.
import {openResponse, previewInputs, previewRequest, loopControls} from './flow-json.js'
import {$, title, portName} from './flow-labels.js'
import {
  dependencies,
  destinations,
  listLabel,
  defaultLoopLimit,
  loopField,
  pathLabel,
  routes,
  maxRetries,
  maxRetryDelay,
  setRoute
} from './flow-vars.js'
import {linkStep, outdated, requestParts, scriptList, sourceOf, syncRequests, variableOrigin} from './flow-requests.js'
import {withAuth} from './auth.js'
import {needsReview} from './runner.js'
import {methods} from './model.js'
import {createsCycle} from './flow-view.js'
import {html, joinHtml} from './html.js'

export function flowInspector(ctx) {
  const {api, button, db, dialog, environment, esc, icon, mark, node, notify, option, root, runFrom, samples, unpack} =
    ctx
  const lastResult = n => ctx.events.find(e => e.flow === ctx.current.id && e.node === n.id && e.state !== 'start')

  function available(n) {
    return ['http', 'join'].includes(n?.type) && (samples.has(n.id) || lastResult(n))
  }

  async function showResponse(source, targetId, preferred, event) {
    const flow = ctx.current
    try {
      const cached = samples.get(source.id)
      const last = event ?? lastResult(source)
      let sample
      if (!event && cached && (!last || cached.time >= last.time)) {
        sample = {...cached, test: true, data: JSON.parse(cached.jsonText)}
      } else {
        if (!last) throw new Error(t('Primero pulsa Probar servicio en «{name}».', {name: source.name}))
        const {details} = await api('detail', {id: last.id})
        if (ctx.current !== flow || !node(source.id)) return
        if (details?.recordBody === false)
          throw new Error(t('El cuerpo no se guardó. Usa Probar servicio para verlo temporalmente.'))
        const data = details?.response?.body
        if (data === undefined) throw new Error(t('No hay una respuesta disponible para este paso.'))
        if (typeof data === 'string') throw new Error(t('El servicio no devolvió un objeto o una lista JSON.'))
        sample = {data, status: last.status, time: last.time, ms: last.ms}
      }
      openResponse({
        flow,
        source,
        sample,
        targetId,
        preferred,
        dialog: dialog,
        esc: esc,
        icon: icon,
        apply(next) {
          Object.assign(node(next.id), next)
          samples.delete(next.id)
          ctx.selected = next.id
          ctx.link = null
          mark()
          ctx.draw()
          inspector()
          ctx.viewport.showPanel()
          ctx.viewport.focus(node(ctx.selected))
          $('#wfVars').scrollIntoView({block: 'nearest'})
          setTimeout(
            () =>
              notify(t('Paso actualizado · {name}. Guarda el flujo para conservar los cambios.', {name: next.name})),
            0
          )
        }
      })
    } catch (e) {
      notify(e.message)
    }
  }

  async function testService(n) {
    if (ctx.testing) return ctx.testing.abort()
    ctx.syncRequests()
    const controller = new AbortController()
    const original = JSON.stringify(n)
    try {
      const payload = n.request
        ? {flow: ctx.current, id: n.id, vars: previewInputs(ctx.current, n, samples), changes: ctx.changes}
        : previewRequest(ctx.current, n, samples)
      controller.step = {id: n.id, time: Date.now()}
      ctx.testing = controller
      ctx.timings()
      const res = await fetch(n.request ? '/flow-step' : '/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CuyMan-Language': language(),
          'X-CuyMan': $('meta[name=cuyman]').content
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      })
      const result = await res.json()
      if (!res.ok) throw new Error(result.error)
      if (controller.signal.aborted || node(n.id) !== n || original !== JSON.stringify(n)) return
      if (result.changes) ctx.changes = result.changes
      const failed = result.tests?.filter(row => row.ok === false).map(row => row.name) ?? []
      if (failed.length) notify(t('Pruebas fallidas: {names}', {names: failed.join(', ')}))
      if (result.skipped) throw new Error(t('Un script omitió el envío.'))
      const text = unpack(result).text
      try {
        JSON.parse(text)
      } catch {
        throw new Error(
          'HTTP ' +
            result.status +
            ' · ' +
            t('La respuesta no contiene JSON válido.') +
            (failed.length ? ' ' + t('Pruebas fallidas: {names}', {names: failed.join(', ')}) : '')
        )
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
      if (!root.hidden && ctx.selected === n.id && !$('#modal').open) await showResponse(n)
    } catch (e) {
      if (!controller.signal.aborted) notify(e.message)
    } finally {
      ctx.testing = null
      ctx.timings()
    }
  }

  function variablesPanel(n) {
    const box = $('#wfVars')
    if (!box) return
    const plan = dependencies(ctx.current)
    const {needs, sources} = plan.get(n.id)
    const consumers = ctx.current.nodes.flatMap(t =>
      plan
        .get(t.id)
        .needs.filter(i => i.binding?.from === n.id || (i.automatic && destinations(n).includes(t.id)))
        .map(i => t.name + ' · ' + i.key)
    )
    const collection = db.collections.find(c => c.id === n.collectionId)
    const env = environment()
    const scopes = [
      [env?.vars, t('Entorno') + ' · ' + env?.name],
      [collection?.vars, t('Colección') + ' · ' + collection?.name],
      [db.globals, t('Global')]
    ]
    box.innerHTML = html`<b>${t('Variables del paso · {n}', {n: needs.length})}</b>`
    if (!needs.length)
      box.innerHTML += html`<p>${n.request ? t('Esta solicitud no usa variables.') : n.type !== 'bash' ? t('Escribe {{nombre}} en la URL, las cabeceras o el cuerpo.', {nombre: '{' + t('nombre') + '}'}) : t('Usa "$CUYMAN_VAR_nombre" en tu comando.')}</p>`
    if (n.forEach) {
      const source = sources.find(s => s.id === n.forEach.from)
      box.innerHTML += html`<div class="wfLoop"><strong>↻ ${t('Por cada elemento')}</strong>
        <p>${source?.name || t('Falta el origen')} · <code>${listLabel(n.forEach.path)}[*]</code></p>
        <div class="loopControls"></div>
        <label>${t('Máximo de elementos')}<input type="number" id="wfLoopLimit" min="1" step="1" value="${n.forEach.limit ?? defaultLoopLimit}"></label>
        <p>${t('Si supera el máximo, el paso falla antes de empezar. Si un elemento falla, se procesan los demás y al final se sigue la ruta de error.')}</p>
        <button class="outline" id="wfLoopOff">${t('Quitar repetición')}</button></div>`
      loopControls($('.wfLoop .loopControls'), n.forEach, changes => {
        Object.assign(n.forEach, changes)
        mark()
        ctx.draw()
      })
      $('#wfLoopLimit').oninput = e => {
        n.forEach.limit = Number(e.target.value)
        mark()
      }
      $('#wfLoopOff').onclick = () => {
        n.forEach = null
        samples.delete(n.id)
        mark()
        ctx.draw()
        inspector()
      }
    }
    for (const {key, fields, automatic, binding: b, ready, origin, optional} of needs) {
      const source = optional && !b && !automatic ? variableOrigin(ctx.current, n, key) : undefined
      const lost = optional && !b && !automatic && !source
      const row = document.createElement('div')
      row.className = 'wfInput'
      row.innerHTML = html`<div><code>${key}</code><span class="${ready && !lost ? 'success' : 'error'}">${source ?? (lost ? t('Sin valor') : ready ? t('Vinculada') : t('Falta'))}</span></div>
        <small>${fields.join(', ')}${automatic ? html` · ${origin || t('Requiere un paso anterior')}` : ''}</small>`
      box.append(row)
      if (automatic) continue
      const copies = (optional ? [] : scopes).flatMap(([rows, label]) => {
        const r = rows?.findLast(r => r.enabled && r.key === key && r.value !== '')
        return r ? [{label, value: String(r.value)}] : []
      })
      const chosen = !b ? '' : b.from ? 'step:' + b.from : 'fixed'
      const dynamic = b && loopField(b, n.forEach)
      row.innerHTML += html`<select aria-label="${t('Origen de {key}', {key})}">
        <option value="">${optional ? t('Entorno, colección o script') : t('Elegir origen')}</option>
        ${option('fixed', b?.label ? t('Copia · {label}', {label: b.label}) : t('Valor fijo'), chosen)}
        ${joinHtml(copies.map((c, i) => option('copy:' + i, t('Copiar de {label}', {label: c.label}), chosen)))}
        ${joinHtml(sources.map(p => option('step:' + p.id, t('Paso · {name}', {name: p.name}), chosen)))}</select>`
      if (b?.from)
        row.innerHTML += html`<select aria-label="${t('Dato de {key}', {key})}">
        ${joinHtml(
          [
            ['json', t('Campo JSON')],
            ['status', t('Código de estado')],
            ['output', t('Salida de texto')]
          ].map(([v, label]) => option(v, label, b.field))
        )}</select>
        ${
          b.field === 'json'
            ? html`<input aria-label="${t('Ruta JSON de {key}', {key})}" value="${dynamic || pathLabel(b.path)}" placeholder="${t('Ej. data.0.id')}" ${dynamic || Array.isArray(b.path) ? 'readonly' : ''}>
          ${['http', 'join'].includes(node(b.from)?.type) ? html`<button class="outline wfChoose">${icon('braces', 15)}${t('Elegir en JSON')}</button>` : ''}`
            : ''
        }`
      else if (b)
        row.innerHTML += html`<input type="password" autocomplete="off" aria-label="${t('Valor de {key}', {key})}" value="${b.value}" placeholder="${t('Valor para este paso')}">`
      const [select, field] = row.querySelectorAll('select')
      const choose = row.querySelector('.wfChoose')
      if (choose) choose.onclick = () => showResponse(node(b.from), n.id, key)
      const input = row.querySelector('input')
      const assign = value => {
        samples.delete(n.id)
        n.bindings = {...n.bindings, [key]: value}
        if (!value) delete n.bindings[key]
        mark()
        ctx.draw()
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
            select.options[1].textContent = t('Valor fijo')
          }
          const ok = dependencies(ctx.current)
            .get(n.id)
            .needs.find(i => i.key === key).ready
          row.querySelector('span').className = ok ? 'success' : 'error'
          row.querySelector('span').textContent = ok ? t('Vinculada') : t('Falta')
          mark(input)
          ctx.draw()
        }
    }
    if (needs.some(i => !i.automatic))
      box.insertAdjacentHTML(
        'beforeend',
        html`<p>${t('Los valores fijos y las copias se guardan en texto plano en esta Mac. Solo puedes elegir pasos comunes a todas las rutas.')}</p>`
      )
    if (consumers.length)
      box.insertAdjacentHTML(
        'beforeend',
        html`<p><b>${t('Usan este paso')}</b><br>${joinHtml(consumers, html`<br>`)}</p>`
      )
    for (const id of new Set(destinations(n))) {
      const missing = plan.get(id)?.missing
      if (!missing?.length) continue
      const go = document.createElement('button')
      go.className = 'wfMissing error'
      go.textContent = t('{name} necesita {keys} →', {name: node(id).name, keys: missing.map(i => i.key).join(', ')})
      go.onclick = () => {
        ctx.selected = id
        ctx.link = null
        ctx.draw()
        inspector()
        ctx.viewport.showPanel()
        ctx.viewport.focus(node(ctx.selected))
        $('#wfVars').scrollIntoView({block: 'nearest'})
      }
      box.append(go)
    }
  }

  // Panel de una solicitud de colección: qué se envía, sus scripts y el entorno del flujo.
  // Solicitudes del flujo que se envían sin ejecutar sus scripts.
  const silent = () => ctx.current.nodes.filter(n => n.request?.item.events.length && !n.request.scripts)
  function linkedPanel(n, {field, check}) {
    const {item, collection, scripts} = n.request
    const source = sourceOf(n, db)
    const env = ctx.current.scope?.environment
    const envs = db.envs.some(e => e.id === env?.id) || !env ? db.envs : [env, ...db.envs]
    return html`<div class="wfLinked"><small>${collection}</small><code>${n.method} ${n.url}</code>
        <span>${requestParts(n.request).join(' · ')}</span>
        ${!source ? html`<p>${t('Ya no está en tus colecciones. El flujo usa su última copia.')}</p>` : outdated(n, db) ? html`<p class="wfStale">${t('Cambió en la colección. Se actualizará al guardar, probar o ejecutar.')}</p>` : ''}
        ${ctx.unsaved(n.request.id) ? html`<p class="wfStale">${t('Tiene cambios sin guardar en Solicitudes. Guárdala allí para usarlos en el flujo.')}</p>` : ''}
        <div class="menu">${outdated(n, db) ? button('wfSyncStep', 'sync', t('Traer cambios')) : ''}${source ? button('wfOpenRequest', 'edit', t('Abrir solicitud')) : ''}${button('wfUnlink', 'copy', t('Separar de la colección'), '')}</div></div>
      ${
        item.events.length
          ? html`<label class="wfCheck"><input type="checkbox" id="wfScripts" ${scripts ? 'checked' : ''}>${t('Ejecutar sus scripts y pruebas')}</label>
        ${scripts ? '' : html`<p>${t('Revisa los scripts antes de activarlos. Pueden leer y cambiar variables y enviar peticiones a otros destinos.')}</p>`}
        ${scripts && silent().length ? html`<p>${t(silent().length === 1 ? '{n} paso más tiene sus scripts desactivados.' : '{n} pasos más tienen sus scripts desactivados.', {n: silent().length})}</p>${button('wfScriptsAll', 'check', t('Activar en todos los pasos'))}` : ''}
        <details><summary>${t('Ver scripts')}</summary>${scriptList(n.request)}</details>`
          : ''
      }
      <label>${t('Entorno del flujo')}<select id="wfEnv">${joinHtml(envs.map(e => option(e.id, e.name, env?.id)))}</select></label>
      <div class="wfTestBar">${button('wfTest', 'send', t('Probar servicio'))}${button('wfResponse', 'braces', t('Ver JSON'))}</div>
      <div id="wfVars"></div>
      <p>${t('Lo que un script guarda en una variable lo usan los pasos siguientes. No cambia tu entorno.')}</p>
      ${field('threshold', t('Umbral de respuesta lenta (ms)'), 'number')}
      ${check('slowAsError', t('Usar la ruta de error si supera el umbral'))}
      ${check('recordBody', t('Guardar cuerpos en el historial'))}`
  }
  function bindLinked(n) {
    $('#wfUnlink').onclick = () => {
      const {r, c} = sourceOf(n, db) ?? {r: n.request.item}
      try {
        copyRequest(n, r, c)
      } catch (e) {
        notify(e.message)
      }
    }
    if ($('#wfSyncStep')) $('#wfSyncStep').onclick = () => ctx.updateRequests()
    if ($('#wfOpenRequest'))
      $('#wfOpenRequest').onclick = () => {
        const {r, c} = sourceOf(n, db)
        ctx.openRequest(r, c.id)
      }
    if ($('#wfScripts'))
      $('#wfScripts').onchange = e => {
        n.request.scripts = e.target.checked
        samples.delete(n.id)
        mark()
        inspector()
      }
    if ($('#wfScriptsAll'))
      $('#wfScriptsAll').onclick = () => {
        for (const step of silent()) {
          step.request.scripts = true
          samples.delete(step.id)
        }
        mark()
        inspector()
      }
    $('#wfEnv').onchange = e => {
      samples.clear()
      ctx.changes = []
      syncRequests(ctx.current, db, e.target.value)
      mark()
      ctx.draw()
      inspector()
    }
  }

  // Copia los campos de una solicitud simple para editarlos en el flujo.
  function copyRequest(n, r, c = {}) {
    if (['form-data', 'urlencoded', 'graphql', 'binary'].includes(r.format) || r.pathVars?.some(v => v.enabled)) {
      throw new Error(t('Para copiar al canvas usa una URL sin variables de ruta y un cuerpo de texto o JSON.'))
    }
    if (
      withAuth(r, c).auth.type !== 'none' ||
      r.events?.length ||
      c.events?.length ||
      (r.folders?.length && Object.values(c.folderEvents ?? {}).some(v => v.length))
    ) {
      throw new Error(t('Copia solo solicitudes simples sin scripts ni autorización automática.'))
    }
    const headers = r.headers.filter(h => h.enabled && (h.key || h.value)).map(h => [h.key.trim(), h.value])
    samples.delete(n.id)
    const body = r.format === 'Ninguno' || ['GET', 'HEAD'].includes(r.method) ? '' : r.body
    if (body && !headers.some(([k]) => k.toLowerCase() === 'content-type'))
      headers.push(['Content-Type', r.format === 'JSON' ? 'application/json' : 'text/plain; charset=utf-8'])
    delete n.request
    Object.assign(n, {
      name: r.name,
      method: r.method,
      url: r.url.trim(),
      body,
      headers: JSON.stringify(Object.fromEntries(headers), null, 2),
      bindings: n.bindings ?? {},
      collectionId: c.id
    })
    syncRequests(ctx.current, db)
    mark()
    ctx.draw()
    inspector()
    notify(t('Solicitud copiada. Revisa sus variables antes de guardar.'))
  }

  function inspector() {
    const n = node(ctx.selected)
    const services = db.collections.flatMap(c => c.items.map(r => ({r, c})))
    const field = (prop, label, type = 'text') =>
      html`<label>${label}<input data-prop="${prop}" type="${type}" value="${n[prop]}"></label>`
    const check = (prop, label) =>
      html`<label class="wfCheck"><input type="checkbox" data-prop="${prop}" ${n[prop] ? 'checked' : ''}>${label}</label>`
    const area = (prop, label) =>
      html`<label>${label}<textarea spellcheck="false" data-prop="${prop}">${n[prop]}</textarea></label>`
    const select = (prop, label, choices) =>
      html`<label>${label}<select data-prop="${prop}">${joinHtml(choices.map(([k, v]) => option(k, v, n[prop])))}</select></label>`
    const condition = n.type === 'condition',
      refreshing = condition && n.mode === 'refresh'
    const linked = n.request
    const request = !linked && (n.type === 'http' || refreshing)
    const standalone = !condition && n.type !== 'join'
    const incoming = ctx.current.nodes.filter(p => destinations(p).includes(n.id))
    const canRecover =
      incoming.length && incoming.every(p => p.type === 'http' && p.error === n.id && p.success !== n.id)
    const parallel = n.type === 'parallel'
    const ports = Object.entries(routes(n))
    function retryFields(key = '') {
      const rule = key ? n.retryOverrides?.[key] : n
      const input = (
        prop,
        label,
        max,
        fallback
      ) => html`<label>${label}<input type="number" min="0" max="${max}" step="1"
        data-retry-key="${key}" data-retry-prop="${prop}" aria-label="${label} · ${key ? t('Rama {key}', {key}) : t('Paralelo')}"
        value="${rule?.[prop] ?? (key ? '' : fallback)}" placeholder="${n[prop] ?? fallback}"></label>`
      return html`<section class="wfBranchRetries">${input('retries', t('Reintentos'), maxRetries, 0)}${input('retryDelayMs', t('Espera (ms)'), maxRetryDelay, 1000)}</section>`
    }
    const fork = n.type === 'join' && ctx.current.nodes.find(p => p.type === 'parallel' && p.join === n.id)
    const edit = $('#wfEdit')
    edit.innerHTML = html`<div class="wfEditTitle"><strong>${linked ? t('Solicitud de colección') : n.type === 'http' ? t('Servicio HTTP') : title(n)}</strong><span class="grow"></span>
      ${ctx.current.entry === n.id ? html`<small>${t('Inicio')}</small>` : !standalone ? '' : html`<button id="wfStart">${t('Hacer inicial')}</button>`}
      ${button('wfRemove', 'trash', '', 'square')}</div>
      <div class="wfNodeActions">${standalone ? button('wfRunFrom', 'send', t('Ejecutar desde aquí'), 'outline') : ''}${request ? button('wfCurl', 'code', 'cURL', '') : ''}</div>
      ${field('name', t('Nombre del paso'))}
      ${
        parallel
          ? html`<div class="wfBranchTitle"><b>${t('{n} ramas', {n: ports.length})}</b>${button('wfAddBranch', 'plus', t('Añadir rama'))}</div>
        <label>${t('Ramas simultáneas')}<select id="wfBranchLimit">
          <option value="">${t('Todas ({n})', {n: ports.length})}</option>
          ${joinHtml(ports.map((_, i) => option(i + 1, i === 0 ? '1 · ' + t('Secuencial') : String(i + 1), n.concurrency)))}
        </select></label>
        <div class="wfBranchTitle"><b>${t('Reintentos automáticos')}</b></div>
        ${retryFields()}
        <p id="wfRetrySummary"></p>
        <p>${t('Se repite la rama completa y se mantiene su plaza durante la espera. Verifica que sea seguro repetir sus operaciones.')}</p>
        <button id="wfNodeRetry" class="outline" hidden>↻ ${t('Reejecutar ramas fallidas')}</button>
        <p>${t('Todas se reúnen en')} <b>${node(n.join)?.name || t('Unión')}</b>. ${t('Anidar conserva los pasos de esa rama y añade otra en paralelo con su propia unión.')}</p>
        <div class="wfBranches">${ports.map(
          ([key, id]) => html`<div>
          <div><b>${t('Rama {key}', {key})}</b><span class="grow"></span>
            <button data-nest="${key}" aria-label="${t('Anidar paralelo en rama {key}', {key})}">${icon('layers', 14)} ${t('Anidar')}</button>
            <button data-remove-branch="${key}" title="${t('Quitar rama {key}', {key})}" aria-label="${t('Quitar rama {key}', {key})}" ${ports.length <= 2 ? 'disabled' : ''}>${icon('trash', 14)}</button></div>
          <select data-branch="${key}" aria-label="${t('Destino de rama {key}', {key})}"><option value="">${t('Sin conectar')}</option>${joinHtml(
            ctx.current.nodes.filter(t => t !== n && t.type !== 'join').map(t => option(t.id, t.name, id))
          )}</select>
          <details ${n.retryOverrides?.[key] ? 'open' : ''}><summary>${t('Personalizar reintentos')}</summary>
            ${retryFields(key)}<p>${t('Deja un campo vacío para usar el valor del paralelo.')}</p></details>
        </div>`
        )}</div>`
          : ''
      }
      ${
        n.type === 'join'
          ? html`${select('policy', t('Continuar por éxito si'), [
              ['all', t('Funcionan todas las ramas')],
              ['any', t('Funciona al menos una')]
            ])}${html`<p>${t(
              'Espera todas las ramas de {name}. Puedes evaluar {fields} o el código de cada rama con .status.',
              {
                name: fork?.name || t('su paralelo'),
                fields: fork
                  ? Object.keys(routes(fork))
                      .map(k => k + '.ok')
                      .join(', ')
                  : 'A.ok'
              }
            )}</p>`}`
          : ''
      }
      ${
        condition
          ? [
              select(
                'mode',
                t('Acción'),
                [
                  ['route', t('Decidir entre Sí y No')],
                  ['refresh', t('Renovar token en 401')],
                  ['retry', t('Reintentar al coincidir')]
                ].filter(([value]) => value === 'route' || canRecover || n.mode === value)
              ),
              refreshing
                ? html`<p>${t('Conecta el error de un HTTP. Solo ante 401 se llamará al servicio de abajo. Se repetirá la petición original una vez con Authorization Bearer. El token nuevo se usa solo en ese intento.')}</p>
          ${field('tokenPath', t('Campo del token (ej. data.access_token)'))}`
                : [
                    select('rule', t('Evaluar'), [
                      ['status', t('Código HTTP')],
                      ['json', t('Campo JSON')],
                      ['timeout', t('Tiempo agotado')]
                    ]),
                    n.rule === 'status'
                      ? field('codes', t('Código o rango (ej. 403, 429 o 500-599)'))
                      : n.rule === 'json'
                        ? [field('path', t('Ruta JSON (ej. datos.0.id)')), field('equals', t('Es igual a'))]
                        : '',
                    n.mode === 'retry'
                      ? html`${field('attempts', t('Reintentos (1 a 5)'), 'number')}${field('delay', t('Espera inicial en ms'), 'number')}<p>${t('Conecta al error del servicio. La espera se duplica hasta 60 s. Verifica que sea seguro repetir la operación.')}</p>`
                      : html`<p>${t('Si el campo no existe, sigue No. Para renovar o reintentar conecta la condición solo al error de un HTTP.')}</p>`
                  ]
            ]
          : ''
      }
      ${
        n.type === 'bash'
          ? html`${area('command', t('Comando Bash'))}<div id="wfVars"></div>${field('cwd', t('Directorio de trabajo (opcional)'))}
        <p>${t('Usa "$CUYMAN_PREVIOUS_OUTPUT" y "$CUYMAN_PREVIOUS_STATUS" para leer el paso anterior o "$CUYMAN_VAR_id" para asignar una variable.')}</p>`
          : linked
            ? linkedPanel(n, {field, check})
            : !request
              ? ''
              : html`<label>${refreshing ? t('Copiar solicitud de') : t('Usar una solicitud de')}<select id="wfCopy"><option value="">${t('Mis colecciones')}</option>${joinHtml(services.map(({r, c}, i) => option(i, [c.name, ...(r.folders ?? []), r.name].join(' / '))))}</select></label>
      <p id="wfCopyError" class="error" role="alert" hidden></p>
      <div class="wfUrl"><select aria-label="${t('Método')}" data-prop="method">${joinHtml(methods.map(m => option(m, m, n.method)))}</select>
        <input data-prop="url" aria-label="${t('URL del servicio')}" value="${n.url}"></div>
      ${
        refreshing
          ? html`<div id="wfVars"></div><p>${t('Usa variables como {{refreshToken}}. La respuesta de renovación se omite del historial.')}</p>`
          : html`<div class="wfTestBar">${button('wfTest', 'send', t('Probar servicio'))}${button('wfResponse', 'braces', t('Ver JSON'))}</div>
      <div id="wfVars"></div>
      ${field('threshold', t('Umbral de respuesta lenta (ms)'), 'number')}
      ${check('slowAsError', t('Usar la ruta de error si supera el umbral'))}
      <p>${t('0 desactiva el aviso de lentitud. El tiempo incluye la descarga de la respuesta.')}</p>`
      }
      <details ${refreshing ? 'open' : ''}><summary>${t('Cabeceras y cuerpo')}</summary>${area('headers', t('Cabeceras en JSON'))}${area('body', t('Cuerpo de texto o JSON'))}
        <p>${t('Variables del paso anterior: {{previousStatus}} y {{previousOutput}}.')}</p>
        ${refreshing ? '' : check('recordBody', t('Guardar cuerpos en el historial'))}</details>`
      }
      <div class="wfRoutes">${(parallel ? [] : ['success', 'error']).map(
        route => html`<label class="${route}">${portName(n, route)}
        <select data-prop="${route}"><option value="">${refreshing && route === 'success' ? t('Éxito del servicio') : t('Finalizar')}</option>${joinHtml(
          ctx.current.nodes.filter(t => t !== n).map(t => option(t.id, t.name, n[route]))
        )}</select></label>`
      )}</div>
      <p>${t('Los pasos se guardan en esta Mac. Evita incluir secretos en comandos, direcciones o cabeceras.')}</p>`
    if (parallel) {
      $('#wfAddBranch').onclick = () => ctx.appendBranch(n, 'http')
      $('#wfBranchLimit').onchange = e => {
        if (e.target.value) n.concurrency = Number(e.target.value)
        else delete n.concurrency
        mark()
        ctx.draw()
      }
      const retryInputs = edit.querySelectorAll('[data-retry-prop]')
      function describeRetries() {
        const attempts = (n.retries ?? 0) + 1
        $('#wfRetrySummary').textContent = n.retries
          ? t('Hasta {n} intentos por rama, con {ms} ms entre intentos.', {n: attempts, ms: n.retryDelayMs ?? 1000})
          : t('Sin reintentos por defecto. Puedes personalizar cada rama.')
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
      $('#wfNodeRetry').onclick = () => ctx.retryBranches(n.id)
      ctx.refreshBranchButtons()
      edit.querySelectorAll('[data-nest]').forEach(b => (b.onclick = () => ctx.nested(n, b.dataset.nest)))
      edit
        .querySelectorAll('[data-remove-branch]')
        .forEach(b => (b.onclick = () => ctx.removeBranch(n, b.dataset.removeBranch)))
      edit.querySelectorAll('[data-branch]').forEach(
        s =>
          (s.onchange = () => {
            if (s.value) ctx.connect(n, s.dataset.branch, s.value)
            else {
              setRoute(n, s.dataset.branch, '')
              mark()
              ctx.draw()
              inspector()
            }
          })
      )
    }
    edit.querySelectorAll('[data-prop]').forEach(
      input =>
        (input.oninput = () => {
          const prop = input.dataset.prop
          if (
            ['success', 'error'].includes(prop) &&
            input.value &&
            createsCycle(ctx.current.nodes, n.id, input.value)
          ) {
            input.value = n[prop]
            return notify(t('Esta conexión formaría un ciclo. Elige otro paso.'))
          }
          if (['method', 'url', 'headers', 'body'].includes(prop)) samples.delete(n.id)
          n[prop] =
            input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.value
          if (prop === 'mode' || prop === 'rule') {
            const defaults = ctx.make('condition')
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
            ctx.draw()
            inspector()
            return
          }
          if (['policy', 'path', 'equals', 'codes'].includes(prop)) ctx.draw()
          mark(input.matches('textarea,input:not([type=checkbox])') ? input : null)
          if (['name', 'method', 'success', 'error', 'url', 'body', 'headers', 'command'].includes(prop)) {
            ctx.draw()
            variablesPanel(n)
          }
        })
    )
    if ($('#wfRunFrom')) {
      $('#wfRunFrom').onclick = () => runFrom(n)
      $('#wfRunFrom').disabled = ctx.status.running.includes(ctx.current.id)
    }
    if ($('#wfCurl')) {
      $('#wfCurl').title = t('Importar cURL en este paso')
      $('#wfCurl').onclick = () => ctx.pasteStep(n)
      edit.querySelector('[data-prop=url]').onpaste = e => {
        const text = e.clipboardData.getData('text/plain')
        if (/^\s*curl\s/i.test(text)) {
          e.preventDefault()
          ctx.pasteStep(n, text)
        }
      }
    }
    edit.scrollTop = 0
    variablesPanel(n)
    if ($('#wfTest')) {
      $('#wfTest').onclick = () => testService(n)
      $('#wfTest').title = t('Envía una solicitud real sin ejecutar los demás pasos')
      $('#wfResponse').onclick = () => showResponse(n)
      ctx.timings()
    }
    if (linked) bindLinked(n)
    if ($('#wfStart'))
      $('#wfStart').onclick = () => {
        ctx.current.entry = n.id
        mark()
        ctx.draw()
        inspector()
      }
    $('#wfRemove').disabled = !!ctx.keepReason(n)
    $('#wfRemove').title = ctx.keepReason(n) || t('Quitar paso (Suprimir)')
    $('#wfRemove').setAttribute('aria-label', t('Quitar paso'))
    $('#wfRemove').onclick = () => ctx.removeStep(n)
    if ($('#wfCopy'))
      $('#wfCopy').onchange = e => {
        const service = services[e.target.value]
        if (!service) return
        const {r, c} = service
        $('#wfCopyError').hidden = true
        try {
          if (refreshing) return copyRequest(n, r, c)
          linkStep(n, r, c, db, !needsReview(c))
          samples.delete(n.id)
          syncRequests(ctx.current, db)
          mark()
          ctx.draw()
          inspector()
          if (needsReview(c) && n.request.item.events.length)
            notify(t('Colección importada: revisa los scripts y actívalos en este panel.'))
        } catch (e) {
          // El motivo se queda a la vista: un aviso breve parece que no ha pasado nada.
          $('#wfCopyError').textContent = e.message
          $('#wfCopyError').hidden = false
        }
      }
  }

  return {inspector, showResponse, available}
}
