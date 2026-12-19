// Guardar solicitudes, colecciones y entornos, y exportarlos.
import {storable, uid, exportCollection, exportEnv} from './model.js'
import {icon} from './icons.js'
import {html} from './html.js'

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
      'Guardar solicitud',
      html`<label>Nombre<input id="name" required value="${r.name}"></label>
      <label>Colección<select id="group">${picker(db.collections, ctx.active.group)}<option value="">+ Nueva colección</option></select></label>
      <input id="newGroup" placeholder="Nombre de colección">
      <p>Se guarda en este navegador, en texto plano. Evita incluir secretos en la URL, las cabeceras o el cuerpo.</p>`,
      'Guardar',
      () => {
        let c = collection(ctx.$('#group').value)
        if (!ctx.$('#name').value.trim() || !r.url.trim()) throw new Error('Completa el nombre y la URL.')
        if (!c) {
          const name = ctx.$('#newGroup').value.trim()
          if (!name) throw new Error('Indica el nombre de la colección.')
          c = {id: uid(), name, items: []}
          db.collections.push(c)
        }
        const oldId = r.id
        if (ctx.active.group && ctx.active.group !== c.id) {
          r.id = uid()
          r.folders = []
          delete r.folderKeys
          delete r.postmanId
        }
        r.name = ctx.$('#name').value.trim()
        const i = c.items.findIndex(item => item.id === r.id)
        c.items[i < 0 ? c.items.length : i] = storable(r)
        ctx.active.group = c.id
        ctx.active.dirty = !persist()
        if (!ctx.active.dirty) requests.remove(oldId)
        ctx.folded.delete(c.id)
        ctx.side = 'Colecciones'
        ctx.$('#filter').value = ''
        render()
        if (!ctx.active.dirty) setTimeout(() => notify('Solicitud guardada'), 0)
        else return false
      }
    )
    ctx.$('#group').onchange = () => {
      ctx.$('#newGroup').hidden = !!ctx.$('#group').value
    }
    ctx.$('#group').onchange()
    ctx.$('#name').select()
  }

  function groupDialog(c) {
    dialog(
      c ? 'Editar colección' : 'Nueva colección',
      html`<label>Nombre<input id="name" required value="${c?.name}"></label>
      <p>Variables de colección</p><div id="vars"></div>
      ${
        c
          ? html`<div class="menu"><button type="button" data-act="new" data-id="${c.id}">${icon('plus')}Nueva solicitud</button>
        <button type="button" data-act="export" data-id="${c.id}">${icon('upload')}Exportar a Postman</button>
        <button type="button" class="danger" data-act="deleteGroup" data-id="${c.id}">${icon('trash')}Eliminar</button></div>`
          : ''
      }`,
      'Guardar',
      () => {
        const name = ctx.$('#name').value.trim()
        if (!name) throw new Error('Escribe un nombre.')
        if (c) Object.assign(c, {name, vars})
        else db.collections.push({id: uid(), name, items: [], vars})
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
    ctx.$('#name').select()
  }

  function editEnv() {
    const envs = structuredClone(db.envs)
    let id = db.envId
    dialog(
      'Gestionar entornos',
      html`<div class="envTools"><select id="chooseEnv" aria-label="Editar entorno"></select>${button('addEnv', 'plus', 'Nuevo entorno')}${button('delEnv', 'trash', 'Eliminar entorno')}</div>
      <label>Nombre<input id="envName" required></label><div id="vars"></div>
      <p>Usa {{variable}} en la solicitud. El entorno tiene prioridad sobre la colección. Los valores se guardan sin cifrar en este navegador.</p>`,
      'Guardar y activar',
      () => {
        if (envs.some(e => !e.name.trim())) throw new Error('Completa los nombres de los entornos.')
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
        ['Variable', 'Valor']
      )
      ctx.$('[data-act=delEnv]').disabled = envs.length < 2
    }
    ctx.$('#chooseEnv').onchange = e => {
      id = e.target.value
      refresh()
    }
    ctx.$('[data-act=addEnv]').onclick = () => {
      id = uid()
      envs.push({id, name: 'Nuevo entorno', vars: []})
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
      'Exportar a Postman',
      html`<label>Archivo JSON<select id="package">
      <optgroup label="Colecciones v2.1">${picker(db.collections, id || ctx.active.group)}</optgroup>
      <optgroup label="Entornos">${picker(db.envs, '')}</optgroup></select></label>
      <p>Se exportan los datos guardados. Revisa las variables, cabeceras y cuerpos antes de compartir el archivo. Los entornos se descargan por separado.</p>
      <textarea readonly id="preview" aria-label="Vista previa del JSON"></textarea>`,
      'Descargar JSON',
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

  return {editEnv, save, exporter, groupDialog, detach}
}
