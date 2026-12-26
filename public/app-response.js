// Panel de respuesta: estado, tiempos, cuerpo, cabeceras y resultados de las pruebas.
import {icon} from './icons.js'
import {html, joinHtml} from './html.js'
import {t} from './i18n.js'

export function responsePanel(ctx) {
  const {button, option} = ctx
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

  function renderResponse() {
    const {result: res, error, certificate, controller} = ctx.active
    const el = ctx.$('#response')
    const bytes = n => (n >= 1024 ? (n / 1024).toFixed(2) + ' KB' : n + ' B')
    const size = bytes(res?.size)
    const hops = res?.redirects ?? []
    const examples = ctx.savedItem(ctx.active)?.examples ?? []
    const stats = res
      ? html`<span class="status ${res.status >= 400 ? 'failed' : res.status >= 300 ? 'redirect' : ''}"><span class="dot"></span>${res.status} ${res.reason}</span>
      ${res.example === undefined ? html`<span class="metric">${icon('clock', 15)}${res.ms} ms</span>` : html`<span class="metric">${icon('example', 15)}${t('Ejemplo · {name}', {name: res.example})}</span>`}<span class="metric">${icon('size', 15)}${size}</span>
      ${hops.length ? html`<span class="metric">${icon('redo', 15)}${t(hops.length === 1 ? '{n} redirección' : '{n} redirecciones', {n: hops.length})}</span>` : ''}`
      : ''
    const expanded = ctx.$('main').classList.contains('expanded')
    el.innerHTML = html`<div class="responseTitle"><strong>${t('Respuesta')}</strong>${stats}<span class="grow"></span>
      ${examples.length ? html`<button data-act="examples">${t('Ejemplos')}<small>${examples.length}</small></button>` : ''}
      ${res && res.example === undefined ? button('saveExample', 'example', t('Guardar como ejemplo')) : ''}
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
    const pretty = ctx.responseMode === 'Formato' && res.pretty !== undefined
    el.innerHTML += html`<nav class="tabs" id="resultTabs">
      <button class="${showBody ? 'selected' : ''}" data-act="responseTab" data-id="Cuerpo">${t('Cuerpo')}</button>
      <button class="${ctx.responseView === 'Cabeceras' ? 'selected' : ''}" data-act="responseTab" data-id="Cabeceras">${t('Cabeceras')} <small>${res.headers.length}</small></button>
      ${report ? html`<button class="${ctx.responseView === 'Pruebas' ? 'selected' : ''}" data-act="responseTab" data-id="Pruebas">${t('Pruebas')} <small class="${report.some(item => item.ok === false) ? 'danger' : ''}">${report.filter(item => item.ok).length}/${report.filter(item => item.ok !== undefined).length}</small></button>` : ''}
      <span class="grow"></span>${
        showBody
          ? html`<div class="viewTools">${res.pretty !== undefined ? html`<select id="viewMode" aria-label="${t('Formato de respuesta')}">${option('Formato', 'JSON', ctx.responseMode)}${option('Original', t('Original'), ctx.responseMode)}</select>` : t('Original')}
      ${button('wrap', 'wrap', t('Ajustar líneas'))}</div>`
          : ''
      }</nav>
      <div id="result" class="${ctx.wrap ? 'wrap' : ''}">${
        showBody && res.undecoded
          ? html`<p class="notice">${t('El servidor indicó {format}, pero el cuerpo no se pudo descomprimir. Se muestra como llegó.', {format: res.undecoded})}</p>`
          : ''
      }${
        showBody
          ? res.size
            ? codeView(pretty ? res.pretty : res.text, pretty)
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
                ? html`<div class="headerPair hop"><strong>${t('Descomprimido')}</strong><span>${t('{wire} con {format}, {size} al abrirlo', {wire: bytes(res.wireSize), format: res.encoding, size})}</span></div>`
                : '',
              res.headers.map(([k, v]) => html`<div class="headerPair"><strong>${k}</strong><span>${v}</span></div>`)
            ]
      }</div>`
    if (ctx.$('#viewMode'))
      ctx.$('#viewMode').onchange = e => {
        ctx.responseMode = e.target.value
        renderResponse()
      }
    if (report && ctx.responseView === 'Pruebas')
      ctx.$('#result').innerHTML =
        joinHtml(
          report.map(
            item =>
              html`<div class="report"><strong class="${item.ok ? 'GET' : item.ok === false ? 'danger' : ''}">${item.ok ? t('✓ Pasó') : item.ok === false ? t('✕ Falló') : item.skipped ? t('Omitida') : t('Consola')}</strong><span>${item.name}${item.error ? html` · ${item.error}` : ''}</span></div>`
          )
        ) || html`<p>${t('Sin pruebas ni mensajes.')}</p>`
  }

  return {renderResponse}
}
