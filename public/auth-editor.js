// Formulario de autorización que comparten la solicitud, la carpeta y la colección.
import {authName, authTypes, isReference, newAuth, readAuth, vaultName, visibleFields} from './auth.js'
import {html} from './html.js'
import {language, t} from './i18n.js'
import {toolRequest} from './tools.js'
import {variableField} from './variable-values.js'

// Inicios de sesión en curso: identidad de la autorización → {login, done}.
const logins = new Map()
const reference = () => t('Valor o {{variable}}')
// Etiqueta de cada campo. Algunos cambian de nombre según el tipo.
function label(type, id) {
  const own = {
    apikey: {secret: t('Clave')},
    bearer: {secret: 'Token'},
    oauth2: {secret: 'Client secret'},
    jwt: {secret: t('Secreto o clave privada PEM'), key: t('Nombre del parámetro')},
    awsv4: {user: 'Access key ID', secret: 'Secret access key'},
    oauth1: {user: 'Consumer key', secret: t('Consumer secret o clave PEM')},
    hawk: {user: t('Identificador'), secret: t('Clave')},
    asap: {secret: t('Clave privada PEM'), audience: 'Audience'},
    edgegrid: {user: 'Client token', secret: 'Client secret'}
  }[type]?.[id]
  return (
    own ??
    {
      key: t('Nombre'),
      user: t('Usuario'),
      secret: t('Contraseña'),
      password: t('Contraseña'),
      place: t('Enviar en'),
      grant: t('Cómo se obtiene'),
      authUrl: t('URL de autorización'),
      tokenUrl: t('URL del token'),
      clientId: 'Client ID',
      scope: t('Permisos (scope), opcional'),
      audience: t('Audience, opcional'),
      clientAuth: t('Enviar Client ID y secret'),
      callbackHost: t('Servidor de retorno'),
      prefix: t('Prefijo de la cabecera'),
      algorithm: t('Algoritmo'),
      secretBase64: t('Formato del secreto'),
      payload: t('Contenido (JSON)'),
      header: t('Cabecera adicional (JSON)'),
      region: t('Región'),
      service: t('Servicio'),
      sessionToken: t('Session token, opcional'),
      method: t('Método de firma'),
      token: t('Token, opcional'),
      tokenSecret: t('Token secret, opcional'),
      realm: t('Realm, opcional'),
      callback: t('Callback URL, opcional'),
      verifier: t('Verifier, opcional'),
      bodyHash: t('Firmar el cuerpo'),
      payloadHash: t('Firmar el cuerpo'),
      domain: t('Dominio, opcional'),
      workstation: t('Equipo, opcional'),
      ext: t('Datos adicionales (ext), opcional'),
      app: t('Aplicación (app), opcional'),
      delegation: t('Delegado por (dlg), opcional'),
      issuer: t('Emisor (iss)'),
      kid: t('Identificador de la clave (kid)'),
      subject: t('Sujeto (sub), opcional'),
      expires: t('Duración en segundos'),
      claims: t('Datos adicionales (JSON)'),
      accessToken: 'Access token',
      headersToSign: t('Cabeceras que se firman, separadas por comas'),
      maxBody: t('Máximo del cuerpo que se firma, en bytes')
    }[id]
  )
}
const optionName = (id, value) =>
  ({
    place: {header: t('Cabecera'), query: t('Parámetro de la URL')},
    grant: {
      client_credentials: t('Credenciales de cliente'),
      authorization_code: t('Inicio de sesión en el navegador (código con PKCE)'),
      password: t('Usuario y contraseña')
    },
    clientAuth: {header: t('Cabecera Basic'), body: t('En el cuerpo')},
    secretBase64: {false: t('Texto'), true: 'Base64'}
  })[id]?.[value] ??
  {false: t('No'), true: t('Sí')}[value] ??
  value

const placeholders = {
  key: 'X-API-Key',
  authUrl: 'https://login.ejemplo.com/authorize',
  tokenUrl: 'https://login.ejemplo.com/oauth/token',
  scope: 'read write',
  payload: '{"sub": "{{user}}", "iat": {{$timestamp}}}'
}

const option = (value, name, selected) =>
  html`<option value="${value}" ${selected === value ? 'selected' : ''}>${name}</option>`

