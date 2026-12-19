// Panel de respuesta: estado, tiempos, cuerpo, cabeceras y resultados de las pruebas.
import {icon} from './icons.js'

export function responsePanel(ctx) {
  const {button, esc, option} = ctx
  function codeView(body, json) {
    if (body.length > 250000) return `<pre>${esc(body)}</pre>`
    const token = /"(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|true|false|null/gi
    return body
      .split('\n')
      .map((line, i) => {
        let html = '',
          p = 0
        if (json)
          for (const m of line.matchAll(token)) {
            const value = m[0]
            const end = m.index + value.length
            const cls =
              value[0] === '"' ? (line[end] === ':' ? 'key' : 'string') : /[a-z]/i.test(value[0]) ? 'bool' : 'number'
            html += esc(line.slice(p, m.index)) + `<span class="${cls}">${esc(value)}</span>`
            p = end
          }
        return `<div class="line"><span>${i + 1}</span><code>${html + esc(line.slice(p))}</code></div>`
      })
      .join('')
  }

  function renderResponse() {
    const {result: res, error, controller} = ctx.active
    const el = ctx.$('#response')
    const size = res?.size >= 1024 ? (res.size / 1024).toFixed(2) + ' KB' : res?.size + ' B'
    const stats = res
      ? `<span class="status ${res.status >= 400 ? 'failed' : res.status >= 300 ? 'redirect' : ''}"><span class="dot"></span>${res.status} ${esc(res.reason)}</span>
      <span class="metric">${icon('clock', 15)}${res.ms} ms</span><span class="metric">${icon('size', 15)}${size}</span>`
      : ''
    const expanded = ctx.$('main').classList.contains('expanded')
    el.innerHTML = `<div class="responseTitle"><strong>Respuesta</strong>${stats}<span class="grow"></span>
      ${res ? button('copy', 'copy', 'Copiar respuesta') + button('download', 'download', 'Descargar respuesta') : ''}
      ${button('expand', expanded ? 'shrink' : 'expand', expanded ? 'Restaurar panel' : 'Ampliar respuesta')}</div>`
    if (!res) {
      el.innerHTML += `<div class="empty ${error ? 'error' : ''}">${icon(controller ? 'clock' : 'terminal', 30)}
        ${esc(error || (controller ? 'Enviando solicitud…' : ctx.active.omitted ? 'Solicitud omitida por el script previo.' : 'Envía una solicitud para ver la respuesta.'))}</div>`
      return
    }
    const showBody = ctx.responseView === 'Cuerpo'
    const report = ctx.active.report
    const pretty = ctx.responseMode === 'Formato' && res.pretty !== undefined
    el.innerHTML += `<nav class="tabs" id="resultTabs">
      <button class="${showBody ? 'selected' : ''}" data-act="responseTab" data-id="Cuerpo">Cuerpo</button>
      <button class="${ctx.responseView === 'Cabeceras' ? 'selected' : ''}" data-act="responseTab" data-id="Cabeceras">Cabeceras <small>${res.headers.length}</small></button>
      ${report ? `<button class="${ctx.responseView === 'Pruebas' ? 'selected' : ''}" data-act="responseTab" data-id="Pruebas">Pruebas <small class="${report.some(t => t.ok === false) ? 'danger' : ''}">${report.filter(t => t.ok).length}/${report.filter(t => t.ok !== undefined).length}</small></button>` : ''}
      <span class="grow"></span>${
        showBody
          ? `<div class="viewTools">${res.pretty !== undefined ? `<select id="viewMode" aria-label="Formato de respuesta">${option('Formato', 'JSON', ctx.responseMode)}${option('Original', 'Original', ctx.responseMode)}</select>` : 'Original'}
      ${button('wrap', 'wrap', 'Ajustar líneas')}</div>`
          : ''
      }</nav>
      <div id="result" class="${ctx.wrap ? 'wrap' : ''}">${
        showBody
          ? res.size
            ? codeView(pretty ? res.pretty : res.text, pretty)
            : '<p class="muted">Respuesta sin cuerpo.</p>'
          : res.headers
              .map(([k, v]) => `<div class="headerPair"><strong>${esc(k)}</strong><span>${esc(v)}</span></div>`)
              .join('')
      }</div>`
    if (ctx.$('#viewMode'))
      ctx.$('#viewMode').onchange = e => {
        ctx.responseMode = e.target.value
        renderResponse()
      }
    if (report && ctx.responseView === 'Pruebas')
      ctx.$('#result').innerHTML =
        report
          .map(
            t =>
              `<div class="report"><strong class="${t.ok ? 'GET' : t.ok === false ? 'danger' : ''}">${t.ok ? '✓ Pasó' : t.ok === false ? '✕ Falló' : t.skipped ? 'Omitida' : 'Consola'}</strong><span>${esc(t.name)}${t.error ? ' · ' + esc(t.error) : ''}</span></div>`
          )
          .join('') || '<p>Sin pruebas ni mensajes.</p>'
  }

  return {renderResponse}
}
