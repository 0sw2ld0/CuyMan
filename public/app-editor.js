// Editor de la solicitud: pestañas, parámetros, cabeceras, cuerpo, formulario y scripts.
import {authEditor} from './auth-editor.js'
import {authSource, newAuth, withAuth} from './auth.js'
import {
  asyncExamples,
  binaryFile,
  expander,
  isLive,
  pair,
  params,
  part,
  scriptGroups,
  sendDefaults,
  updateQuery
} from './model.js'
import {html, joinHtml} from './html.js'
import {t} from './i18n.js'
import {formatBytes} from './response-view.js'
import {liveEditor} from './live-editor.js'
import {fieldsOf} from './session.js'
import {variableField} from './variable-values.js'

export function requestEditor(ctx) {
  const {button, changed, collection, option, paintUrl} = ctx
  const live = liveEditor(ctx)
  function renderFields() {
    const r = ctx.active.r
    const fields = {
      Parámetros: params(r).length,
      Cabeceras: r.headers.length,
      Cuerpo: r.format !== 'Ninguno' && r.body ? 1 : 0,
      Autorización: withAuth(r, collection(ctx.active.group)).auth.type !== 'none' ? 1 : 0
    }
    fields['Parámetros'] += r.pathVars?.length ?? 0
    if (r.format === 'urlencoded') fields.Cuerpo = r.encoded?.length ?? 0
    if (r.format === 'form-data') fields.Cuerpo = r.parts.length
    if (r.format === 'binary') fields.Cuerpo = r.file?.src ? 1 : 0
    fields.Scripts = scriptGroups(r, collection(ctx.active.group))
      .flatMap(g => g.events)
      .filter(e => e.code.trim() && !e.disabled).length
    fields.Ajustes = Object.keys(r.settings ?? {}).length
    Object.assign(fields, live.counts(r))
    const names = {
      Cuerpo: isLive(r) ? t('Mensaje') : t('Cuerpo'),
      ...(r.method === 'GRPC' ? {Cabeceras: t('Metadatos')} : {})
    }
    ctx.$('#fields').innerHTML = joinHtml(
      fieldsOf(r).map(
        name =>
          html`<button data-act="field" data-id="${name}" class="${ctx.field === name ? 'selected' : ''}">${names[name] ?? t(name)}${fields[name] ? html`<small>${fields[name]}</small>` : ''}</button>`
      )
    )
  }

  // Mantener el foco al añadir pares, incluso cuando el usuario escribe en la última fila.
  function grid(container, rows, update, labels = [t('Clave'), t('Valor')]) {
    container.innerHTML = html`<div class="grid"><div class="gridRow gridHead"><span></span><span>${labels[0]}</span><span>${labels[1]}</span><span></span></div></div>`
    const root = container.firstElementChild
    function add(row) {
      const line = document.createElement('div')
      line.className = 'gridRow'
      line.innerHTML = html`<span><input type="checkbox" aria-label="${t('Activar fila')}" ${row.enabled ? 'checked' : ''}></span>
        ${variableField(html`<input aria-label="${labels[0]}" spellcheck="false" placeholder="${labels[0]}" value="${row.key}">`)}
        ${variableField(html`<input aria-label="${labels[1]}" spellcheck="false" placeholder="${labels[1]}" value="${row.value}">`)}
        ${button('removeRow', 'trash', t('Quitar fila'))}`
      root.append(line)
      const [enabled, k, v] = line.querySelectorAll('input')
      line.oninput = e => {
        if (e.target !== enabled) delete row.raw
        Object.assign(row, pair(k.value, v.value, enabled.checked))
        if (line === root.lastElementChild && (row.key || row.value)) {
          rows.push(row)
          add(pair())
        }
        update(rows.filter(r => r.key || r.value))
      }
      line.querySelector('button').onclick = () => {
        const idx = rows.indexOf(row)
        if (idx >= 0) rows.splice(idx, 1)
        line.remove()
        update(rows.filter(r => r.key || r.value))
      }
    }
    rows.forEach(add)
    add(pair())
  }

  function renderInputs() {
    const el = ctx.$('#inputs')
    const r = ctx.active.r
    if (ctx.field === 'Parámetros' || ctx.field === 'Cabeceras') {
      const query = ctx.field === 'Parámetros'
      grid(el, query ? params(r) : structuredClone(r.headers), rows => {
        if (query) {
          updateQuery(r, rows)
          ctx.$('#url').value = r.url
          paintUrl()
        } else r.headers = rows
        changed()
        renderFields()
      })
      if (query && (r.pathVars?.length || /\/:\w/.test(r.url))) {
        el.insertAdjacentHTML(
          'beforeend',
          html`<p class="notice">${t('Variables de ruta · Usa :id en la URL y escribe id como clave.')}</p><div id="pathVars"></div>`
        )
        grid(
          ctx.$('#pathVars'),
          structuredClone(r.pathVars ?? []),
          rows => {
            r.pathVars = rows
            changed()
            renderFields()
          },
          ['Variable', t('Valor')]
        )
      }
    } else if (ctx.field === 'Scripts') {
      scriptEditor(el)
    } else if (ctx.field === 'Ajustes') {
      settingsEditor(el)
    } else if (ctx.field === 'Suscripciones') {
      live.subscriptions(el, r)
    } else if (ctx.field === 'Servicio') {
      live.service(el, r)
    } else if (ctx.field === 'Cuerpo' && isLive(r)) {
      live.message(el, r, binaryEditor)
    } else if (ctx.field === 'Cuerpo') {
      const allowed = !['GET', 'HEAD'].includes(r.method)
      el.innerHTML = allowed
        ? html`<div class="bodyTools"><select id="format" aria-label="${t('Tipo de cuerpo')}">${formatOptions(['Ninguno', 'JSON', 'Texto', 'form-data', 'urlencoded', 'binary', 'graphql'], r.format)}</select>
        ${r.format === 'form-data' ? html`<button id="addText">${t('+ Texto')}</button><button id="addFile">${t('+ Archivo')}</button><small>25 MiB</small>` : ''}
        ${r.format === 'JSON' ? html`<button data-act="pretty">${t('Formatear JSON')}</button>` : ''}
        ${r.format === 'graphql' ? html`<button data-act="graphSchema">${t('Explorar esquema')}</button>` : ''}</div>
        ${
          r.format === 'urlencoded'
            ? html`<div id="encoded"></div>`
            : r.format === 'graphql'
              ? html`<div class="graphEditor">
          <label>${t('Consulta GraphQL')}<textarea id="payload" spellcheck="false" placeholder="${t('query Buscar($id: ID!) { usuario(id: $id) { nombre } }')}">${r.body}</textarea></label>
          <label>${t('Variables JSON')}<textarea id="graphVars" spellcheck="false" placeholder='{"id": 1}'>${r.graphVars}</textarea></label>
          <label>${t('Nombre de operación (opcional)')}<input id="operationName" value="${r.operationName}"></label></div>`
              : ['form-data', 'binary'].includes(r.format)
                ? html`<div id="${r.format === 'binary' ? 'binary' : 'parts'}"></div>`
                : r.format === 'Ninguno'
                  ? ''
                  : html`<textarea id="payload" spellcheck="false" aria-label="${t('Cuerpo de solicitud')}">${r.body}</textarea>`
        }`
        : html`<p class="muted">${t('El método {method} se envía sin cuerpo.', {method: r.method})}</p>`
      if (allowed)
        ctx.$('#format').onchange = e => {
          r.format = e.target.value
          changed()
          renderFields()
          renderInputs()
        }
      if (ctx.$('#payload'))
        ctx.$('#payload').oninput = e => {
          r.body = e.target.value
          changed()
          renderFields()
        }
      if (ctx.$('#parts')) multipartEditor(r)
      if (ctx.$('#binary')) binaryEditor(r)
      if (ctx.$('#encoded'))
        grid(ctx.$('#encoded'), structuredClone(r.encoded ?? []), rows => {
          r.encoded = rows
          changed()
          renderFields()
        })
      for (const id of ['graphVars', 'operationName']) {
        const input = ctx.$('#' + id)
        if (input)
          input.oninput = () => {
            r[id] = input.value
            changed()
          }
      }
    } else {
      const c = collection(ctx.active.group)
      const source = authSource({...r, auth: newAuth('inherit')}, c)
      authEditor(el, {
        auth: r.auth,
        inherited: c ? ctx.inheritedText(source) : t('Al guardarla usará la autorización de su colección.'),
        resolve: expander(ctx.variables().vars),
        ids: true,
        vault: !!window.webkit?.messageHandlers?.cuymanVault,
        notify: ctx.notify,
        onChange() {
          changed()
          renderFields()
        }
      })
    }
  }

  const formatNames = {urlencoded: 'x-www-form-urlencoded', graphql: 'GraphQL', binary: t('Archivo binario')}
  const formatOptions = (formats, selected) =>
    joinHtml(formats.map(name => option(name, formatNames[name] ?? t(name), selected)))

  function settingsEditor(el) {
    const {r} = ctx.active
    const defaults = sendDefaults(ctx.db)
    const choice = (name, label, yes, no) => {
      const value = r.settings?.[name]
      return html`<label>${label}<select data-setting="${name}">
        ${option('', t('Como en Preferencias ({value})', {value: defaults[name] ? yes : no}), String(value ?? ''))}
        ${option('true', yes, String(value))}${option('false', no, String(value))}</select></label>`
    }
    el.innerHTML = html`<div class="requestSettings">
      ${isLive(r) ? '' : choice('redirects', t('Redirecciones'), t('Seguir'), t('No seguir'))}
      ${choice('cookies', t('Cookies'), t('Guardar y enviar'), t('No usar'))}${live.settings(r)}</div>
      <p class="muted">${isLive(r) ? t('Se guardan con la solicitud y se exportan a Postman.') : t('Se guardan con la solicitud y se exportan a Postman. Al pasar a otro origen, una redirección no reenvía credenciales.')}</p>`
    live.bindSettings(el, r)
    for (const select of el.querySelectorAll('[data-setting]'))
      select.onchange = () => {
        const settings = {...r.settings}
        if (select.value) settings[select.dataset.setting] = select.value === 'true'
        else delete settings[select.dataset.setting]
        if (Object.keys(settings).length) r.settings = settings
        else delete r.settings
        changed()
        renderFields()
      }
  }

  function binaryEditor(r) {
    const root = ctx.$('#binary')
    const [file] = r.file?.files ?? []
    root.innerHTML = html`<div class="part"><label class="pick"><input type="file" aria-label="${t('Elegir archivo')}"><span class="clip">${file ? file.name + ' · ' + formatBytes(file.size) : r.file?.src ? t('Elegir · {file}', {file: r.file.src}) : t('Elegir archivo…')}</span></label>
      ${r.file?.src ? button('removeFile', 'trash', t('Quitar archivo')) : ''}</div>
      <p class="muted">${isLive(r) ? t('Se envía el contenido del archivo como un mensaje binario, hasta 8 MiB. Con la solicitud solo se guarda su nombre.') : t('Se envía el contenido del archivo sin cambios, hasta 25 MiB. Con la solicitud solo se guarda su nombre. Para indicar otro tipo añade la cabecera Content-Type.')}</p>`
    const choose = value => {
      if (value) r.file = value
      else delete r.file
      changed()
      renderFields()
      binaryEditor(r)
    }
    root.querySelector('input').onchange = e => {
      const [selected] = e.target.files
      if (selected) choose(binaryFile(selected.name, [selected]))
    }
    const remove = root.querySelector('button')
    if (remove) remove.onclick = () => choose()
  }

  function multipartEditor(r) {
    function draw() {
      const root = ctx.$('#parts')
      root.replaceChildren()
      for (const p of r.parts) {
        const row = document.createElement('div')
        row.className = 'part'
        const filenames = p.files.map(f => f.name).join(', ')
        row.innerHTML = html`<input type="checkbox" aria-label="${t('Activar campo')}" ${p.enabled ? 'checked' : ''}>
          ${variableField(html`<input placeholder="${t('Clave')}" aria-label="${t('Clave del campo')}" value="${p.key}">`)}
          <select aria-label="${t('Tipo de campo')}">${option('text', t('Texto'), p.type)}${option('file', t('Archivo'), p.type)}</select>
          ${p.type === 'text' ? variableField(html`<input placeholder="${t('Valor')}" aria-label="${t('Valor del campo')}" value="${p.value}">`) : html`<label class="pick"><input type="file" multiple aria-label="${t('Adjuntar archivos')}"><span class="clip">${filenames || (p.src ? t('Elegir · {file}', {file: p.src}) : t('Elegir archivos…'))}</span></label>`}
          ${button('removePart', 'trash', t('Quitar campo'))}`
        const [enabled, key, value] = row.querySelectorAll('input')
        enabled.onchange = () => {
          p.enabled = enabled.checked
          changed()
        }
        key.oninput = () => {
          p.key = key.value
          changed()
        }
        row.querySelector('select').onchange = e => {
          Object.assign(p, part(p.key, e.target.value), {enabled: p.enabled})
          update()
        }
        if (p.type === 'text')
          value.oninput = () => {
            p.value = value.value
            changed()
          }
        else
          value.onchange = () => {
            p.files = [...value.files]
            p.src = p.files.length > 1 ? p.files.map(f => f.name) : (p.files[0]?.name ?? null)
            update()
          }
        row.querySelector('button').onclick = () => {
          r.parts.splice(r.parts.indexOf(p), 1)
          update()
        }
        root.append(row)
      }
      if (!r.parts.length)
        root.innerHTML = html`<p class="muted">${t('Añade campos de texto o selecciona uno o varios archivos.')}</p>`
    }
    function update() {
      changed()
      renderFields()
      draw()
    }
    function add(type) {
      r.parts.push(part('', type))
      update()
      ctx.$('#parts .part:last-child .varField input').focus()
    }
    ctx.$('#addText').onclick = () => add('text')
    ctx.$('#addFile').onclick = () => add('file')
    draw()
  }

  function scriptEditor(el) {
    const tab = ctx.active
    const c = collection(tab.group)
    const groups = scriptGroups(tab.r, c)
    const requestEvents = tab.r.events
    const phase = tab.phase ?? 'prerequest'
    const inherited = groups
      .slice(0, -1)
      .flatMap(g => g.events.filter(e => e.listen === phase && !e.disabled).map(e => '// ' + g.label + '\n' + e.code))
    const current = requestEvents.filter(e => e.listen === phase && !e.disabled)
    el.innerHTML = html`<div class="scriptBar">
      <select id="phase" aria-label="${t('Fase del script')}">${option('prerequest', t('Antes de enviar'), phase)}${option('test', t('Después de responder'), phase)}</select>
      <label><input type="checkbox" id="allow" ${tab.allowScripts ? 'checked' : ''}> ${t('Ejecutar scripts')}</label>
      <button id="example">${t('Ejemplo')}</button>
      <button id="asyncExample" title="${t('Insertar una consulta de ejemplo a la API de prueba con {{baseUrl}}')}">pm.sendRequest</button></div>
      ${!tab.allowScripts && !tab.runWithout ? html`<p class="notice">${t('Revisa ambas fases. Los scripts pueden leer y cambiar variables y enviar peticiones HTTP a otros destinos.')} <button id="skipScripts">${t('Omitir scripts')}</button></p>` : ''}
      ${
        c && (c.imported || tab.r.imported)
          ? html`<p class="scriptTrust">${c.trusted ? t('Scripts activados en toda la colección «{name}».', {name: c.name}) : t('Si confías en «{name}», actívalos una vez para todas sus solicitudes y para los flujos que crees con ellas.', {name: c.name})}
        <button id="trustScripts">${c.trusted ? t('Volver a pedir revisión') : t('Activar en toda la colección')}</button></p>`
          : ''
      }
      ${inherited.length ? html`<details><summary>${t('Ver scripts heredados ({n})', {n: inherited.length})}</summary><pre>${inherited.join('\n\n')}</pre></details>` : ''}
      <textarea spellcheck="false" id="script" aria-label="JavaScript" placeholder="${phase === 'test' ? 'pm.test(…)' : 'pm.variables.set(…)'}">${current.map(e => e.code).join('\n')}</textarea>`
    ctx.$('#phase').onchange = e => {
      tab.phase = e.target.value
      renderInputs()
    }
    ctx.$('#allow').onchange = e => {
      tab.allowScripts = e.target.checked
      tab.runWithout = !tab.allowScripts
      renderInputs()
    }
    if (ctx.$('#trustScripts'))
      ctx.$('#trustScripts').onclick = () => {
        c.trusted = !c.trusted
        for (const other of ctx.tabs.filter(o => o.group === c.id)) {
          other.allowScripts = c.trusted
          other.runWithout = false
        }
        ctx.persist()
        renderInputs()
      }
    if (ctx.$('#skipScripts'))
      ctx.$('#skipScripts').onclick = () => {
        tab.runWithout = true
        renderInputs()
      }
    ctx.$('#script').oninput = e => {
      tab.r.events = requestEvents.filter(s => s.listen !== phase || s.disabled)
      if (e.target.value.trim()) tab.r.events.push({listen: phase, code: e.target.value})
      changed()
      renderFields()
    }
    function appendExample(example) {
      const code = ctx.$('#script')
      code.value += (code.value ? '\n' : '') + example
      code.dispatchEvent(new Event('input'))
      code.focus()
      code.scrollTop = code.scrollHeight
    }
    ctx.$('#asyncExample').onclick = () => appendExample(asyncExamples[phase])
    ctx.$('#example').onclick = () =>
      appendExample(
        phase === 'test'
          ? 'pm.test("' +
              t('Respuesta exitosa') +
              '", () => {\n  pm.expect(pm.response.code).to.be.within(200, 299)\n})'
          : 'pm.variables.set("ahora", Date.now())\npm.request.headers.upsert({ key: "X-Fecha", value: "{{ahora}}" })'
      )
  }

  return {renderFields, renderInputs, grid}
}
