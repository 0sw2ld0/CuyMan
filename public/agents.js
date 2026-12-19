import {toolRequest} from './tools.js'
import {contextGraph, impact, shape, fieldName} from './context.js'
import {sourceFile, discover, generateCollection} from './discovery.js'
import {methods} from './model.js'
import {html, joinHtml} from './html.js'
import {language, t} from './i18n.js'

const button = (id, text, cls = 'outline') => html`<button type="button" id="${id}" class="${cls}">${text}</button>`
const api = cmd => toolRequest('agents', cmd)
const labels = {
  map: t('Mapa'),
  impact: t('Impacto'),
  code: t('Desde código'),
  skills: 'Skills',
  policy: t('Permisos MCP')
}
const baselines = new Map()

export function agentsDialog({db, dialog, esc, notify, flows, active, accept}) {
  dialog(
    t('Agentes y servicios'),
    html`<section id="agentHub" class="toolStack wideTool">
    <nav class="agentNav">${joinHtml(Object.entries(labels).map(([id, label]) => button('ag-' + id, label, '')))}</nav>
    <div id="agPage" class="toolStack"></div></section>`
  )
  const hub = document.querySelector('#agentHub')
  const $ = s => hub.querySelector(s)
  let selected,
    graph,
    index,
    flowList,
    baselineKey,
    view,
    revision = 0
  const saved = new Map()
  const handler = fn => async e => {
    try {
      document.querySelector('.dialogError').hidden = true
      await fn(e)
    } catch (error) {
      if (hub.isConnected) notify(error.message)
    }
  }
  const bind = (id, fn) => ($('#' + id).onclick = handler(fn))
  const option = (value, label) => html`<option value="${value}">${label}</option>`
  const name = id => {
    const n = index.get(id)
    return [n.group, n.kind, n.label].filter(Boolean).join(' · ')
  }
  const hint = html`<p>${t('El mapa usa las colecciones y los flujos locales, incluidos los borradores del canvas. Las coincidencias por nombre de variable o ruta pueden ser aproximadas.')}</p>`

  async function show(page) {
    const turn = ++revision
    view = page
    for (const key in labels) $('#ag-' + key).classList.toggle('chosen', key === page)
    const body = $('#agPage')
    body.innerHTML = html`<p>${t('Cargando…')}</p>`
    if (page === 'code') return source(body)
    if (page === 'skills') return install(body)
    if (page === 'policy') {
      const data = await api({action: 'status'})
      if (turn === revision) permissions(body, data)
      return
    }
    if (!graph) {
      flowList = await flows.catalog()
      if (turn !== revision) return
      graph = contextGraph(db.collections, flowList)
      index = new Map(graph.nodes.map(n => [n.id, n]))
      db.collections.forEach((c, i) =>
        c.items.forEach((r, j) => {
          const key = 'c' + i + '.' + j
          saved.set(key, r.id)
          if (r.id === active.r.id) selected = key
        })
      )
      flowList.forEach((f, i) => f.nodes.forEach((n, j) => saved.set('f' + i + '.' + j, f.id + '/' + n.id)))
    }
    const choices = graph.nodes.filter(n => page === 'map' || methods.includes(n.kind))
    if (!choices.length) {
      body.innerHTML = html`<p>${t('Agrega una solicitud HTTP o genera una colección desde código.')}</p>`
      return
    }
    if (!choices.some(n => n.id === selected)) selected = choices[0].id
    body.innerHTML = html`<div class="toolLine"><label>${t('Buscar')}<input id="agFind" type="search" placeholder="${t('Servicio o variable')}"></label>
      <label class="agSelect">${page === 'map' ? t('Explorar relaciones') : t('Respuesta de')}<select id="agPick"></select></label></div>
      <div id="agDetail" class="toolStack"></div>${hint}`
    const pick = $('#agPick')
    function render() {
      const detail = $('#agDetail')
      selected = pick.value
      if (!selected) {
        detail.innerHTML = html`<p>${t('Sin coincidencias.')}</p>`
        return
      }
      if (page === 'map') map(detail)
      else compare(detail)
    }
    function filter() {
      const search = $('#agFind').value.toLowerCase()
      const items = choices.filter(n => name(n.id).toLowerCase().includes(search))
      pick.innerHTML = joinHtml(items.map(n => option(n.id, name(n.id))))
      if (items.some(n => n.id === selected)) pick.value = selected
      render()
    }
    pick.onchange = render
    $('#agFind').oninput = filter
    filter()
  }
  function map(body) {
    const node = index.get(selected)
    const card = (
      id,
      text
    ) => html`<button type="button" data-peer="${id}"><b>${index.get(id).kind} · ${index.get(id).label}</b>
      <span>${text}</span></button>`
    const branch = (side, title) => {
      const links = graph.edges.filter(e => e[side] === selected)
      return html`<div class="agBranch"><strong>${title} · ${links.length}</strong>${
        joinHtml(
          links.map(e => card(side === 'to' ? e.from : e.to, e.label + (e.path ? ' · ' + fieldName(e.path) : '')))
        ) || html`<p>${t('Sin relaciones')}</p>`
      }</div>`
    }
    body.innerHTML = html`<div class="agGraph">${branch('to', t('Entradas'))}
      <div class="agFocus"><b>${node.kind}</b><strong>${node.label}</strong>${node.group}
      ${methods.includes(node.kind) ? button('agAnalyze', t('Ver impacto'), 'primary') : ''}</div>
      ${branch('from', t('Salidas'))}</div>
      <p>${t('{nodes} nodos · {edges} relaciones. Selecciona una tarjeta para explorar sus conexiones.', {nodes: graph.nodes.length, edges: graph.edges.length})}</p>`
    for (const b of body.querySelectorAll('[data-peer]'))
      b.onclick = handler(() => {
        selected = b.dataset.peer
        return show('map')
      })
    if ($('#agAnalyze')) bind('agAnalyze', () => show('impact'))
  }
  function compare(body) {
    baselineKey = saved.get(selected)
    const baseline = baselines.get(baselineKey)
    const available = active.r.id === baselineKey && active.result?.json
    body.innerHTML = html`<p>${t('Compara dos respuestas de ejemplo. Se detectan campos ausentes y cambios de tipo. Las listas se analizan en conjunto.')}</p>
      <div class="agPair"><label>${t('JSON anterior')}<textarea id="agBefore" spellcheck="false" placeholder='{"usuario":{"id":1}}'></textarea></label>
      <label>${t('JSON nuevo')}<textarea id="agAfter" spellcheck="false" placeholder='{"usuario":{"id":"1"}}'></textarea></label></div>
      <div class="toolLine">${button('agRemember', t('Guardar estructura'))}${baseline ? button('agForget', t('Olvidar estructura')) : ''}
      <span class="grow"></span>${button('agDiff', t('Analizar impacto'), 'primary')}</div>
      <p>${baseline ? t('Se usará la estructura guardada si dejas vacío el primer campo.') : t('Puedes guardar la estructura anterior durante esta sesión. Solo se conservan rutas y tipos.')}</p>
      <div id="agReport" aria-live="polite"></div>`
    if (available) $(baseline ? '#agAfter' : '#agBefore').value = active.result.text
    function read(id) {
      const raw = $(id).value
      if (raw.length > 1000000) throw Error(t('Usa una muestra de hasta 1 MB.'))
      let data
      try {
        data = JSON.parse(raw)
      } catch {
        throw Error(id === '#agBefore' ? t('Revisa el JSON anterior.') : t('Revisa el JSON nuevo.'))
      }
      return shape(data)
    }
    bind('agRemember', () => {
      baselines.set(baselineKey, read('#agBefore'))
      const next = $('#agAfter').value
      compare(body)
      if (next) $('#agAfter').value = next
    })
    if (baseline)
      bind('agForget', () => {
        baselines.delete(baselineKey)
        compare(body)
      })
    bind('agDiff', () => {
      const old = baseline && !$('#agBefore').value.trim() ? baseline : read('#agBefore')
      const {changes, direct, indirect} = impact(graph, selected, old, read('#agAfter'))
      const section = (title, items) =>
        html`<strong>${title} · ${items.length}</strong>${items
          .slice(0, 100)
          .map(s => html`<p>${s}</p>`)}${items.length > 100 ? html`<p>${t('Se muestran los primeros 100.')}</p>` : ''}`
      $('#agReport').innerHTML = html`${section(
        t('Cambios'),
        changes.map(
          c => fieldName(c.path) + ' · ' + c.previous.join('/') + ' → ' + (c.current.join('/') || t('ausente'))
        )
      )}${section(
        t('Revisar directamente'),
        direct.map(e => name(e.to) + ' · ' + e.label + (e.path ? ' · ' + fieldName(e.path) : ''))
      )}${section(t('Posible efecto indirecto'), indirect.map(name))}<p>${t('Las lecturas dinámicas en scripts pueden quedar fuera del análisis.')}</p>`
    })
  }
  function source(body) {
    body.innerHTML = html`<p>${t('Selecciona controladores de Spring Boot, NestJS, Express o FastAPI. El código se analiza en tu equipo sin ejecutarlo.')}</p>
      <div class="toolLine">${button('agChoose', t('Elegir carpeta'))}${button('agFiles', t('Elegir archivos'))}
      <input type="file" id="agFolder" hidden multiple webkitdirectory>
      <input type="file" id="agFile" hidden multiple accept=".java,.kt,.ts,.js,.py,.tsx,.jsx,.mjs,.cjs"></div>
      <div class="toolLine"><label>${t('Colección')}<input id="agName" value="${t('Servicios detectados')}"></label>
      <label>${t('URL base')}<input id="agBase" value="http://127.0.0.1:8080"></label></div>
      <div id="agPreview" class="toolStack"><p>${t('También puedes usar la terminal.')}</p><pre>cuyman discover ./src --base-url http://127.0.0.1:8080</pre></div>`
    bind('agChoose', () => $('#agFolder').click())
    bind('agFiles', () => $('#agFile').click())
    $('#agFolder').onchange = $('#agFile').onchange = handler(async e => {
      const preview = $('#agPreview')
      preview.textContent = t('Leyendo rutas…')
      const files = Array.from(e.target.files, f => ({name: f.webkitRelativePath || f.name, file: f})).filter(f =>
        sourceFile(f.name)
      )
      e.target.value = ''
      if (
        files.length > 1000 ||
        files.some(f => f.file.size > 512000) ||
        files.reduce((s, f) => s + f.file.size, 0) > 1e7
      ) {
        preview.textContent = t('Selecciona hasta 1000 archivos, 512 KB por archivo y 10 MB en total.')
        return
      }
      const {routes, warnings} = discover(
        await Promise.all(files.map(async f => ({name: f.name, text: await f.file.text()})))
      )
      if (!preview.isConnected) return
      preview.innerHTML = html`<div class="toolLine"><strong>${t('{n} rutas', {n: routes.length})}</strong>${button('agAll', t('Seleccionar o quitar todas'))}</div>
        <div class="specList">${routes.map(
          (r, i) => html`<label class="toolCheck"><input type="checkbox" checked value="${i}">
        <b>${r.method}</b> ${r.path} <small>${r.source}</small></label>`
        )}</div>
        <p>${t('Revisa prefijos, cuerpos y valores de ejemplo antes de enviar.')} ${warnings.slice(0, 8).join(' · ')}</p>
        <div class="toolEnd">${button('agCreate', t('Crear colección'), 'primary')}</div>`
      bind('agAll', () => {
        const all = Array.from(preview.querySelectorAll('input'))
        const value = all.some(b => !b.checked)
        for (const b of all) b.checked = value
      })
      bind('agCreate', () => {
        const selected = Array.from(preview.querySelectorAll('input:checked'), b => routes[b.value])
        accept(generateCollection(selected, $('#agBase').value, $('#agName').value.trim() || t('Servicios detectados')))
      })
    })
  }
  function install(body) {
    body.innerHTML = html`<p>${t('Instala tres instrucciones reutilizables para tu agente. Los archivos personalizados se conservan.')}</p>
      <div class="agSkills"><div><b>cuyman-discover</b><p>${t('Detectar endpoints y crear colecciones desde código local con la CLI.')}</p></div>
      <div><b>cuyman-impact</b><p>${t('Consultar dependencias y evaluar cambios de respuesta por MCP.')}</p></div>
      <div><b>cuyman-verify</b><p>${t('Verificar solicitudes y flujos con los permisos del servidor MCP.')}</p></div></div>
      <div class="toolLine"><label>${t('Destino')}<select id="agClient">
        <option value="codex">Codex · ~/.codex/skills</option><option value="claude">Claude Code · ~/.claude/skills</option>
        <option value="agents">${t('Otros compatibles')} · ~/.agents/skills</option></select></label>
        ${button('agInstall', t('Instalar las tres'), 'primary')}</div>
      <p id="agInstalled" aria-live="polite">${t('Solo se escriben archivos SKILL.md. Configura la CLI o MCP por separado.')}</p>`
    bind('agInstall', async () => {
      const output = $('#agInstalled')
      const {installed, unchanged, conflicts} = await api({action: 'install', client: $('#agClient').value})
      output.textContent =
        t('{installed} instaladas · {unchanged} ya disponibles.', {
          installed: installed.length,
          unchanged: unchanged.length
        }) +
        ' ' +
        (conflicts.length
          ? t('Se conservaron archivos distintos en {files}.', {files: conflicts.join(', ')}) + ' '
          : '') +
        t('Abre una sesión nueva de tu agente.')
    })
  }
  function permissions(body, {enabled, rules, audit}) {
    const time = ms => new Date(ms).toLocaleString(language() === 'en' ? 'en-US' : 'es-PE')
    const actions = {
      grant: t('Permiso creado'),
      revoke: t('Revocado'),
      lock: t('Bloqueo total'),
      allowed: t('Autorizada'),
      denied: t('Denegada'),
      response: t('Respuesta'),
      failed: t('Fallo'),
      'blocked-code': t('Código bloqueado')
    }
    body.innerHTML = html`<div class="toolLine"><strong>${enabled ? t('Protección activa') : t('Sin política local')} · ${t('{n} permisos vigentes', {n: rules.length})}</strong>
      ${button('agReload', t('Actualizar'))}${button('agLock', t('Bloquear todo'), 'outline danger')}</div>
      <p>${t('Al conceder el primer permiso o bloquear todo, los servidores MCP de CuyMan 0.24 de este usuario deniegan por defecto los envíos y bloquean scripts y Bash. La app, el cron y la CLI directa quedan fuera de esta política.')}</p>
      <div class="toolLine"><label>${t('Agente')}<input id="agActor" value="default"></label>
      <label>${t('Entorno MCP · archivo opcional')}<input id="agEnv" placeholder="Local.postman_environment.json"></label>
      <label>${t('Duración en minutos')}<input type="number" min="1" max="1440" id="agMinutes" value="30"></label></div>
      <div class="toolLine"><label>${t('Método')}<select id="agMethod">${joinHtml(methods.map(m => option(m, m)))}</select></label>
      <label class="agSelect">${t('URL exacta sin parámetros')}<input id="agUrl" placeholder="${t('https://api.ejemplo.com/usuarios')}"></label></div>
      <div class="toolLine"><label>${t('Alias Bearer opcional')}<input id="agToken" placeholder="${t('LECTURA')}"></label>
      ${button('agGrant', enabled ? t('Conceder permiso') : t('Activar y conceder'), 'primary')}</div>
      <details><summary>${t('Cómo identificar al agente y proteger el token')}</summary>
      <pre>cuyman mcp --agent default --require-policy</pre>
      <p>${t('Reinicia los servidores anteriores con la nueva versión. El nombre se fija al arrancar el servidor. Usa un proceso por agente. El entorno vacío solo admite llamadas sin archivo de entorno. Se permite HTTPS o HTTP local. Solo se admiten Accept, Accept-Language y Content-Type.')}</p>
      <p>${t('Para el alias LECTURA, configura CUYMAN_AGENT_TOKEN_LECTURA en el entorno privado del servidor MCP. Nunca pegues el token aquí. Con alias se ocultan la respuesta y sus cabeceras, conservando estado y tiempos.')}</p></details>
      <div class="specList">${rules.map(
        r => html`<div class="toolLine"><strong>${r.method + ' ' + r.url}
      <small>${[r.agent, r.environment || t('Sin entorno'), r.token ? 'Bearer · ' + r.token : '', time(r.expires), r.id.slice(0, 8)].filter(Boolean).join(' · ')}</small></strong>
      <button type="button" class="outline" data-revoke="${r.id}">${t('Revocar')}</button></div>`
      )}</div>
      <details><summary>${t('Auditoría local · últimos {n} eventos', {n: audit.length})}</summary><div class="specList">${audit.map(a => html`<div>${[actions[a.action], a.agent, a.tool, a.method, a.origin, a.status, a.ms ? a.ms + ' ms' : '', a.id?.slice(0, 8)].filter(Boolean).join(' · ')}<small>${time(a.at)}</small></div>`)}</div></details>`
    const change = async cmd => {
      await api(cmd)
      if (view === 'policy' && hub.isConnected) await show('policy')
    }
    bind('agGrant', () =>
      change({
        action: 'grant',
        agent: $('#agActor').value.trim(),
        method: $('#agMethod').value,
        url: $('#agUrl').value.trim(),
        environment: $('#agEnv').value.trim(),
        minutes: $('#agMinutes').valueAsNumber,
        token: $('#agToken').value.trim()
      })
    )
    bind('agLock', () => {
      const b = $('#agLock')
      b.textContent = t('Confirmar bloqueo y revocar permisos')
      b.onclick = handler(() => change({action: 'lock'}))
    })
    bind('agReload', () => show('policy'))
    for (const b of body.querySelectorAll('[data-revoke]'))
      b.onclick = handler(() => change({action: 'revoke', id: b.dataset.revoke}))
  }
  for (const key in labels) bind('ag-' + key, () => show(key))
  handler(() => show('map'))()
}
