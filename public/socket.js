// WebSocket, Socket.IO, MQTT y gRPC: abre la conexión desde el servidor local, envía mensajes y muestra el panel de la sesión.
import {html} from './html.js'
import {icon} from './icons.js'
import {language, t} from './i18n.js'
import {closeCodes, liveLog, readLines} from './live.js'
import {liveList} from './live-view.js'
import {liveConfig, messageFormat} from './session.js'
import {formatBytes} from './response-view.js'

const call = (body, signal) =>
  fetch('/socket', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CuyMan-Language': language(),
      'X-CuyMan': document.querySelector('meta[name=cuyman]').content
    },
    body: JSON.stringify(body),
    signal
  })
async function failure(response) {
  const {error, certificate} = await response.json()
  return Object.assign(new Error(error), {certificate})
}
const readBase64 = file =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })

export const newSocket = () => ({state: 'connecting', log: liveLog()})

// Abre la conexión y espera a que se cierre. `onState` avisa al conectar.
export async function openSocket(socket, payload, signal, onState) {
  const {log} = socket
  const response = await call({...payload, action: 'open'}, signal)
  if (!response.ok) throw await failure(response)
  await readLines(response, ({head, message, note, update, close}) => {
    if (head) {
      Object.assign(socket, {state: 'open', head})
      const {protocol, detail} = head
      const text = payload.kind === 'grpc' ? t('Llamada') : t('Conectado')
      const more = protocol ? t('subprotocolo {name}', {name: protocol}) : detail
      log.add({kind: 'note', at: head.at, data: [text, more].filter(Boolean).join(' · ')})
      onState()
    } else if (message) log.add({kind: 'in', ...message})
    else if (note) log.add({kind: 'note', ...note})
    else if (update) Object.assign(socket.head, update)
    else if (close?.status) {
      Object.assign(socket, {closed: true, status: close.status, failed: close.failed})
      const data = [close.status, close.reason].filter(Boolean).join(' · ')
      log.add({kind: 'note', at: close.at, data, failed: close.failed})
    } else if (close) {
      const {code, reason, error} = close
      const detail = [code, closeCodes[code], reason, error].filter(Boolean).join(' · ')
      socket.closed = true
      // Sin un cierre ordenado, la conexión se cortó.
      const failed = code === 1006 || !!error
      log.add({kind: 'note', at: close.at, data: t('Desconectado · {detail}', {detail}), failed})
    }
  })
  if (!socket.closed) log.add({kind: 'note', at: Date.now(), data: t('Desconectado')})
}

export async function command({head}, action, body) {
  const response = await call({...body, action, id: head.id})
  if (!response.ok) throw await failure(response)
}
// Servicios y métodos de una API gRPC.
export async function describe(payload) {
  const response = await call({...payload, action: 'describe'})
  if (!response.ok) throw await failure(response)
  return (await response.json()).services
}

export async function sendMessage({head, log}, {text, file, ...extra}) {
  const base64 = file && (await readBase64(file))
  const size = file ? file.size : new TextEncoder().encode(text).length
  log.add({
    kind: 'out',
    at: Date.now(),
    size,
    binary: !!file,
    data: base64 ?? text,
    name: extra.event ?? extra.topic ?? file?.name
  })
  const response = await call({...extra, action: 'send', id: head.id, ...(file ? {base64} : {text})})
  if (response.ok) return
  const {message} = await failure(response)
  log.add({kind: 'note', at: Date.now(), data: t('No se envió. {error}', {error: message}), failed: true})
}
export const closeSocket = ({head}) => call({action: 'close', id: head.id})

// Todo lo que se ve en la sesión, para guardarlo en un archivo.
export function transcript({log}) {
  const rows = log.rows.map(({at, kind, data, binary, name, tag}) => ({
    at: new Date(at).toISOString(),
    type: {in: 'received', out: 'sent', note: 'note'}[kind],
    ...(name ? {name} : {}),
    ...(tag ? {tag} : {}),
    ...(binary ? {base64: data} : {data})
  }))
  return JSON.stringify(rows, null, 2)
}

