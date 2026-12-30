// Panel de respuesta: estado, tiempos, cuerpo, vista previa, búsqueda, cabeceras y resultados de las pruebas.
import {icon} from './icons.js'
import {html, joinHtml} from './html.js'
import {t} from './i18n.js'
import {eventReader, liveLog} from './live.js'
import {liveList} from './live-view.js'
import {isLive} from './model.js'
import {formatBytes, markMatches} from './response-view.js'
import {socketPanel} from './socket.js'
import {toolRequest} from './tools.js'

const maxMatches = 2000
// Formas de ver cada tipo de respuesta. La primera es la inicial.
const views = {
  json: {Formato: 'JSON', Original: t('Original')},
  html: {Original: 'HTML', Vista: t('Vista previa')},
  events: {Eventos: t('Eventos'), Original: t('Original')},
  image: {Vista: t('Vista previa'), Original: t('Original')},
  pdf: {Vista: t('Vista previa'), Original: t('Original')}
}
const readBase64 = bytes =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(new Blob([bytes]))
  })

export function responsePanel(ctx) {
  const {button, option} = ctx
  const chosen = {} // Última vista elegida para cada tipo de respuesta.
  const previews = new WeakMap()
  const search = {open: false, text: '', index: 0, found: []}
  const sockets = socketPanel(ctx)
  const logs = new WeakMap() // Eventos de una respuesta que no se recibió en vivo.
  let events // Lista de eventos a la vista.
  let refresh
  const kindOf = res => (res.pretty !== undefined ? 'json' : res.kind)
  const modeOf = res => chosen[kindOf(res)] ?? Object.keys(views[kindOf(res)] ?? {Original: ''})[0]
  function codeView(body, json) {
    if (body.length > 250000) return html`<pre>${body}</pre>`
    const token = /"(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|true|false|null/gi
    return joinHtml(
      body.split('\n').map((line, i) => {
        const parts = []
        let p = 0
        if (json)
          for (const m of line.matchAll(token)) {
            const value = m[0]
            const end = m.index + value.length
            const cls =
              value[0] === '"' ? (line[end] === ':' ? 'key' : 'string') : /[a-z]/i.test(value[0]) ? 'bool' : 'number'
            parts.push(line.slice(p, m.index), html`<span class="${cls}">${value}</span>`)
            p = end
          }
        parts.push(line.slice(p))
        return html`<div class="line"><span>${i + 1}</span><code>${parts}</code></div>`
      })
    )
  }

  // Eventos de una respuesta SSE completa, como la de un ejemplo guardado.
  function eventsOf(res) {
    if (res.log) return res.log
    if (!logs.has(res)) {
      const log = liveLog()
      const reader = eventReader()
      const encoder = new TextEncoder()
      for (const event of [...reader.push(res.text), ...reader.end()])
        log.add({kind: 'in', ...event, size: encoder.encode(event.data).length})
      logs.set(res, log)
    }
    return logs.get(res)
  }
  // Mientras llegan eventos cambian el tamaño y, en la vista original, el texto.
  function updateLive() {
    refresh ??= setTimeout(() => {
      refresh = undefined
      paintLive(ctx.active.result)
    }, 100)
  }
  function paintLive(res) {
    if (!res?.live) return
    const size = ctx.$('#response .liveSize')
    if (size) size.textContent = formatBytes(res.size)
    // Un texto muy largo se repinta solo al terminar.
    if (ctx.responseView !== 'Cuerpo' || modeOf(res) !== 'Original' || res.size > 250000) return
    if (ctx.$('#bodyView')) paintText()
    else renderResponse()
  }

  function renderResponse() {
    const filtering = document.activeElement?.closest('.liveTools input')
    paintPanel()
    if (filtering) (events ?? sockets).focusFilter(false)
  }
  function paintPanel() {
    events = undefined
    if (isLive(ctx.active.r)) return sockets.render()
    const {result: res, error, certificate, controller} = ctx.active
    const el = ctx.$('#response')
    const size = formatBytes(res?.size)
    const hops = res?.redirects ?? []
    const examples = ctx.savedItem(ctx.active)?.examples ?? []
    const stats = res
      ? html`<span class="status ${res.status >= 400 ? 'failed' : res.status >= 300 ? 'redirect' : ''}"><span class="dot"></span>${res.status} ${res.reason}</span>
      ${res.example === undefined ? html`<span class="metric">${icon('clock', 15)}${res.ms} ms</span>` : html`<span class="metric">${icon('example', 15)}${t('Ejemplo · {name}', {name: res.example})}</span>`}<span class="metric">${icon('size', 15)}<span class="liveSize">${size}</span></span>${res.live ? html`<span class="status live"><span class="dot"></span>${t('En vivo')}</span>` : ''}
      ${hops.length ? html`<span class="metric">${icon('redo', 15)}${t(hops.length === 1 ? '{n} redirección' : '{n} redirecciones', {n: hops.length})}</span>` : ''}`
      : ''
    const expanded = ctx.$('main').classList.contains('expanded')
    el.innerHTML = html`<div class="responseTitle"><strong>${t('Respuesta')}</strong>${stats}<span class="grow"></span>
      ${examples.length ? html`<button data-act="examples">${t('Ejemplos')}<small>${examples.length}</small></button>` : ''}
      ${res && !res.live && res.example === undefined ? button('saveExample', 'example', t('Guardar como ejemplo')) : ''}
      ${res?.call ? button('mockResponse', 'terminal', t('Crear mock de esta respuesta')) : ''}
      ${!controller && (res ? res.example === undefined : error) ? button('report', 'report', t('Exportar a Markdown para un agente')) : ''}
      ${res ? [button('copy', 'copy', t('Copiar respuesta')), button('download', 'download', t('Descargar respuesta'))] : ''}
      ${button('expand', expanded ? 'shrink' : 'expand', expanded ? t('Restaurar panel') : t('Ampliar respuesta'))}</div>`
    if (!res) {
      el.innerHTML += html`<div class="empty ${error ? 'error' : ''}">${icon(controller ? 'clock' : 'terminal', 30)}
        ${error || (controller ? t('Enviando solicitud…') : ctx.active.omitted ? t('Solicitud omitida por el script previo.') : t('Envía una solicitud para ver la respuesta.'))}
        ${certificate ? html`<div class="errorActions"><button class="outline" data-act="allowCertificate">${t('Permitir este certificado')}</button><button class="outline" data-act="network">${t('Abrir Red')}</button></div>` : ''}</div>`
      return
    }
    const showBody = ctx.responseView === 'Cuerpo'
    const report = ctx.active.report
    const modes = Object.entries(views[kindOf(res)] ?? {})
    const mode = modeOf(res)
    const asEvents = showBody && mode === 'Eventos'
    const asText = showBody && !asEvents && mode !== 'Vista' && res.size > 0
    el.innerHTML += html`<nav class="tabs" id="resultTabs">
      <button class="${showBody ? 'selected' : ''}" data-act="responseTab" data-id="Cuerpo">${t('Cuerpo')}</button>
      <button class="${ctx.responseView === 'Cabeceras' ? 'selected' : ''}" data-act="responseTab" data-id="Cabeceras">${t('Cabeceras')} <small>${res.headers.length}</small></button>
      ${report ? html`<button class="${ctx.responseView === 'Pruebas' ? 'selected' : ''}" data-act="responseTab" data-id="Pruebas">${t('Pruebas')} <small class="${report.some(item => item.ok === false) ? 'danger' : ''}">${report.filter(item => item.ok).length}/${report.filter(item => item.ok !== undefined).length}</small></button>` : ''}
      <span class="grow"></span>${
        showBody
          ? html`<div class="viewTools">${modes.length ? html`<select id="viewMode" aria-label="${t('Formato de respuesta')}">${modes.map(([id, name]) => option(id, name, mode))}</select>` : t('Original')}
      ${asText ? [button('findResponse', 'search', t('Buscar en la respuesta')), button('wrap', 'wrap', t('Ajustar líneas'))] : ''}</div>`
          : ''
      }</nav>
      ${
        asText && search.open
          ? html`<div id="responseSearch" role="search">${icon('search', 15)}<input type="search" aria-label="${t('Buscar en la respuesta')}" placeholder="${t('Buscar en la respuesta')}" spellcheck="false" autocomplete="off" value="${search.text}">
        <span role="status"></span>${button('previousMatch', 'up', t('Anterior'))}${button('nextMatch', 'down', t('Siguiente'))}${button('closeSearch', 'close', t('Cerrar búsqueda'))}</div>`
          : ''
      }
      <div id="result" class="${asEvents ? 'live' : ctx.wrap ? 'wrap' : ''}">${
        showBody && res.undecoded
          ? html`<p class="notice">${t('El servidor indicó {format}, pero el cuerpo no se pudo descomprimir. Se muestra como llegó.', {format: res.undecoded})}</p>`
          : ''
      }${
        showBody
          ? res.size || asEvents
            ? html`<div id="bodyView"></div>`
            : html`<p class="muted">${t('Respuesta sin cuerpo.')}</p>`
          : [
              hops.map(
                hop =>
                  html`<div class="headerPair hop"><strong>${hop.status} · ${hop.method}</strong><span>${hop.url}</span></div>`
              ),
              hops.length
                ? html`<div class="headerPair hop"><strong>${t('Respuesta final')}</strong><span>${res.url}</span></div>`
                : '',
              res.encoding
                ? html`<div class="headerPair hop"><strong>${t('Descomprimido')}</strong><span>${t('{wire} con {format}, {size} al abrirlo', {wire: formatBytes(res.wireSize), format: res.encoding, size})}</span></div>`
                : '',
              res.headers.map(([k, v]) => html`<div class="headerPair"><strong>${k}</strong><span>${v}</span></div>`)
            ]
      }</div>`
    if (ctx.$('#viewMode'))
      ctx.$('#viewMode').onchange = e => {
        chosen[kindOf(res)] = e.target.value
        renderResponse()
        ctx.$('#viewMode').focus()
      }
    if (asEvents)
      events = liveList(ctx.$('#bodyView'), eventsOf(res), {
        copy: ctx.copy,
        empty: () => (res.live ? t('Esperando eventos…') : t('La respuesta no trae eventos.')),
        unit: n => t(n === 1 ? '{n} evento' : '{n} eventos', {n})
      })
    else if (asText) {
      paintText()
      searchBox()
    } else if (showBody && res.size) paintPreview(res)
    if (report && ctx.responseView === 'Pruebas')
      ctx.$('#result').innerHTML =
        joinHtml(
          report.map(
            item =>
              html`<div class="report"><strong class="${item.ok ? 'GET' : item.ok === false ? 'danger' : ''}">${item.ok ? t('✓ Pasó') : item.ok === false ? t('✕ Falló') : item.skipped ? t('Omitida') : t('Consola')}</strong><span>${item.name}${item.error ? html` · ${item.error}` : ''}</span></div>`
          )
        ) || html`<p>${t('Sin pruebas ni mensajes.')}</p>`
  }

  function paintText() {
    const res = ctx.active.result
    const pretty = modeOf(res) === 'Formato'
    ctx.$('#bodyView').innerHTML = codeView(pretty ? res.pretty : res.text, pretty)
    search.found = search.open && search.text ? markMatches(ctx.$('#bodyView'), search.text, maxMatches) : []
    showMatch()
  }
  function showMatch(move = 0) {
    const {found} = search
    const count = ctx.$('#responseSearch [role=status]')
    for (const mark of found[search.index] ?? []) mark.classList.remove('current')
    search.index = found.length ? (search.index + move + found.length) % found.length : 0
    for (const mark of found[search.index] ?? []) mark.classList.add('current')
    if (found.length) found[search.index][0].scrollIntoView({block: 'center', inline: 'nearest'})
    if (count)
      count.textContent = !search.text
        ? ''
        : found.length
          ? t('{n} de {total}', {
              n: search.index + 1,
              total: found.length === maxMatches ? maxMatches + '+' : found.length
            })
          : t('Sin resultados')
  }
  function searchBox() {
    const input = ctx.$('#responseSearch input')
    if (!input) return
    let timer
    input.oninput = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (!input.isConnected) return
        search.text = input.value
        search.index = 0
        paintText()
      }, 120)
    }
    input.onkeydown = e => {
      if (e.key === 'Enter') {
        e.preventDefault()
        showMatch(e.shiftKey ? -1 : 1)
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        closeSearch()
      }
    }
  }
  // Devuelve false si no hay un cuerpo de texto a la vista.
  function openSearch() {
    if (isLive(ctx.active.r)) return sockets.focusFilter()
    if (events) {
      events.focusFilter()
      return true
    }
    if (!ctx.$('#response [data-act=findResponse]')) return false
    search.open = true
    renderResponse()
    ctx.$('#responseSearch input').select()
    return true
  }
  function closeSearch() {
    search.open = false
    renderResponse()
    ctx.$('#response [data-act=findResponse]')?.focus()
  }

  async function paintPreview(res, external = previews.get(res)?.external ?? false) {
    const box = ctx.$('#bodyView')
    const {kind} = res
    const fail = message => {
      box.innerHTML = html`<div class="empty">${icon('example', 30)}<p>${message}</p>
        <button class="outline" data-act="download">${t('Descargar respuesta')}</button></div>`
    }
    box.className = 'preview ' + kind
    if (kind === 'pdf' && ctx.embedded) return fail(t('VS Code no muestra PDF. Descárgalo para abrirlo.'))
    try {
      let saved = previews.get(res)
      if (saved?.external !== external) {
        const type = res.headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? ''
        const data = await readBase64(res.bytes)
        const {path} = await toolRequest('preview', {type, url: res.url, external, data})
        previews.set(res, (saved = {path, external}))
      }
      if (!box.isConnected) return
      if (kind === 'image') {
        box.innerHTML = html`<figure><img src="${saved.path}" alt="${t('Imagen de la respuesta')}"><figcaption></figcaption></figure>`
        const image = box.querySelector('img')
        image.onload = () => {
          // Un SVG sin tamaño propio informa 0.
          if (image.naturalWidth)
            box.querySelector('figcaption').textContent = image.naturalWidth + ' × ' + image.naturalHeight + ' px'
        }
        image.onerror = () => fail(t('No se pudo mostrar esta imagen.'))
        return
      }
      const notice = external
        ? t('Vista sin scripts, con imágenes y estilos de internet.')
        : t('Vista sin scripts ni contenido de internet.')
      box.innerHTML = html`${kind === 'html' ? html`<p class="notice">${notice} ${external ? '' : html`<button type="button">${t('Cargar imágenes y estilos externos')}</button>`}</p>` : ''}
        <iframe src="${saved.path}" title="${t('Vista previa')}" ${kind === 'html' ? html`sandbox` : ''} referrerpolicy="no-referrer"></iframe>`
      const load = box.querySelector('.notice button')
      if (load) load.onclick = () => paintPreview(res, true)
    } catch (e) {
      if (box.isConnected) fail(e.message)
    }
  }

  return {renderResponse, updateLive, openSearch, closeSearch, showMatch}
}
