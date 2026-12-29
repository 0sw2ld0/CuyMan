import {language, t} from './i18n.js'
import {authName} from './auth.js'
import {differences} from './diff.js'
import {methods, request} from './model.js'
import {html, joinHtml} from './html.js'
import {captureRoutes} from './mock-capture.js'

const $ = s => document.querySelector(s)
const vault = window.webkit?.messageHandlers?.cuymanVault
const btn = (id, text, style = 'outline') => html`<button type="button" class="${style}" id="${id}">${text}</button>`
const check = (id, text) => html`<label class="toolCheck"><input type="checkbox" id="${id}">${text}</label>`
const message = e => e?.message ?? String(e)
export const bind = (id, fn) =>
  ($(id).onclick = async e => {
    const button = e.currentTarget
    button.disabled = true
    try {
      await fn()
    } catch (error) {
      if (button.isConnected) {
        const box = $('.dialogError')
        box.hidden = false
        box.textContent = message(error)
        box.scrollIntoView({block: 'nearest'})
      }
    } finally {
      button.disabled = false
    }
  })

export async function toolRequest(path, input) {
  const res = await fetch('/' + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CuyMan-Language': language(),
      'X-CuyMan': $('meta[name=cuyman]').content
    },
    body: JSON.stringify(input)
  })
  const result = await res.json()
  if (!res.ok) throw Error(result.error || t('No se pudo completar la operación.'))
  return result
}

export async function authorize(payload) {
  if (!payload.vault) return
  if (!vault) throw Error(t('Esta solicitud usa el Llavero. Ábrela en la app de CuyMan para Mac.'))
  const origin = new URL(payload.url).origin
  payload.vault.ticket = await vault.postMessage({action: 'authorize', name: payload.vault.name, origin})
}

export function vaultDialog({dialog, origin, use, auth, notify}) {
  if (!vault) return notify(t('El Llavero está disponible en la app de CuyMan para macOS.'))
  dialog(
    t('Llavero de macOS'),
    html`<div class="toolStack" id="vaultBox">
    <p>${t('Elige un secreto para esta solicitud o guarda uno nuevo. Solo se usará en el destino autorizado.')}</p>
    <div id="vaultList">${t('Consultando el Llavero…')}</div>
    <div class="toolLine"><label>${t('Nombre')}<input id="vaultName" placeholder="token-qa" maxlength="64"></label>
    <label>${t('Origen permitido')}<input id="vaultOrigin" value="${origin}" placeholder="${t('https://api.ejemplo.com')}"></label></div>
    <label>${t('Token o contraseña')}<input id="vaultValue" autocomplete="new-password" type="password"></label>
    <p>${t('Usa HTTPS o un servidor local. La colección guarda únicamente el nombre. Para renovar un secreto usa el mismo nombre y destino.')}</p>
    <div class="toolEnd">${btn('vaultSave', t('Guardar y usar'), 'primary')}</div></div>`
  )
  const password = $('#vaultValue')
  $('#modal').addEventListener(
    'close',
    () => {
      password.value = ''
    },
    {once: true}
  )
  const apply = name => {
    use('{{vault:' + name + '}}')
    $('#modal').close()
    notify(t('Llavero') + ' · ' + name + ' · ' + authName(auth))
  }
  async function list() {
    const box = $('#vaultList')
    const rows = await vault.postMessage({action: 'list'})
    if (!box.isConnected) return
    box.innerHTML =
      joinHtml(
        rows.map(
          ({name, origin}, i) => html`<div class="secretRow"><div><strong>${name}</strong><small>${origin}</small></div>
      ${btn('useSecret' + i, t('Usar'))}${btn('removeSecret' + i, t('Eliminar'), 'danger')}</div>`
        )
      ) || html`<p>${t('Aún no hay secretos de CuyMan.')}</p>`
    rows.forEach(({name, origin}, i) => {
      bind('#useSecret' + i, () => apply(name))
      const remove = $('#removeSecret' + i)
      bind('#removeSecret' + i, async () => {
        if (!remove.dataset.confirm) {
          remove.dataset.confirm = 'yes'
          remove.textContent = t('Confirmar borrado')
          return
        }
        await vault.postMessage({action: 'remove', name})
        await list()
      })
    })
  }
  bind('#vaultSave', async () => {
    const name = $('#vaultName').value.trim(),
      value = $('#vaultValue').value
    if (!/^[\w.-]{1,64}$/.test(name) || !value) throw Error(t('Usa un nombre sin espacios y escribe el secreto.'))
    const dest = new URL($('#vaultOrigin').value)
    if (dest.pathname !== '/' || dest.search || dest.hash || dest.username || dest.password)
      throw Error(t('Indica solo el origen, sin ruta ni credenciales.'))
    const existing = await vault.postMessage({action: 'list'})
    const save = $('#vaultSave')
    if (!save) return
    if (existing.some(row => row.name === name) && save.dataset.replace !== name) {
      save.textContent = t('Confirmar reemplazo de {name}', {name})
      save.dataset.replace = name
      return
    }
    await vault.postMessage({action: 'save', name, value, origin: dest.origin})
    if (save.isConnected) apply(name)
  })
  list().catch(e => notify(message(e)))
}