const states = {
  connecting: ['redirect', t('Conectando…')],
  open: ['', t('Conectado')],
  closed: ['failed', t('Desconectado')]
}
export function socketPanel(ctx) {
  const {button} = ctx
  let list
  function render() {
    const tab = ctx.active
    const {socket, error, certificate} = tab
    const el = ctx.$('#response')
    const expanded = ctx.$('main').classList.contains('expanded')
    const calls = tab.r.method === 'GRPC'
    let [style, name] = states[socket?.state] ?? []
    if (calls && socket?.state === 'open') name = t('En curso')
    if (calls && socket?.state === 'closed')
      [style, name] = [
        socket.failed || error ? 'failed' : '',
        socket.status ?? (error ? t('No se llamó') : t('Cancelada'))
      ]
    const headers = ctx.responseView === 'Cabeceras' && socket?.head?.headers.length
    const received = socket?.log.rows.length
    el.innerHTML = html`<div class="responseTitle"><strong>${t('Mensajes')}</strong>
      ${socket ? html`<span class="status ${style}"><span class="dot"></span>${name}</span>` : ''}
      ${socket?.head ? html`<span class="metric">${icon('clock', 15)}${socket.head.ms} ms</span>` : ''}<span class="grow"></span>
      ${socket ? [button('clearMessages', 'trash', t('Borrar mensajes')), button('download', 'download', t('Descargar mensajes'))] : ''}
      ${button('expand', expanded ? 'shrink' : 'expand', expanded ? t('Restaurar panel') : t('Ampliar respuesta'))}</div>`
    list = undefined
    if (!socket || (error && !received)) {
      el.innerHTML += html`<div class="empty ${error ? 'error' : ''}">${icon('terminal', 30)}${error || (calls ? t('Elige un método en Servicio y pulsa Llamar.') : t('Conecta para enviar y recibir mensajes.'))}
        ${certificate ? html`<div class="errorActions"><button class="outline" data-act="allowCertificate">${t('Permitir este certificado')}</button><button class="outline" data-act="network">${t('Abrir Red')}</button></div>` : ''}</div>`
      return
    }
    const tabs = [['Cuerpo', t('Mensajes')], ...(socket.head?.headers.length ? [['Cabeceras', t('Cabeceras')]] : [])]
    el.innerHTML += html`<nav class="tabs" id="resultTabs">${tabs.map(
      ([id, text]) =>
        html`<button class="${(id === 'Cabeceras') === !!headers ? 'selected' : ''}" data-act="responseTab" data-id="${id}">${text}${id === 'Cabeceras' ? html` <small>${socket.head.headers.length}</small>` : ''}</button>`
    )}</nav><div id="result" class="${headers ? '' : 'live'}">${headers ? html`${socket.head.status ? html`<div class="headerPair hop"><strong>${socket.head.status}</strong><span>${socket.head.reason}</span></div>` : ''}${socket.head.headers.map(([k, v]) => html`<div class="headerPair"><strong>${k}</strong><span>${v}</span></div>`)}` : ''}</div>`
    if (headers) return
    list = liveList(ctx.$('#result'), socket.log, {
      copy: ctx.copy,
      empty: () => (socket.state === 'connecting' ? t('Conectando…') : t('Todavía no hay mensajes.')),
      unit: n => t(n === 1 ? '{n} mensaje' : '{n} mensajes', {n}),
      reuse(row) {
        const {r} = ctx.active
        r.body = row.data
        if (messageFormat(r) === 'binary') r.format = 'Texto'
        if (r.method === 'IO') r.live = {...liveConfig(r), event: row.name}
        if (r.method === 'MQTT') r.live = {...liveConfig(r), topic: row.name}
        ctx.changed()
        ctx.showMessageEditor()
      }
    })
  }
  return {
    render,
    focusFilter(select) {
      list?.focusFilter(select)
      return !!list
    }
  }
}

// Peso de un mensaje, para avisar antes de enviarlo.
export const messageLimit = 8 * 1024 * 1024
export function checkSize(size) {
  if (size > messageLimit)
    throw Error(t('El mensaje pesa {size}. El límite es {limit}.', {size: formatBytes(size), limit: '8 MB'}))
}