// `auth` se modifica en el sitio y `onChange` avisa. `inherited` explica qué se hereda, o falta si no hay de
// dónde. `resolve` sustituye las variables. Con `ids`, los campos principales conservan sus identificadores.
export function authEditor(el, {auth, inherited, resolve, onChange, notify, ids, vault}) {
  let closed // Evita que una respuesta tardía escriba en otro formulario.
  function field({id, options, secret, json}) {
    const value = auth[id] ?? ''
    const name = label(auth.type, id)
    const attributes = html`data-auth="${id}" aria-label="${name}" ${ids && ['user', 'secret'].includes(id) ? html`id="${id}"` : ''}`
    if (options)
      return html`<label>${name}<select ${attributes}>${options.map(o => option(o, optionName(id, o), value))}</select></label>`
    if (json)
      return html`<label class="authWide">${name}<textarea ${attributes} rows="3" spellcheck="false" placeholder="${placeholders[id] ?? '{}'}">${value}</textarea></label>`
    const input = html`<input ${attributes} ${secret && !isReference(value) ? html`type="password"` : ''} autocomplete="off" spellcheck="false" placeholder="${placeholders[id] ?? (secret ? reference() : '')}" value="${value}">`
    return html`<label>${name}${variableField(input)}</label>`
  }
  function draw() {
    closed?.abort()
    closed = new AbortController()
    const fields = visibleFields(auth)
    const basic = fields.filter(f => !f.advanced)
    const advanced = fields.filter(f => f.advanced)
    const types = [...(inherited ? ['inherit'] : []), 'none', ...Object.keys(authTypes)]
    const open = el.querySelector('details')?.open
    el.innerHTML = html`<div class="auth"><select ${ids ? html`id="auth"` : ''} data-auth="type" aria-label="${t('Autorización')}">${types.map(id => option(id, authName(id), auth.type))}</select>
      ${vault && auth.type !== 'oauth2' ? html`<button type="button" class="outline" data-act="vault">${t('Llavero')}</button>` : ''}</div>
      ${auth.type === 'inherit' ? html`<p class="muted">${inherited}</p>` : ''}
      ${basic.length ? html`<div class="authFields">${basic.map(field)}</div>` : ''}
      ${advanced.length ? html`<details class="authMore" ${open ? 'open' : ''}><summary>${t('Más opciones')}</summary><div class="authFields">${advanced.map(field)}</div></details>` : ''}
      ${auth.type === 'oauth2' ? html`<div class="oauthState"></div>` : ''}
      ${basic.length ? html`<p class="muted">${vaultName(auth.secret) ? html`${t('Llavero')} · ${vaultName(auth.secret)}` : t('Lo que escribas en campos secretos dura solo esta sesión. Guárdalo en una variable y usa aquí {{token}}.')}</p>` : ''}`
    el.querySelector('[data-auth=type]').onchange = e => {
      Object.keys(auth).forEach(key => delete auth[key])
      Object.assign(auth, newAuth(e.target.value))
      onChange()
      draw()
    }
    for (const {id, options} of fields) {
      const input = el.querySelector(`[data-auth="${id}"]`)
      input[options ? 'onchange' : 'oninput'] = () => {
        auth[id] = input.value
        onChange()
        // Estos campos cambian cuáles se muestran.
        if (['grant', 'algorithm', 'place', 'method'].includes(id)) {
          draw()
          el.querySelector(`[data-auth="${id}"]`)?.focus()
        }
      }
    }
    if (auth.type === 'oauth2') oauthState(el.querySelector('.oauthState'), closed.signal)
  }

  // Estado del token, que vive en el servidor local. Aquí solo se muestra si hay uno y hasta cuándo vale.
  function oauthState(box, signal) {
    const alive = () => !signal.aborted && box.isConnected
    const time = new Intl.DateTimeFormat(language(), {timeStyle: 'short'})
    const interactive = auth.grant === 'authorization_code'
    const ask = (action, extra) => toolRequest('oauth', {action, ...extra})
    const values = () => readAuth(auth, resolve)
    function show({state = 'none', expires, renewable, scope} = {}, error) {
      if (!alive()) return
      const text =
        state === 'waiting'
          ? t('Termina de iniciar sesión en el navegador.')
          : state === 'ready'
            ? [
                expires ? t('Token válido hasta las {time}', {time: time.format(expires)}) : t('Token listo'),
                renewable && t('se renueva solo'),
                scope
              ]
                .filter(Boolean)
                .join(' · ')
            : state === 'expired'
              ? t('El token caducó.')
              : interactive
                ? t('Aún no has iniciado sesión.')
                : t('El token se pide solo al enviar.')
      box.innerHTML = html`<div class="oauthLine"><span role="status">${text}</span>
        ${state === 'waiting' ? html`<button type="button" class="outline" data-oauth="cancel">${t('Cancelar')}</button>` : html`<button type="button" class="outline" data-oauth="get">${t('Obtener token')}</button>`}
        ${['ready', 'expired'].includes(state) ? html`<button type="button" data-oauth="forget">${t('Olvidar token')}</button>` : ''}</div>
        ${error ? html`<p class="danger" role="alert">${error}</p>` : ''}
        ${interactive ? html`<p class="muted">${t('Registra esta dirección de retorno en tu proveedor:')} <code>http://${auth.callbackHost || '127.0.0.1'}:${location.port}/oauth/callback</code></p>` : ''}`
      const run = (name, action) => {
        const button = box.querySelector(`[data-oauth=${name}]`)
        if (button)
          button.onclick = async () => {
            button.disabled = true
            try {
              await action()
            } catch (e) {
              show(undefined, e.message)
            }
          }
      }
      run('get', async () => {
        const sent = values()
        const result = await ask('get', {auth: sent})
        if (result.login) follow(sent, {login: result.login, done: finished(result.login)})
        else show(result)
      })
      run('cancel', () => ask('cancel', {login: logins.get(JSON.stringify(values()))?.login}))
      run('forget', async () => show(await ask('forget', {auth: values()})))
    }
    async function finished(login) {
      for (;;) {
        const status = await ask('wait', {login})
        if (status.state !== 'waiting') return status
      }
    }
    // Espera a que termine el inicio de sesión, también si mientras tanto se vuelve a dibujar el formulario.
    function follow(sent, going) {
      const key = JSON.stringify(sent)
      const first = logins.get(key) !== going
      logins.set(key, going)
      show({state: 'waiting'})
      going.done
        .then(status => {
          if (first && !box.isConnected) notify(t('Sesión de OAuth 2.0 iniciada.'))
          show(status)
        })
        .catch(e => (box.isConnected || !first ? show(undefined, e.message) : notify(e.message)))
        .finally(() => logins.delete(key))
    }
    show()
    // Sin las variables definidas todavía no hay nada que consultar.
    let ready
    try {
      ready = values()
    } catch {
      return
    }
    const going = logins.get(JSON.stringify(ready))
    if (going) return follow(ready, going)
    ask('status', {auth: ready})
      .then(status => !logins.has(JSON.stringify(ready)) && show(status))
      .catch(() => {})
  }
  draw()
}
