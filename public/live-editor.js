// Pestañas del editor propias de las conexiones: mensaje, suscripciones de MQTT, servicio de gRPC y ajustes.
import {html} from './html.js'
import {t} from './i18n.js'
import {formatBytes} from './response-view.js'
import {liveConfig, maxProtos, messageFormat, protocols} from './session.js'

const formatNames = {JSON: 'JSON', binary: t('Archivo binario')}
const callTypes = [
  [t('una respuesta'), t('respuestas en flujo')],
  [t('mensajes en flujo'), t('flujo en ambos sentidos')]
]

export function liveEditor(ctx) {
  const {$, button, changed, option} = ctx
  // Guarda un dato del protocolo en la solicitud.
  function set(r, patch) {
    r.live = {...liveConfig(r), ...patch}
    changed()
    ctx.renderFields()
  }
  const check = (id, label, on) =>
    html`<label class="check"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}>${label}</label>`
  const bind = (id, event, handler) => {
    const el = $('#' + id)
    if (el) el[event] = () => handler(el)
  }
  const qosOptions = value => [0, 1, 2].map(n => option(String(n), 'QoS ' + n, String(value)))

  function counts(r) {
    const config = liveConfig(r)
    if (r.method === 'MQTT') return {Suscripciones: config.subs.filter(sub => sub.enabled && sub.topic).length}
    if (r.method === 'GRPC') return {Servicio: config.call ? 1 : 0}
    return {}
  }

  // Se guarda con la solicitud, como el cuerpo de las demás.
  function message(el, r, binaryEditor) {
    const format = messageFormat(r)
    const config = liveConfig(r)
    const {formats} = protocols[r.method]
    const example = r.method === 'GRPC' && ctx.active.services && currentCall(ctx.active)?.example
    const target =
      r.method === 'IO'
        ? html`<div class="messageTarget"><input id="ioEvent" aria-label="${t('Evento')}" placeholder="${t('Nombre del evento')}" spellcheck="false" autocomplete="off" value="${config.event}">
          ${format === 'JSON' ? check('ioList', t('Lista de argumentos'), config.list) : ''}${check('ioAck', t('Pedir confirmación'), config.ack)}</div>`
        : r.method === 'MQTT'
          ? html`<div class="messageTarget"><input id="mqttTopic" aria-label="${t('Tema')}" placeholder="${t('Tema, como casa/sala/temperatura')}" spellcheck="false" autocomplete="off" value="${config.topic}">
          <select id="mqttQos" aria-label="${t('Calidad de servicio')}">${qosOptions(config.qos)}</select>${check('mqttRetain', t('Retener'), config.retain)}</div>`
          : ''
    el.innerHTML = html`<div class="bodyTools">${formats.length > 1 ? html`<select id="format" aria-label="${t('Tipo de mensaje')}">${formats.map(name => option(name, formatNames[name] ?? t(name), format))}</select>` : ''}
      ${format === 'JSON' ? html`<button data-act="pretty">${t('Formatear JSON')}</button>` : ''}
      ${example ? html`<button type="button" id="useExample">${t('Usar ejemplo')}</button>` : ''}<span class="grow"></span>
      ${r.method === 'GRPC' ? html`<button type="button" class="outline" id="endMessages" data-act="endMessages">${t('Terminar envío')}</button>` : ''}
      <button type="button" class="primary" id="sendMessage" data-act="sendMessage" title="⌘ + Enter">${t('Enviar mensaje')}</button></div>${target}
      ${format === 'binary' ? html`<div id="binary"></div>` : html`<textarea id="payload" spellcheck="false" aria-label="${t('Mensaje')}" placeholder="${t('Escribe el mensaje. Puedes usar {{variables}}.')}">${r.body}</textarea>`}`
    bind('format', 'onchange', ({value}) => {
      r.format = value
      changed()
      ctx.renderFields()
      ctx.renderInputs()
    })
    bind('ioEvent', 'oninput', ({value}) => set(r, {event: value}))
    bind('ioList', 'onchange', ({checked}) => set(r, {list: checked}))
    bind('ioAck', 'onchange', ({checked}) => set(r, {ack: checked}))
    bind('mqttTopic', 'oninput', ({value}) => set(r, {topic: value}))
    bind('mqttQos', 'onchange', ({value}) => set(r, {qos: Number(value)}))
    bind('mqttRetain', 'onchange', ({checked}) => set(r, {retain: checked}))
    bind('useExample', 'onclick', () => {
      Object.assign(r, {body: example, format: 'JSON'})
      changed()
      ctx.renderFields()
      ctx.renderInputs()
    })
    ctx.liveButtons()
    if (format === 'binary') return binaryEditor(r)
    bind('payload', 'oninput', ({value}) => {
      Object.assign(r, {body: value, format})
      changed()
      ctx.renderFields()
    })
  }

  function subscriptions(el, r) {
    const rows = [...liveConfig(r).subs, {topic: '', qos: 0, enabled: true}]
    el.innerHTML = html`<div id="subs">${rows.map(
      (
        {topic, qos, enabled},
        i
      ) => html`<div class="part sub"><input type="checkbox" aria-label="${t('Activar suscripción')}" ${enabled ? 'checked' : ''}>
        <input aria-label="${t('Tema')}" placeholder="${t('Tema, como casa/# o casa/+/temperatura')}" spellcheck="false" autocomplete="off" value="${topic}">
        <select aria-label="${t('Calidad de servicio')}">${qosOptions(qos)}</select>
        ${i < rows.length - 1 ? button('removeSub', 'trash', t('Quitar suscripción')) : html`<span class="square"></span>`}</div>`
    )}</div>
      <div class="bodyTools"><button type="button" class="outline" id="applySubs" data-act="applySubs">${t('Aplicar suscripciones')}</button>
      <span class="muted">${t('Se piden al conectar. Si cambias algo con la conexión abierta, aplícalo.')}</span></div>`
    const root = $('#subs')
    const read = () =>
      [...root.children].map(line => {
        const [enabled, topic] = line.querySelectorAll('input')
        return {topic: topic.value, qos: Number(line.querySelector('select').value), enabled: enabled.checked}
      })
    const save = () => set(r, {subs: read().filter(sub => sub.topic)})
    root.oninput = e => {
      const line = e.target.closest('.sub')
      save()
      // La última fila queda siempre libre para añadir otra.
      if (line !== root.lastElementChild || !line.querySelectorAll('input')[1].value) return
      const at = e.target.selectionStart
      subscriptions(el, r)
      const input = $('#subs').children[root.children.length - 1].querySelectorAll('input')[1]
      input.focus()
      input.setSelectionRange(at, at)
    }
    root.onclick = e => {
      const remove = e.target.closest('button')
      if (!remove) return
      remove.closest('.sub').remove()
      save()
      subscriptions(el, r)
    }
    ctx.liveButtons()
  }

  function currentCall({r, services}) {
    const {call} = liveConfig(r)
    return services?.flatMap(service => service.methods).find(method => method.path === call)
  }
  function service(el, r) {
    const tab = ctx.active
    const {call, source, protos} = liveConfig(r)
    const known = !!currentCall(tab)
    const groups = (tab.services ?? []).map(
      ({name, methods}) =>
        html`<optgroup label="${name}">${methods.map(method =>
          option(method.path, method.name + ' · ' + callTypes[Number(method.client)][Number(method.server)], call)
        )}</optgroup>`
    )
    const chosen = currentCall(tab)
    el.innerHTML = html`<div class="requestSettings">
      <label>${t('Definición del servicio')}<select id="grpcSource">${option('server', t('Preguntar al servidor (reflexión)'), source)}${option('files', t('Archivos .proto'), source)}</select></label>
      <label>${t('Método')}<select id="grpcCall">${option('', tab.services ? t('Elige un método') : t('Carga los servicios primero'), known ? call : '')}
        ${call && !known ? html`<option value="${call}" selected>${call}</option>` : ''}${groups}</select></label></div>
      <div class="bodyTools">${
        source === 'files'
          ? html`<label class="pick outline"><input type="file" id="protoFiles" multiple accept=".proto" aria-label="${t('Elegir archivos .proto')}"><span>${t('Elegir archivos .proto')}</span></label>
        <span class="muted">${protos.length ? protos.map(file => file.name).join(', ') : t('Elige el archivo y los que importa.')}</span>`
          : ''
      }<button type="button" class="outline" id="loadServices" ${tab.loadingServices ? 'disabled' : ''}>${tab.loadingServices ? t('Cargando…') : t('Cargar servicios')}</button>
      ${tab.serviceError ? html`<span class="danger" role="alert">${tab.serviceError}</span>` : ''}</div>
      ${chosen ? html`<p class="muted">${t('Recibe {input} y devuelve {output}.', chosen)}</p>` : ''}`
    bind('grpcSource', 'onchange', ({value}) => {
      set(r, {source: value})
      tab.services = tab.serviceError = undefined
      service(el, r)
    })
    bind('grpcCall', 'onchange', ({value}) => {
      set(r, {call: value})
      // Un mensaje sin escribir empieza con el ejemplo del método.
      if (!r.body.trim() || r.body === tab.lastExample) {
        tab.lastExample = r.body = currentCall(tab)?.example ?? ''
        r.format = 'JSON'
        changed()
        ctx.renderFields()
      }
      service(el, r)
    })
    bind('loadServices', 'onclick', () => ctx.loadServices())
    const files = $('#protoFiles')
    if (files)
      files.onchange = async () => {
        const list = [...files.files]
        if (!list.length) return
        const size = list.reduce((sum, file) => sum + file.size, 0)
        if (size > maxProtos)
          return ctx.notify(
            t('Los archivos .proto suman {size}. El límite es {limit}.', {size: formatBytes(size), limit: '1 MB'})
          )
        const texts = await Promise.all(list.map(async file => ({name: file.name, text: await file.text()})))
        set(r, {protos: texts})
        if (ctx.active === tab) ctx.loadServices()
      }
  }

  // Campos añadidos a la pestaña Ajustes.
  function settings(r) {
    const config = liveConfig(r)
    if (r.method === 'IO')
      return html`<label>${t('Ruta de Socket.IO')}<input data-live-setting="path" spellcheck="false" placeholder="/socket.io" value="${config.path}"></label>
        <label class="wide">${t('Datos de conexión (auth) en JSON')}<textarea data-live-setting="handshake" spellcheck="false" placeholder='{"token": "{{token}}"}'>${config.handshake}</textarea></label>`
    if (r.method === 'MQTT')
      return html`<label>${t('Versión de MQTT')}<select data-live-setting="version">${option('4', '3.1.1', String(config.version))}${option('5', '5', String(config.version))}</select></label>
        <label>${t('Identificador de cliente')}<input data-live-setting="clientId" spellcheck="false" placeholder="${t('Uno nuevo en cada conexión')}" value="${config.clientId}"></label>
        <label>${t('Señal de actividad, en segundos')}<input data-live-setting="keepalive" type="number" min="5" max="65535" value="${config.keepalive}"></label>`
    return ''
  }
  function bindSettings(el, r) {
    for (const input of el.querySelectorAll('[data-live-setting]'))
      input.oninput = () => {
        const name = input.dataset.liveSetting
        set(r, {[name]: ['version', 'keepalive'].includes(name) ? Number(input.value) : input.value})
      }
  }

  return {counts, message, subscriptions, service, settings, bindSettings}
}
