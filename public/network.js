// Diálogos de Red (proxy y certificados) y de cookies de la sesión.
import {html, joinHtml} from './html.js'
import {language, t} from './i18n.js'
import {bind, toolRequest} from './tools.js'

const $ = s => document.querySelector(s)
const network = (action, data) => toolRequest('network', {action, ...data})
const option = (value, name, selected) =>
  html`<option value="${value}" ${selected === value ? 'selected' : ''}>${name}</option>`

export const allowCertificate = host => network('allow', {host})

export async function networkDialog({dialog, notify}) {
  let state, problem
  try {
    state = await network('status')
  } catch (error) {
    // Con el archivo dañado, guardar de nuevo es la forma de arreglarlo.
    problem = error.message
    state = {proxy: {mode: 'none', url: '', user: '', bypass: ''}, ca: '', insecure: [], clients: []}
  }
  const {proxy} = state
  const saved = t('Guardada')
  const clientRow = ({host = '', cert = '', key = '', hasPassphrase} = {}) => html`<div class="clientCert">
    <label>${t('Servidor')}<input data-cert="host" value="${host}" placeholder="api.empresa.com" spellcheck="false"></label>
    <label>${t('Certificado (PEM, .p12 o .pfx)')}<input data-cert="cert" value="${cert}" placeholder="~/certs/cliente.pem" spellcheck="false"></label>
    <label>${t('Clave, si está en otro archivo')}<input data-cert="key" value="${key}" placeholder="~/certs/cliente.key" spellcheck="false"></label>
    <label>${t('Frase de paso')}<input data-cert="passphrase" type="password" autocomplete="new-password" placeholder="${hasPassphrase ? saved : ''}"></label>
    <button type="button" class="danger" data-remove>${t('Quitar certificado')}</button></div>`
  dialog(
    t('Red'),
    html`<div class="toolStack" id="networkBox">
    <p>${t('Vale para las solicitudes, los scripts, los flujos y las pruebas de carga. Los servidores de este equipo nunca pasan por el proxy.')}</p>
    <label>${t('Proxy')}<select id="proxyMode">${[
      option('none', t('Sin proxy'), proxy.mode),
      option('system', t('El del sistema'), proxy.mode),
      option('manual', t('Manual'), proxy.mode)
    ]}</select></label>
    <div id="proxyManual" class="toolStack">
      <label>${t('Dirección del proxy')}<input id="proxyUrl" value="${proxy.url}" placeholder="http://proxy.empresa.com:8080" spellcheck="false"></label>
      <div class="toolLine"><label>${t('Usuario')}<input id="proxyUser" value="${proxy.user}" autocomplete="off" spellcheck="false"></label>
      <label>${t('Contraseña')}<input id="proxyPassword" type="password" autocomplete="new-password" placeholder="${proxy.hasPassword ? saved : ''}"></label></div>
      <label>${t('Servidores sin proxy, separados por comas')}<input id="proxyBypass" value="${proxy.bypass}" placeholder="*.empresa.local, 10.0.0.0/8" spellcheck="false"></label>
    </div>
    <label>${t('Autoridad de certificación propia (archivo PEM)')}<input id="caFile" value="${state.ca}" placeholder="~/certs/ca-empresa.pem" spellcheck="false"></label>
    ${state.canUseSystemCa ? html`<label class="toolCheck"><input type="checkbox" id="systemCa" ${state.systemCa ? 'checked' : ''}>${t('Confiar también en los certificados instalados en este equipo')}</label>` : ''}
    <div><strong>${t('Certificados de cliente')}</strong><div id="clientCerts">${joinHtml(state.clients.map(clientRow))}</div>
    <button type="button" class="outline" id="addCert">${t('Añadir certificado')}</button></div>
    <label>${t('Servidores sin verificar, uno por línea')}<textarea id="insecureHosts" rows="3" spellcheck="false" placeholder="api.local:8443">${state.insecure.join('\n')}</textarea></label>
    <p>${t('En esos servidores se acepta cualquier certificado. Úsalo solo con servidores de prueba que conozcas.')}</p>
    <p>${t('Las contraseñas y frases de paso se guardan sin cifrar en ~/.cuyman/network.json, que solo tu usuario puede leer.')}</p>
    <div class="toolEnd"><button type="button" class="primary" id="networkSave">${t('Guardar')}</button></div></div>`
  )
  const manual = $('#proxyManual')
  const showManual = () => (manual.hidden = $('#proxyMode').value !== 'manual')
  $('#proxyMode').onchange = showManual
  showManual()
  $('#addCert').onclick = () => {
    $('#clientCerts').insertAdjacentHTML('beforeend', clientRow())
    $('#clientCerts').lastElementChild.querySelector('input').focus()
  }
  $('#clientCerts').onclick = e => e.target.closest('[data-remove]')?.parentElement.remove()
  bind('#networkSave', async () => {
    const typed = input => input.value || undefined // Vacío conserva el valor guardado.
    const rows = [...document.querySelectorAll('.clientCert')]
    const filled = rows.filter(row => [...row.querySelectorAll('input')].some(input => input.value))
    const clients = filled.map(row => {
      const field = name => row.querySelector(`[data-cert=${name}]`)
      return {
        host: field('host').value,
        cert: field('cert').value,
        key: field('key').value,
        passphrase: typed(field('passphrase'))
      }
    })
    await network('save', {
      config: {
        proxy: {
          mode: $('#proxyMode').value,
          url: $('#proxyUrl').value,
          user: $('#proxyUser').value,
          password: typed($('#proxyPassword')),
          bypass: $('#proxyBypass').value
        },
        ca: $('#caFile').value,
        systemCa: $('#systemCa')?.checked === true,
        insecure: $('#insecureHosts')
          .value.split(/[\s,]+/)
          .filter(Boolean),
        clients
      }
    })
    $('#modal').close()
    notify(t('Configuración de Red guardada.'))
  })
  if (problem) notify(problem)
}