export function compareDialog({dialog, envs, selected, method, url, run, editEnv, scripts}) {
  const order = [...envs].sort((a, b) => Number(b.id === selected) - Number(a.id === selected))
  dialog(
    t('Comparar entornos'),
    html`<div class="toolStack wideTool" id="compareBox">
    <strong class="toolEndpoint">${method} · ${url}</strong>
    <p>${t('El primer entorno marcado será la referencia. Cada envío usa una copia independiente de las variables.')}</p>
    <div class="envChoices">${joinHtml(order.map((e, i) => check('cmp' + i, e.name)))}${btn('manageCompare', t('Gestionar entornos'), '')}</div>
    <p>${t('Se enviará una solicitud real por entorno.')}${scripts ? ' ' + t('Se ejecutarán los scripts activados, incluidas las solicitudes secundarias.') : ''}</p>
    ${!['GET', 'HEAD', 'OPTIONS'].includes(method) || scripts ? check('cmpConsent', t('Confirmo los envíos y sus posibles cambios en los servicios.')) : ''}
    <div class="toolEnd"><span id="cmpProgress" role="status"></span>${btn('cmpStart', t('Comparar respuestas'), 'primary')}</div>
    <div id="cmpResults"></div></div>`
  )
  $('#cmp0').checked = true
  if (order.length === 2) $('#cmp1').checked = true
  const start = $('#cmpStart'),
    box = $('#cmpResults'),
    progress = $('#cmpProgress')
  let cancel
  $('#manageCompare').onclick = editEnv
  $('#modal').addEventListener('close', () => cancel?.abort(), {once: true})
  start.onclick = async () => {
    if (cancel) {
      cancel.abort()
      return
    }
    const targets = order.filter((_, i) => $('#cmp' + i).checked)
    if (targets.length < 2 || targets.length > 8) {
      progress.textContent = t('Elige entre 2 y 8 entornos.')
      return
    }
    if ($('#cmpConsent') && !$('#cmpConsent').checked) {
      progress.textContent = t('Confirma los envíos para continuar.')
      return
    }
    cancel = new AbortController()
    start.textContent = t('Cancelar')
    const inputs = $('#compareBox').querySelectorAll('input,#manageCompare')
    inputs.forEach(x => (x.disabled = true))
    box.replaceChildren()
    const results = []
    for (const env of targets) {
      progress.textContent = t('Consultando {name}…', {name: env.name})
      try {
        results.push({...(await run(env, cancel)), name: env.name})
      } catch (e) {
        results.push({name: env.name, error: message(e)})
      }
      if (cancel.signal.aborted || !box.isConnected) break
    }
    progress.textContent = cancel.signal.aborted ? t('Comparación cancelada') : t('{n} entornos', {n: targets.length})
    inputs.forEach(x => (x.disabled = false))
    cancel = null
    start.textContent = t('Comparar de nuevo')
    const [first] = results
    const show = v => {
      if (v === undefined) return t('Ausente')
      const text = JSON.stringify(v)
      return text.length > 1200 ? text.slice(0, 1200) + '…' : text
    }
    box.innerHTML = joinHtml(
      results.map((r, i) => {
        const diff = i && !first.error && !r.error ? differences(first.text, r.text) : null
        const status = r.error ? t('Error') : `HTTP ${r.status} · ${r.ms} ms · ${r.size} B`
        const badge = !i
          ? t('Referencia')
          : !diff
            ? t('Sin comparación')
            : diff.rows.length || diff.truncated
              ? t('{n} diferencias', {n: diff.rows.length + (diff.truncated ? '+' : '')})
              : t('Cuerpo idéntico')
        return html`<section class="compareResult"><div class="toolLine"><strong>${r.name}</strong>
        <span class="${r.error || r.status !== first.status ? 'danger' : 'muted'}">${status}</span><b>${badge}</b></div>
        ${r.error ? html`<p class="danger">${r.error}</p>` : html`<details><summary>${t('Ver respuesta')}</summary><pre>${(r.pretty ?? r.text).slice(0, 64000)}</pre></details>`}
        ${
          diff?.rows.length
            ? html`<table><thead><tr><th>${t('Ruta')}</th><th>${first.name}</th><th>${r.name}</th></tr></thead><tbody>${diff.rows.map(
                d =>
                  html`<tr><td>${d.path}<small>${d.kind}</small></td><td>${show(d.left)}</td><td>${show(d.right)}</td></tr>`
              )}</tbody></table>`
            : ''
        }</section>`
      })
    )
  }
}

