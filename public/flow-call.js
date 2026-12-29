// Una llamada del historial con el aspecto de una solicitud normal, y el informe del doctor.
import {icon} from './icons.js'
import {html} from './html.js'
import {formatBytes} from './response-view.js'
import {t} from './i18n.js'

// El JSON completo sigue en la descarga; mostrar más texto del que se puede leer solo haría lento el diálogo.
const bodyLimit = 100_000
const note = text => html`<p class="muted">${text}</p>`
function bodyBlock(value, empty = t('Sin contenido.')) {
  if (value === undefined || value === '') return note(empty)
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  return html`<pre class="wfPreview wfBody" tabindex="0">${text.slice(0, bodyLimit)}</pre>
    ${text.length > bodyLimit ? note(t('Se muestra el principio. Descarga el JSON para ver el resto.')) : ''}`
}
const table = rows =>
  rows.length
    ? html`<div class="wfDetails wfTable">${rows.map(([k, v]) => html`<span>${k}</span><b>${v}</b>`)}</div>`
    : note(t('Sin contenido.'))
function query(url) {
  try {
    return [...new URL(url).searchParams]
  } catch {
    return []
  }
}

function section(title, tabs) {
  return html`<section class="wfExchange"><h3>${title}</h3>
    <div class="tabs" role="tablist">${tabs.map(({name, count}, i) => html`<button type="button" role="tab" aria-selected="${i === 0}" class="${i ? '' : 'selected'}" data-tab="${i}">${name}${count ? html` <small>${count}</small>` : ''}</button>`)}</div>
    ${tabs.map(({view}, i) => html`<div role="tabpanel" data-panel="${i}" ${i ? 'hidden' : ''}>${view}</div>`)}</section>`
}

export function callView(event, details, node) {
  if (!details) return note(t('El detalle de este paso ya no está guardado.'))
  const {request, response, tests = [], logs = [], error} = details
  const unsaved =
    details.recordBody === false
      ? t('Este paso no guarda cuerpos. Activa «Guardar cuerpos en el historial» en su panel.')
      : undefined
  if (details.command != null)
    return html`<section class="wfExchange"><h3>${t('Comando')}</h3>${bodyBlock(details.command)}</section>
      ${section(t('Salida'), [
        {name: t('Salida'), view: bodyBlock(details.stdout, unsaved)},
        {name: t('Errores'), view: bodyBlock(details.stderr, unsaved)}
      ])}`
  if (!request && !response && !node?.request)
    return html`<section class="wfExchange"><h3>${t('Salida')}</h3>${bodyBlock(details.output || error || details.reason, unsaved)}</section>`

  const {method, url} = request ?? node
  const headers = Object.entries(request?.headers ?? {})
  const params = query(url)
  const ran = tests.filter(row => row.ok !== undefined)
  const status = Number(response?.status)
  return html`<div class="wfCall"><span class="verb ${method}">${method}</span><code>${url}</code></div>
    <p class="wfCallState">${status ? html`<strong class="${status < 400 ? 'success' : 'error'}">${status} ${response.reason ?? ''}</strong>` : html`<strong class="error">${request ? t('Sin respuesta') : t('No se llegó a enviar')}</strong>`}
      ${event.ms != null ? html`<span>${event.ms} ms</span>` : ''}${response?.bytes != null ? html`<span>${formatBytes(response.bytes)}</span>` : ''}</p>
    ${section(t('Respuesta'), [
      {name: t('Cuerpo'), view: bodyBlock(response?.body ?? (response?.status ? undefined : error), unsaved)},
      {name: t('Cabeceras'), count: response?.headers?.length, view: table(response?.headers ?? [])},
      {
        name: t('Pruebas'),
        count: ran.length ? ran.filter(row => row.ok).length + '/' + ran.length : '',
        view: tests.length
          ? html`${tests.map(row => html`<div class="report"><strong class="${row.ok ? 'success' : row.ok === false ? 'error' : ''}">${row.ok ? t('✓ Pasó') : row.ok === false ? t('✕ Falló') : t('Omitida')}</strong><span>${row.name}${row.error ? html` · ${row.error}` : ''}</span></div>`)}`
          : note(t('Sin contenido.'))
      },
      {
        name: t('Consola'),
        count: logs.length,
        view: bodyBlock(logs.map(line => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n'))
      }
    ])}
    ${
      request
        ? section(t('Solicitud'), [
            {name: t('Cuerpo'), view: bodyBlock(request.body, unsaved)},
            {name: t('Parámetros'), count: params.length, view: table(params)},
            {name: t('Cabeceras'), count: headers.length, view: table(headers)}
          ])
        : ''
    }`
}

// Cada bloque de pestañas cambia por separado, también en los pasos desplegados de una ejecución.
export function bindCall(root) {
  root.addEventListener('click', e => {
    const tab = e.target.closest('.wfExchange [data-tab]')
    if (!tab) return
    const box = tab.closest('.wfExchange')
    for (const other of box.querySelectorAll('[data-tab]')) {
      other.classList.toggle('selected', other === tab)
      other.setAttribute('aria-selected', String(other === tab))
    }
    for (const panel of box.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== tab.dataset.tab
  })
}

// `rows` son [{name, issues}]. Con un solo paso no hace falta repetir su nombre.
export function doctorView(rows, healthy) {
  const found = rows.filter(row => row.issues.length)
  return html`<section class="wfDoctor ${found.length ? '' : 'healthy'}"><h3>${icon(found.length ? 'pulse' : 'check', 16)}${t('Doctor')}</h3>
    ${
      found.length
        ? found.map(
            ({name, issues}) =>
              html`${name ? html`<h4>${name}</h4>` : ''}<ul>${issues.map(
                ({level, text, hint}) =>
                  html`<li class="${level}"><b>${text}</b>${hint ? html`<span>${hint}</span>` : ''}</li>`
              )}</ul>`
          )
        : html`<p>${healthy}</p>`
    }</section>`
}
