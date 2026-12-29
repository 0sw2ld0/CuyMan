// Guardar solicitudes, colecciones y entornos, y exportarlos.
import {newAuth} from './auth.js'
import {storable, uid, exportCollection, exportEnv, responseExample} from './model.js'
import {arrange, folderList, parentOf, place} from './tree.js'
import {icon} from './icons.js'
import {html} from './html.js'
import {t} from './i18n.js'

export function requestLibrary(ctx) {
  const {
    button,
    collection,
    db,
    dialog,
    download,
    notify,
    paintUrl,
    persist,
    picker,
    render,
    renderEnv,
    requests,
    saveDraft,
    tabs
  } = ctx
  function save() {
    const r = ctx.active.r
    dialog(
      t('Guardar solicitud'),
      html`<label>${t('Nombre')}<input id="name" required value="${r.name}"></label>
      <label>${t('Colección')}<select id="group">${picker(db.collections, ctx.active.group)}<option value="">${t('+ Nueva colección')}</option></select></label>
      <input id="newGroup" placeholder="${t('Nombre de colección')}">
      <label id="folderChoice">${t('Carpeta')}<select id="folder"></select></label>
      <p>${t('Se guarda en este navegador, en texto plano. Evita incluir secretos en la URL, las cabeceras o el cuerpo.')}</p>`,
      t('Guardar'),
      () => {
        let c = collection(ctx.$('#group').value)
        if (!ctx.$('#name').value.trim() || !r.url.trim()) throw new Error(t('Completa el nombre y la URL.'))
        if (!c) {
          const name = ctx.$('#newGroup').value.trim()
          if (!name) throw new Error(t('Indica el nombre de la colección.'))
          c = {id: uid(), name, items: []}
          db.collections.push(c)
        }
        const oldId = r.id
        const {examples} = collection(ctx.active.group)?.items.find(item => item.id === oldId) ?? {}
        if (ctx.active.group && ctx.active.group !== c.id) {
          r.id = uid()
          delete r.postmanId
        }
        r.name = ctx.$('#name').value.trim()
        const parent = ctx.$('#folder').value
        const i = c.items.findIndex(item => item.id === r.id)
        // Al guardar encima conserva su sitio, salvo que se elija otra carpeta.
        const item = {...storable(r), ...(i < 0 ? {folders: [], folderKeys: []} : {}), ...(examples ? {examples} : {})}
        c.items[i < 0 ? c.items.length : i] = item
        if (i < 0 || parentOf(c, r.id) !== parent) place(c, r.id, {parent})
        else arrange(c)
        Object.assign(r, {folders: item.folders, folderKeys: item.folderKeys})
        ctx.active.group = c.id
        ctx.active.dirty = !persist()
        if (!ctx.active.dirty) requests.remove(oldId)
        ctx.folded.delete(c.id)
        ctx.side = 'Colecciones'
        ctx.$('#filter').value = ''
        render()
        if (!ctx.active.dirty) setTimeout(() => notify(t('Solicitud guardada')), 0)
        else return false
      }
    )
    ctx.$('#group').onchange = () => {
      const c = collection(ctx.$('#group').value)
      ctx.$('#newGroup').hidden = !!c
      const folders = c ? folderList(c) : []
      ctx.$('#folderChoice').hidden = !folders.length
      const current = c?.id === ctx.active.group ? r.folderKeys?.at(-1) : ''
      ctx.$('#folder').innerHTML =
        html`<option value="">${t('Ninguna')}</option>${folders.map(f => html`<option value="${f.key}" ${f.key === current ? 'selected' : ''}>${f.path}</option>`)}`
    }
    ctx.$('#group').onchange()
    ctx.$('#name').select()
  }

  function groupDialog(c) {
    const auth = structuredClone(c?.auth ?? newAuth())
    const without = (c?.items ?? []).filter(r => r.auth.type === 'none')
    dialog(
      c ? t('Editar colección') : t('Nueva colección'),
      html`<label>${t('Nombre')}<input id="name" required value="${c?.name}"></label>
      ${
        c
          ? html`<div class="menu"><button type="button" data-act="new" data-id="${c.id}">${icon('plus')}${t('Nueva solicitud')}</button>
        <button type="button" data-act="newFolder" data-id="${c.id}">${icon('folder')}${t('Nueva carpeta')}</button>
        <button type="button" data-act="runGroup" data-id="${c.id}">${icon('play')}${t('Ejecutar')}</button>
        <button type="button" data-act="flowGroup" data-id="${c.id}">${icon('flow')}${t('Crear flujo')}</button>
        <button type="button" data-act="export" data-id="${c.id}">${icon('upload')}${t('Exportar a Postman')}</button>
        <button type="button" class="danger" data-act="deleteGroup" data-id="${c.id}">${icon('trash')}${t('Eliminar')}</button></div>`
          : ''
      }
      <div><strong>${t('Autorización')}</strong><div id="groupAuth"></div>
      <label class="updateChoice" id="applyAuth"><input type="checkbox">${t(without.length === 1 ? 'Usarla también en {n} solicitud que hoy no tiene autorización' : 'Usarla también en {n} solicitudes que hoy no tienen autorización', {n: without.length})}</label></div>
      <div><strong>${t('Variables de colección')}</strong><div id="vars"></div></div>`,
      t('Guardar'),
      () => {
        const name = ctx.$('#name').value.trim()
        if (!name) throw new Error(t('Escribe un nombre.'))
        if (c) Object.assign(c, {name, vars, auth})
        else db.collections.push({id: uid(), name, items: [], vars, auth})
        if (!ctx.$('#applyAuth').hidden && ctx.$('#applyAuth input').checked) {
          const ids = new Set(without.map(r => r.id))
          for (const r of [...without, ...tabs.map(tab => tab.r)]) if (ids.has(r.id)) r.auth = newAuth('inherit')
        }
        ctx.side = 'Colecciones'
        ctx.$('#filter').value = ''
        persist()
        render()
      }
    )
    let vars = structuredClone(c?.vars ?? [])
    ctx.grid(ctx.$('#vars'), vars.slice(), value => {
      vars = value
    })
    const offer = () => {
      ctx.$('#applyAuth').hidden = !without.length || auth.type === 'none'
    }
    ctx.groupAuth(ctx.$('#groupAuth'), c ?? {vars: []}, auth, undefined, offer)
    offer()
    ctx.$('#name').select()
  }

  // Los ejemplos se guardan con la solicitud de la colección, no en el borrador de la pestaña.
  const savedItem = tab => collection(tab.group)?.items.find(r => r.id === tab.r.id)
  function saveExample() {
    const tab = ctx.active
    const item = savedItem(tab)
    const {result} = tab
    if (!item) return notify(t('Guarda la solicitud antes de añadirle un ejemplo.'))
    if (result.undecoded || !result.isText) return notify(t('Solo se guardan como ejemplo las respuestas de texto.'))
    if (result.size > 200 * 1024) return notify(t('El ejemplo supera 200 KB.'))
    dialog(
      t('Guardar como ejemplo'),
      html`<label>${t('Nombre')}<input id="exampleName" required value="${[result.status, result.reason].filter(Boolean).join(' ')}"></label>
      <p>${t('Se guarda la respuesta con la solicitud «{name}», en texto plano, y se exporta a Postman. Revisa que no tenga datos sensibles.', {name: item.name})}</p>`,
      t('Guardar'),
      () => {
        const name = ctx.$('#exampleName').value.trim()
        if (!name) throw new Error(t('Escribe un nombre.'))
        ;(item.examples ??= []).push(responseExample(name, tab.r, result))
        if (!persist()) {
          item.examples.pop()
          return false
        }
        ctx.renderResponse()
        setTimeout(() => notify(t('Ejemplo guardado')), 0)
      }
    )
    ctx.$('#exampleName').select()
  }
  function examplesDialog() {
    const tab = ctx.active
    const {examples = []} = savedItem(tab) ?? {}
    dialog(
      t('Ejemplos de respuesta'),
      html`<div class="toolStack"><div class="specList">${examples.map(
        (e, i) => html`<div class="secretRow"><div><strong>${e.name}</strong><small>HTTP ${e.code}</small></div>
        <button type="button" class="outline" data-example="${i}">${t('Ver')}</button>
        <button type="button" class="danger" data-drop="${i}" aria-label="${t('Eliminar {name}', {name: e.name})}">${t('Eliminar')}</button></div>`
      )}</div></div>`
    )
    for (const el of ctx.modal.querySelectorAll('[data-example]'))
      el.onclick = () => {
        ctx.modal.close()
        ctx.showExample(tab, examples[el.dataset.example])
      }
    for (const el of ctx.modal.querySelectorAll('[data-drop]'))
      el.onclick = () => {
        examples.splice(el.dataset.drop, 1)
        persist()
        ctx.renderResponse()
        if (examples.length) examplesDialog()
        else ctx.modal.close()
      }
  }

  function editEnv() {
    const envs = structuredClone(db.envs)
    let id = db.envId
    dialog(
      t('Gestionar entornos'),
      html`<div class="envTools"><select id="chooseEnv" aria-label="${t('Editar entorno')}"></select>${button('addEnv', 'plus', t('Nuevo entorno'))}${button('delEnv', 'trash', t('Eliminar entorno'))}</div>
      <label>${t('Nombre')}<input id="envName" required></label><div id="vars"></div>
      <p>${t('Usa {{variable}} en la solicitud. El entorno tiene prioridad sobre la colección. Los valores se guardan sin cifrar en este navegador.')}</p>`,
      t('Guardar y activar'),
      () => {
        if (envs.some(e => !e.name.trim())) throw new Error(t('Completa los nombres de los entornos.'))
        db.envs = envs
        db.envId = id
        persist()
        renderEnv()
        paintUrl()
      }
    )
    function refresh() {
      const e = envs.find(item => item.id === id)
      ctx.$('#chooseEnv').innerHTML = picker(envs, id)
      ctx.$('#envName').value = e.name
      ctx.$('#envName').oninput = event => {
        e.name = event.target.value
        ctx.$('#chooseEnv').innerHTML = picker(envs, id)
      }
      ctx.grid(
        ctx.$('#vars'),
        e.vars.slice(),
        rows => {
          e.vars = rows
        },
        ['Variable', t('Valor')]
      )
      ctx.$('[data-act=delEnv]').disabled = envs.length < 2
    }
    ctx.$('#chooseEnv').onchange = e => {
      id = e.target.value
      refresh()
    }
    ctx.$('[data-act=addEnv]').onclick = () => {
      id = uid()
      envs.push({id, name: t('Nuevo entorno'), vars: []})
      refresh()
      ctx.$('#envName').select()
    }
    ctx.$('[data-act=delEnv]').onclick = () => {
      envs.splice(
        envs.findIndex(e => e.id === id),
        1
      )
      id = envs[0].id
      refresh()
    }
    refresh()
  }

  function exporter(id) {
    const options = [...db.collections, ...db.envs]
    let name, json
    dialog(
      t('Exportar a Postman'),
      html`<button type="button" class="outline" data-act="shareWorkspace">${icon('layers')}${t('Compartir todo el espacio de trabajo')}</button>
      <label>${t('Archivo JSON')}<select id="package">
      <optgroup label="${t('Colecciones v2.1')}">${picker(db.collections, id || ctx.active.group)}</optgroup>
      <optgroup label="${t('Entornos')}">${picker(db.envs, '')}</optgroup></select></label>
      <p>${t('Se exportan los datos guardados. Revisa las variables, cabeceras y cuerpos antes de compartir el archivo. Los entornos se descargan por separado.')}</p>
      <textarea readonly id="preview" aria-label="${t('Vista previa del JSON')}"></textarea>`,
      t('Descargar JSON'),
      () => download(name, json)
    )
    ctx.$('#package').onchange = () => {
      const source = options.find(item => item.id === ctx.$('#package').value)
      name = source.name + (source.items ? '.postman_collection' : '.postman_environment') + '.json'
      json = JSON.stringify(source.items ? exportCollection(source) : exportEnv(source), null, 2)
      ctx.$('#preview').value = json
    }
    ctx.$('#package').onchange()
  }

  function detach(ids) {
    for (const t of tabs)
      if (ids.includes(t.r.id)) {
        t.group = ''
        t.dirty = true
        t.r.folders = []
        delete t.r.folderKeys
        delete t.r.postmanId
        saveDraft(t)
      }
    persist()
    render()
  }

  return {editEnv, save, saveExample, examplesDialog, savedItem, exporter, groupDialog, detach}
}