// `calls` son llamadas ya ejecutadas que se añaden como rutas; `executed` devuelve las de esta sesión.
export async function mockDialog({dialog, use, copy, unpack, openFlow, calls, executed, useEnvironment}) {
  const call = (action, data) => toolRequest('mock', {action, ...data})
  const state = await call('status')
  const fresh = () => ({
    method: 'GET',
    path: '/usuarios/:id',
    status: 200,
    delay: 0,
    initialFailures: 0,
    failureStatus: 503,
    json: true,
    body: '{\n  "id": 1,\n  "nombre": "Cuyturo"\n}'
  })
  const examples = [
    ['usuario', t('Consultar usuario'), 'GET · 200', fresh()],
    [
      'pedido',
      t('Crear pedido'),
      'POST · 201',
      {...fresh(), method: 'POST', path: '/pedidos', status: 201, body: '{"pedido":42,"estado":"creado"}'}
    ],
    [
      'lento',
      t('Servicio lento'),
      'GET · ' + t('1,5 s'),
      {...fresh(), path: '/catalogo', delay: 1500, body: '[{"nombre":"Alfalfa","stock":12}]'}
    ],
    [
      'fallo',
      t('Fallo temporal'),
      'GET · 503 → 503 → 200',
      {...fresh(), path: '/inventario', initialFailures: 2, body: '{"disponible":true}'}
    ]
  ]
  let rows = state.rows.length ? state.rows : [fresh()],
    current = 0
  let summary = ''
  // Añade rutas de lo ejecutado. La ruta de ejemplo sin tocar sobra.
  function capture(list) {
    const initial = !state.rows.length && rows.length === 1 && JSON.stringify(rows[0]) === JSON.stringify(fresh())
    const result = captureRoutes(list, initial ? [] : rows)
    if (result.rows.length) rows = result.rows
    current = Math.max(0, rows.indexOf(result.first))
    summary = [
      result.added
        ? t(result.added === 1 ? 'Se añadió {n} ruta de lo ejecutado.' : 'Se añadieron {n} rutas de lo ejecutado.', {
            n: result.added
          })
        : t('No se añadió ninguna ruta.'),
      result.repeated ? t('Las llamadas repetidas a la misma ruta usan la última respuesta correcta.') : '',
      result.skipped.length ? t('Sin simular: {list}', {list: result.skipped.join(', ')}) : ''
    ]
      .filter(Boolean)
      .join(' ')
  }
  if (calls) capture(calls)
  dialog(
    t('Servidor simulado'),
    html`<div class="toolStack wideTool" id="mockBox">
    <p id="mockCaptured" class="notice" role="status" hidden></p>
    <details id="mockGuide" ${state.origin || calls ? '' : 'open'}>
      <summary>${t('Guía rápida · Tu primer mock')}</summary>
      <div class="mockSteps"><b>1 · ${t('Elige un ejemplo')}</b><b>2 · ${t('Edita e inicia')}</b><b>3 · ${t('Prueba la ruta')}</b></div>
      <div class="mockExamples">${examples.map(([key, title, meta]) => html`<button type="button" data-mock-example="${key}"><b>${title}</b><small>${meta}</small></button>`)}</div>
      <p id="mockHint" role="status"></p>
    </details>
    <div class="toolLine"><span id="mockAddress"></span><label>${t('Puerto')}<input id="mockPort" type="number" min="0" max="65535" value="0"></label>
      ${btn('mockStop', t('Detener'), 'danger')}${btn('mockStart', t('Iniciar'), 'primary')}</div>
    <p>${t('Solo en esta Mac. El puerto 0 elige uno libre. Las rutas y las respuestas se mantienen en memoria hasta detener el servidor o cerrar CuyMan.')}</p>
    <div class="toolLine" id="mockActions" hidden>
      ${btn('mockTry', t('Probar ruta'), 'primary')}${btn('mockEnv', t('Usar en un entorno'))}${btn('mockFlow', t('Crear flujo paralelo'))}
      <small id="mockTarget"></small>
    </div>
    <pre id="mockPreview" role="status" hidden></pre>
    <div class="toolSplit"><div><div id="mockRoutes"></div>${btn('mockAdd', '+ ' + t('Añadir ruta'))}${executed ? btn('mockExecuted', '+ ' + t('De lo ejecutado')) : ''}</div><div class="toolStack">
      <div class="toolLine"><label>${t('Método')}<select id="mockMethod">${methods.map(m => html`<option>${m}</option>`)}</select></label>
      <label>${t('Ruta')}<input id="mockPath" placeholder="/usuarios/:id"></label></div>
      <div class="toolLine"><label>${t('Estado HTTP')}<input id="mockStatus" type="number" min="200" max="599"></label>
      <label>${t('Demora en ms')}<input id="mockDelay" type="number" min="0" max="60000"></label>${check('mockJson', 'JSON')}</div>
      <div class="toolLine"><label>${t('Fallos iniciales')}<input id="mockInitialFailures" type="number" min="0" max="1000"></label>
      <label>${t('Código de fallo')}<input id="mockFailureStatus" type="number" min="400" max="599"></label></div>
      <p id="mockSequence"></p>
      <label>${t('Respuesta normal')}<textarea id="mockBody" spellcheck="false"></textarea></label>
      <div class="toolLine">${btn('mockRemove', t('Eliminar ruta'), 'danger')}${btn('mockCopy', t('Copiar URL'))}${btn('mockUse', t('Crear solicitud'))}</div>
    </div></div><div class="toolLine"><strong>${t('Últimas llamadas')}</strong>${btn('mockRefresh', t('Actualizar'), '')}</div><div id="mockHits"></div></div>`
  )
  const fields = ['method', 'path', 'status', 'delay', 'initialFailures', 'failureStatus', 'json', 'body']
  const field = k => $('#mock' + k[0].toUpperCase() + k.slice(1))
  const changed = () => JSON.stringify(rows) !== JSON.stringify(state.rows)
  const box = $('#mockBox')
  const address = () => state.origin + rows[current].path.replace(/\/:[^/]+/g, '/1')
  let chosen = !!calls
  const origins = () => [...new Set(rows.map(r => r.source).filter(Boolean))]
  function routeList() {
    const row = rows[current]
    const ready = !!state.origin && !changed()
    const step = ready ? 2 : chosen || state.origin ? 1 : 0
    box.querySelectorAll('.mockSteps b').forEach((el, i) => el.classList.toggle('active', i === step))
    $('#mockActions').hidden = !ready
    $('#mockEnv').hidden = !origins().length
    $('#mockCaptured').hidden = !summary
    $('#mockCaptured').textContent =
      summary && ready
        ? t('Pulsa Usar en un entorno para que tus solicitudes y flujos llamen a este servidor.')
        : summary
    $('#mockTarget').textContent = ready ? row.method + ' ' + address() : ''
    $('#mockPreview').hidden = true
    $('#mockHint').textContent = [
      t(
        'Elige un ejemplo o edita la ruta de abajo. En /usuarios/:id, el parámetro :id acepta cualquier identificador. La respuesta es fija.'
      ),
      t('Ajusta el método, la ruta y la respuesta.') +
        ' ' +
        (state.origin
          ? t('Pulsa Aplicar cambios para reiniciar todas las secuencias y el historial.')
          : t('Deja el puerto en 0 y pulsa Iniciar servidor.')),
      t('Pulsa Probar ruta para ver la respuesta aquí o Crear solicitud para abrir el cliente HTTP.') +
        ' ' +
        (row.initialFailures
          ? t(
              'Cada prueba consume un intento. Para ver la secuencia completa en Flujos, pulsa Aplicar cambios y luego Crear flujo paralelo.'
            )
          : t('Prueba también Fallo temporal para practicar los reintentos.'))
    ][step]
    $('#mockSequence').textContent = row.initialFailures
      ? row.initialFailures +
        ' × HTTP ' +
        row.failureStatus +
        ' → HTTP ' +
        row.status +
        '. ' +
        t('Aplicar cambios reinicia los contadores.')
      : t('Usa 0 para devolver siempre la respuesta normal. Prueba con 2 fallos de tipo 503 y luego un 200.')
    $('#mockRoutes').innerHTML = joinHtml(
      rows.map(
        (r, i) =>
          html`<button type="button" data-route-index="${i}" class="${i === current ? 'selectedTool' : ''}"><b>${r.method}</b> ${r.path}</button>`
      )
    )
    $('#mockRoutes')
      .querySelectorAll('button')
      .forEach(
        (b, i) =>
          (b.onclick = () => {
            current = i
            draw()
          })
      )
    $('#mockRemove').disabled = rows.length === 1
    $('#mockCopy').disabled = $('#mockUse').disabled = !state.origin || changed()
  }
  function draw() {
    const running = !!state.origin
    $('#mockAddress').textContent = state.origin || t('Servidor detenido')
    $('#mockPort').disabled = running
    if (running) $('#mockPort').value = new URL(state.origin).port
    $('#mockStop').hidden = !running
    $('#mockStart').textContent = running ? t('Aplicar cambios') : t('Iniciar servidor')
    $('#mockHits').textContent = state.hits.length
      ? state.hits
          .map(h => new Date(h.time).toLocaleTimeString() + '   ' + h.method + ' ' + h.path + '  ·  ' + h.status)
          .join('\n')
      : t('Aún no hay llamadas.')
    for (const k of fields) {
      const el = field(k)
      const prop = k === 'json' ? 'checked' : 'value'
      el[prop] = rows[current][k]
      el.oninput = () => {
        chosen = true
        rows[current][k] = el.type === 'number' ? el.valueAsNumber : el[prop]
        routeList()
      }
    }
    routeList()
  }
  async function command(action) {
    const next = await call(action, {port: Number($('#mockPort').value), rows})
    if (!box.isConnected) return
    Object.assign(state, next)
    if (action === 'start') {
      current = state.rows.findIndex(r => r.path === rows[current].path && r.method === rows[current].method)
      if (current < 0) current = 0
      rows = structuredClone(next.rows)
    }
    $('.dialogError').hidden = true
    draw()
  }
  for (const action of ['start', 'stop', 'status'])
    bind(action === 'status' ? '#mockRefresh' : action === 'stop' ? '#mockStop' : '#mockStart', () => command(action))
  $('#mockAdd').onclick = () => {
    chosen = true
    rows.push({...fresh(), path: '/ruta-' + (rows.length + 1)})
    current = rows.length - 1
    draw()
  }
  if (executed)
    $('#mockExecuted').onclick = () => {
      chosen = true
      capture(executed())
      draw()
    }
  bind('#mockEnv', () => useEnvironment(origins(), state.origin))
  $('#mockRemove').onclick = () => {
    rows.splice(current, 1)
    current = 0
    draw()
  }
  for (const [key, , , sample] of examples) {
    box.querySelector('[data-mock-example=' + key + ']').onclick = () => {
      // Solo se sustituye el borrador inicial intacto. Conserva rutas editadas o activas.
      const pristine =
        !state.origin && !chosen && rows.length === 1 && JSON.stringify(rows[0]) === JSON.stringify(fresh())
      const match = rows.findIndex(r => Object.keys(sample).every(k => sample[k] === r[k]))
      if (pristine) rows[0] = {...sample}
      else if (match >= 0) current = match
      else {
        const r = {...sample}
        let suffix = 2
        while (rows.some(x => x.method === r.method && x.path === r.path)) {
          r.path = sample.path.replace(/^(\/[^/]+)/, '$1-' + suffix++)
        }
        current = rows.push(r) - 1
      }
      chosen = true
      draw()
    }
  }
  bind('#mockTry', async () => {
    const row = rows[current],
      url = address(),
      preview = $('#mockPreview')
    preview.hidden = false
    preview.textContent = t('Esperando respuesta…')
    let result
    try {
      result = unpack(await toolRequest('send', {method: row.method, url, headers: [], body: '', timeout: 65}))
    } catch (error) {
      preview.hidden = true
      throw error
    }
    if (!box.isConnected || row !== rows[current] || preview.hidden) return
    await command('status')
    if (!box.isConnected || row !== rows[current] || changed() || url !== address()) return
    preview.hidden = false
    preview.textContent = 'HTTP ' + result.status + ' · ' + result.ms + ' ms\n' + (result.pretty ?? result.text)
    $('.dialogError').hidden = true
  })
  $('#mockFlow').onclick = () => {
    const route = {...rows[current], url: address()}
    $('#modal').close()
    openFlow(route)
  }
  $('#mockCopy').onclick = () => {
    const url = address()
    $('#modal').close()
    copy(url)
  }
  $('#mockUse').onclick = () => {
    const r = rows[current]
    $('#modal').close()
    use(request(t('Simulación {path}', {path: r.path}), r.method, address()))
  }
  rows = structuredClone(rows)
  draw()
}

