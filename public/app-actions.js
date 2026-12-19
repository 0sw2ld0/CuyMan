// Acciones de los botones con data-act de toda la interfaz de solicitudes.
import {agentsDialog} from './agents.js'
import {mockDialog, vaultDialog} from './tools.js'
import {prepare, request, uid, curl} from './model.js'
import {icon} from './icons.js'
import {html} from './html.js'

// Opciones del diálogo Importar: acción, icono, nombre y qué trae cada una.
const importChoices = [
  ['postman', 'folderOpen', 'Postman', 'Una colección o un entorno en JSON.'],
  ['openapi', 'braces', 'OpenAPI / Swagger', 'Desde una especificación JSON o YAML.'],
  ['pasteCurl', 'terminal', 'Pegar cURL', 'Convierte un comando cURL en una solicitud.'],
  ['importFlow', 'flow', 'Flujo de CuyMan', 'Abre como borrador un flujo compartido.']
]

export function appActions(ctx) {
  const {
    ask,
    changed,
    closeTab,
    collection,
    compareActive,
    copy,
    db,
    dialog,
    download,
    esc,
    input,
    modal,
    notify,
    openTab,
    pasteCurl,
    persist,
    renderTree,
    skin,
    tabs,
    testRequest,
    unpack,
    variables
  } = ctx
  const actions = {
    testing: testRequest,
    agents: () =>
      agentsDialog({
        db: db,
        dialog: dialog,
        esc: esc,
        notify: notify,
        flows: ctx.flows,
        active: ctx.active,
        accept(c) {
          db.collections.push(c)
          if (!persist()) {
            db.collections.pop()
            return
          }
          modal.close()
          ctx.$('#showHttp').click()
          ctx.side = 'Colecciones'
          ctx.$('#filter').value = ''
          openTab(c.items[0], c.id)
          notify('Colección creada. Revisa los parámetros antes de enviar.')
        }
      }),
    openapi: () => actions.postman(),
    mock: () =>
      mockDialog({
        dialog: dialog,
        notify: notify,
        copy: copy,
        unpack: unpack,
        openFlow: ctx.flows.mockFlow,
        use: r => {
          ctx.$('#showHttp').click()
          openTab(r)
        }
      }).catch(e => notify(e.message)),
    compare: compareActive,
    vault: () => {
      const tab = ctx.active
      let origin = ''
      try {
        const r = structuredClone(tab.r)
        r.auth.type = 'none'
        r.format = 'Ninguno'
        r.headers = []
        origin = new URL(prepare(r, variables(), db.timeout).url).origin
      } catch {}
      vaultDialog({
        dialog: dialog,
        origin,
        notify: notify,
        auth: tab.r.auth.type,
        use: secret => {
          if (tab.r.auth.type === 'none') tab.r.auth.type = 'bearer'
          tab.r.auth.secret = secret
          changed()
          ctx.renderFields()
          ctx.renderInputs()
        }
      })
    },
    vscode: ctx.vscodeDialog,
    dismiss: () => modal.close(),
    theme: () => {
      db.dark = !db.dark
      skin()
      persist()
    },
    sidebar: () => ctx.$('#work').classList.toggle('toggle'),
    pasteCurl: () => pasteCurl(),
    updates: ctx.checkUpdates,
    import: () =>
      dialog(
        'Importar',
        html`<div class="choices">${importChoices.map(
          ([act, name, title, detail]) =>
            html`<button type="button" class="choice" data-act="${act}" aria-label="${title}" aria-describedby="choice-${act}">${icon(name, 20)}<span><strong>${title}</strong><small id="choice-${act}">${detail}</small></span></button>`
        )}</div>`
      ),
    importFlow: () => ctx.flows.importFlow(),
    postman: () => {
      modal.close()
      ctx.$('#file').click()
    },
    export: id => (!id && !ctx.$('#flows').hidden ? ctx.flows.share() : ctx.exporter(id)),
    env: ctx.editEnv,
    side: id => {
      ctx.side = id
      renderTree()
    },
    clear: () => {
      ctx.history.length = 0
      renderTree()
    },
    fold: id => {
      ctx.folded.has(id) ? ctx.folded.delete(id) : ctx.folded.add(id)
      renderTree()
    },
    new: id => {
      modal.close()
      openTab(request(), id || '')
    },
    open: id => {
      const c = db.collections.find(c => c.items.some(r => r.id === id))
      openTab(
        c.items.find(r => r.id === id),
        c.id
      )
    },
    reopen: id => openTab(ctx.history.find(r => r.id === id)),
    close: closeTab,
    tab: id => openTab(tabs.find(t => t.id === id).r),
    save: ctx.save,
    groupMenu: id => ctx.groupDialog(collection(id)),
    collection: () => ctx.groupDialog(),
    deleteGroup: id =>
      ask(
        'Eliminar colección',
        'Se eliminarán las solicitudes guardadas de «' +
          collection(id).name +
          '». Las pestañas abiertas se conservarán como borradores.',
        () => {
          const c = collection(id)
          db.collections.splice(db.collections.indexOf(c), 1)
          ctx.detach(c.items.map(r => r.id))
        }
      ),
    itemMenu: id => {
      const c = db.collections.find(c => c.items.some(r => r.id === id))
      const r = c.items.find(r => r.id === id)
      dialog(
        r.name,
        html`<div class="menu"><button type="button" data-act="duplicate">${icon('copy')}Duplicar</button>
        <button type="button" class="danger" data-act="deleteItem">${icon('trash')}Eliminar solicitud</button></div>`
      )
      ctx.$('[data-act=duplicate]').onclick = () => {
        modal.close()
        openTab({...r, id: uid(), name: r.name + ' (copia)'}, c.id)
        changed()
      }
      ctx.$('[data-act=deleteItem]').onclick = () =>
        ask('Eliminar solicitud', 'Se eliminará «' + r.name + '» de la colección.', () => {
          c.items.splice(c.items.indexOf(r), 1)
          ctx.detach([id])
        })
    },
    code: () => {
      const command = curl(input())
      dialog(
        'Código cURL',
        html`<textarea id="preview" readonly>${command}</textarea><p>El comando incluye los valores resueltos y las credenciales de la solicitud.</p>`,
        'Copiar',
        () => {
          copy(command)
        }
      )
    },
    field: id => {
      ctx.active.field = ctx.field = id
      ctx.renderFields()
      ctx.renderInputs()
    },
    pretty: () => {
      ctx.active.r.body = JSON.stringify(JSON.parse(ctx.active.r.body), null, 2)
      changed()
      ctx.renderInputs()
    },
    expand: () => {
      ctx.$('main').classList.toggle('expanded')
      ctx.renderResponse()
    },
    wrap: () => {
      ctx.wrap = !ctx.wrap
      ctx.$('#result').classList.toggle('wrap', ctx.wrap)
    },
    copy: () => copy(ctx.active.result.text),
    download: () =>
      download(
        'respuesta.' + (ctx.active.result.json ? 'json' : 'txt'),
        ctx.active.result.bytes,
        'application/octet-stream'
      ),
    responseTab: id => {
      ctx.responseView = id
      ctx.renderResponse()
    },
    keys: () =>
      dialog(
        'Atajos de teclado',
        html`<p>Usa ⌘ en Mac o Ctrl en Windows y Linux.</p>${[
          ['Enviar o cancelar', 'Enter'],
          ['Guardar solicitud', 'S'],
          ['Buscar solicitudes', 'K'],
          ['Nueva solicitud', 'O']
        ].map(([name, k]) => html`<div class="shortcut">${name}<kbd>⌘ + ${k}</kbd></div>`)}`
      ),
    settings: () => {
      dialog(
        'Preferencias',
        html`<label>Tiempo de espera en segundos<input id="timeout" type="number" min="1" max="120" required value="${db.timeout}"></label>
      ${
        ctx.nativeUpdates
          ? html`<label class="updateChoice"><input type="checkbox" id="autoUpdates" disabled>Buscar actualizaciones al abrir CuyMan</label>
      <p>Cuando haya una versión nueva, podrás instalarla y reiniciar desde aquí.</p>`
          : ''
      }
      <button type="button" class="outline" data-act="updates">Buscar actualizaciones</button><p id="updateResult" role="status"></p>
      <p>CuyMan 0.28.0 · Código abierto bajo licencia MIT. Las colecciones y entornos se guardan en este navegador. El historial se borra al recargar.</p>`,
        'Guardar',
        () => {
          db.timeout = ctx.$('#timeout').valueAsNumber
          const toggle = ctx.$('#autoUpdates')
          if (toggle && !toggle.disabled)
            ctx.nativeUpdates
              .postMessage(toggle.checked ? 'enable' : 'disable')
              .catch(() => notify('No se guardó la preferencia de actualizaciones.'))
          persist()
        }
      )
      ctx.loadUpdatePreference()
    }
  }

  return {actions}
}