export async function cookiesDialog({dialog}) {
  const load = (action, cookie) => toolRequest('cookies', {action, cookie})
  let {cookies} = await load('list')
  dialog(
    t('Cookies de la sesión'),
    html`<div class="toolStack" id="cookieBox">
    <p>${t('Se envían solo al servidor que las creó. Viven en memoria y se borran al cerrar CuyMan.')}</p>
    <div id="cookieList" class="specList"></div>
    <div class="toolEnd"><button type="button" class="danger" id="clearCookies">${t('Eliminar todas')}</button></div></div>`
  )
  const list = $('#cookieList')
  const date = new Intl.DateTimeFormat(language(), {dateStyle: 'medium', timeStyle: 'short'})
  function draw() {
    cookies.sort((a, b) => a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name))
    $('#clearCookies').hidden = !cookies.length
    list.innerHTML =
      joinHtml(
        cookies.map(
          ({name, value, domain, path, expires}, i) => html`<div class="secretRow"><div><strong>${name}</strong>
          <code class="cookieValue">${value}</code>
          <small>${domain + path} · ${expires ? t('Caduca el {date}', {date: date.format(expires)}) : t('Hasta cerrar CuyMan')}</small></div>
          <button type="button" class="danger" data-cookie="${i}" aria-label="${t('Eliminar {name}', {name})}">${t('Eliminar')}</button></div>`
        )
      ) || html`<p>${t('Aún no hay cookies. Aparecerán cuando una respuesta las envíe.')}</p>`
    for (const button of list.querySelectorAll('[data-cookie]')) {
      const {name, domain, path} = cookies[button.dataset.cookie]
      bind(`[data-cookie="${button.dataset.cookie}"]`, () => update('remove', {name, domain, path}))
    }
  }
  async function update(action, cookie) {
    ;({cookies} = await load(action, cookie))
    draw()
  }
  bind('#clearCookies', () => update('clear'))
  draw()
}