export function debugDialog({dialog, flow, points, redraw}) {
  const nodes = flow.nodes
  const name = id => nodes.find(n => n.id === id)?.name || ''
  const bash = nodes.filter(n => n.type === 'bash')
  dialog(
    t('Depurar') + ' · ' + flow.name,
    html`<div class="toolStack wideTool" id="debugBox">
    <p>${t('Pausa antes del primer paso. Marca los pasos donde quieras detenerte al continuar. Una lista se ejecuta como un paso con su concurrencia habitual.')}</p>
    <div class="toolSplit"><div><strong>${t('Puntos de interrupción')}</strong><div id="debugNodes">${joinHtml(nodes.map((n, i) => check('break' + i, n.name)))}</div></div>
      <div class="toolStack"><strong id="debugState">${t('Listo para depurar')}</strong>
      <div id="debugInfo">${bash.length ? bash.map(n => html`<strong>${n.name}</strong><pre>${n.command}</pre>`) : ''}
      <p>${t('Se ejecutará una copia del flujo con llamadas reales, sin activar ni cambiar su cron. La sesión se descarta al cerrar.')}</p>
      ${bash.length ? check('debugBash', t('He revisado los comandos y autorizo su ejecución local.')) : ''}</div>
      <div class="toolLine">${btn('dbgStart', t('Iniciar depuración'), 'primary')}${btn('dbgStep', t('Paso a paso'), 'primary')}${btn('dbgContinue', t('Continuar'))}${btn('dbgStop', t('Detener'), 'danger')}</div>
      <div id="debugTrace"></div></div></div></div>`
  )
  const root = $('#debugBox')
  let session,
    timer,
    closed = false,
    busy = false
  const labels = {
    running: t('Ejecutando'),
    paused: t('En pausa'),
    success: t('Finalizado'),
    error: t('Error'),
    cancelled: t('Detenido'),
    skipped: t('Omitido'),
    recovered: t('Recuperado'),
    retrying: t('Reintentando')
  }
  const call = (action, data) =>
    toolRequest('debug', {action, id: session?.id, pause: session?.pause, points: [...points], ...data})
  nodes.forEach((n, i) => {
    const el = $('#break' + i)
    el.checked = points.has(n.id)
    el.onchange = () => {
      if (el.checked) points.add(n.id)
      else points.delete(n.id)
      redraw()
    }
  })
  function controls() {
    const active = ['paused', 'running'].includes(session?.state)
    $('#dbgStart').hidden = !!session
    $('#dbgStep').hidden = $('#dbgContinue').hidden = !active
    $('#dbgStop').hidden = !active
    $('#dbgStep').disabled = $('#dbgContinue').disabled = busy || session?.state !== 'paused'
    $('#dbgStart').disabled = $('#dbgStop').disabled = busy
  }
  function render() {
    const s = session,
      info = s.inspection
    $('#debugState').textContent = labels[s.state] + (s.node ? ' · ' + name(s.node) : '')
    nodes.forEach((n, i) => $('#break' + i).parentElement.classList.toggle('selectedTool', n.id === s.node))
    $('#debugInfo').innerHTML = info
      ? info.error
        ? html`<p>${info.error}</p>`
        : html`<p>${t('Variables de entrada')}${info.count > 1 ? ' · ' + t('{n} elementos, vista de los primeros {shown}', {n: info.count, shown: info.vars.length}) : ''}</p>
      <pre>${JSON.stringify(info.count === 1 ? info.vars[0] : info.vars, null, 2)}</pre>`
      : html`${s.error || ''}`
    $('#debugTrace').innerHTML = joinHtml(
      [...(s.trace ?? [])].reverse().map(
        (r, i) => html`<details ${!i ? 'open' : ''}>
      <summary>${name(r.node)} ${r.iteration ? ' · #' + r.iteration : ''} · ${labels[r.status]} ${r.code ?? ''} · ${r.ms} ms</summary>
      <pre>${r.output || t('Sin salida')}</pre></details>`
      )
    )
  }
  async function action(op) {
    if (busy || closed) return
    clearTimeout(timer)
    busy = true
    controls()
    try {
      const next = await call(op, op === 'start' ? {flow, bash: !!$('#debugBash')?.checked} : undefined)
      session = next
      if (closed || !root.isConnected) {
        if (next.id) await call('stop')
        return
      }
      $('.dialogError').hidden = true
      render()
    } catch (e) {
      if (!closed) {
        $('.dialogError').hidden = false
        $('.dialogError').textContent = message(e)
      }
    } finally {
      busy = false
      if (!closed && root.isConnected) {
        controls()
        if (session?.state === 'running' || session?.state === 'paused')
          timer = setTimeout(() => action('status'), session.state === 'running' ? 400 : 45000)
      }
    }
  }
  for (const op of ['Start', 'Step', 'Continue', 'Stop']) $('#dbg' + op).onclick = () => action(op.toLowerCase())
  $('#modal').addEventListener(
    'close',
    () => {
      closed = true
      clearTimeout(timer)
      if (session?.id) call('stop').catch(() => {})
    },
    {once: true}
  )
  controls()
}
