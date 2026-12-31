// Acciones de los botones con data-act de toda la interfaz de solicitudes.
import {agentsDialog} from './agents.js'
import {mockDialog, vaultDialog} from './tools.js'
import {allowCertificate, cookiesDialog, networkDialog} from './network.js'
import {newAuth} from './auth.js'
import {codeLanguages, generateCode} from './codegen.js'
import {isLive, prepare, sendDefaults, sendOptions} from './model.js'
import {fileExtension} from './response-view.js'
import {transcript} from './socket.js'
import {icon} from './icons.js'
import {html} from './html.js'
import {languageChoice, saveLanguageChoice, t} from './i18n.js'
import {shareWorkspace} from './workspace-dialog.js'

// Opciones del diálogo Importar: acción, icono, nombre y qué trae cada una.
const importChoices = [
  ['postman', 'folderOpen', 'Postman', t('Una colección o un entorno en JSON.')],
  ['openapi', 'braces', 'OpenAPI / Swagger', t('Desde una especificación JSON o YAML.')],
  ['pasteCurl', 'terminal', t('Pegar cURL'), t('Convierte un comando cURL en una solicitud.')],
  ['importFlow', 'flow', t('Flujo de CuyMan'), t('Abre como borrador un flujo compartido.')],
  ['openWorkspace', 'layers', t('Espacio de trabajo'), t('Colecciones, entornos y flujos en un archivo.')]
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
          notify(t('Colección creada. Revisa los parámetros antes de enviar.'))
        }
      }),
    openapi: () => actions.postman(),
    mock: calls =>
      mockDialog({
        calls: Array.isArray(calls) ? calls : undefined,
        executed: () => [...ctx.executed.values()],
        useEnvironment: ctx.useMockEnvironment,
        dialog: dialog,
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
        r.auth = newAuth()
        r.format = 'Ninguno'
        r.headers = []
        origin = new URL(prepare(r, variables(), db.timeout).url).origin
      } catch {}
      const type = ['none', 'inherit'].includes(tab.r.auth.type) ? 'bearer' : tab.r.auth.type
      vaultDialog({
        dialog: dialog,
        origin,
        notify: notify,
        auth: type,
        use: secret => {
          if (tab.r.auth.type !== type) tab.r.auth = newAuth(type)
          tab.r.auth.secret = secret
          changed()
          ctx.renderFields()
          ctx.renderInputs()
        }
      })
    },
    network: () => networkDialog({dialog, notify}).catch(e => notify(e.message)),
    cookies: () => cookiesDialog({dialog}).catch(e => notify(e.message)),
    allowCertificate: () => {
      const tab = ctx.active
      const host = tab.certificate
      ask(
        t('Permitir certificado'),
        t(
          'CuyMan dejará de comprobar quién responde en {host}. Alguien con acceso a la red podría leer o cambiar lo que envíes. Hazlo solo si conoces el servidor. Puedes deshacerlo en Red.',
          {host}
        ),
        () => {
          allowCertificate(host)
            .then(() => {
              tab.error = tab.certificate = null
              if (tab === ctx.active) ctx.renderResponse()
              notify(t('Certificado permitido. Vuelve a enviar la solicitud.'))
            })
            .catch(e => notify(e.message))
        }
      )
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
        t('Importar'),
        html`<div class="choices">${importChoices.map(
          ([act, name, title, detail]) =>
            html`<button type="button" class="choice" data-act="${act}" aria-label="${title}" aria-describedby="choice-${act}">${icon(name, 20)}<span><strong>${title}</strong><small id="choice-${act}">${detail}</small></span></button>`
        )}</div>`
      ),
    importFlow: () => ctx.flows.importFlow(),
    openWorkspace: () => actions.postman(),
    shareWorkspace: () =>
      shareWorkspace({db, dialog, download, notify, flows: ctx.flows}).catch(e => notify(e.message)),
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
      ctx.newRequest(id)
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
    runGroup: id => ctx.runCollection(collection(id)),
    flowGroup: id => {
      ctx.modal.close()
      ctx.flows.fromCollection(collection(id))
    },
    newFolder: id => ctx.newFolder(collection(id)),
    itemMenu: ctx.itemMenu,
    folderMenu: ctx.folderMenu,
    saveExample: ctx.saveExample,
    report: ctx.exportReport,
    mockResponse: () => actions.mock([ctx.active.result.call]),
    examples: ctx.examplesDialog,
    save: ctx.save,
    groupMenu: id => ctx.groupDialog(collection(id)),
    collection: () => ctx.groupDialog(),
    deleteGroup: id =>
      ask(
        t('Eliminar colección'),
        t(
          'Se eliminarán las solicitudes guardadas de «{name}». Las pestañas abiertas se conservarán como borradores.',
          {
            name: collection(id).name
          }
        ),
        () => {
          const c = collection(id)
          db.collections.splice(db.collections.indexOf(c), 1)
          ctx.detach(c.items.map(r => r.id))
        }
      ),
    code: () => {
      const {redirects} = sendOptions(ctx.active.r, sendDefaults(db))
      const source = {...input(), redirects}
      dialog(
        t('Código de la solicitud'),
        html`<label>${t('Lenguaje')}<select id="codeLanguage">${codeLanguages.map(
          ({id, name}) => html`<option value="${id}" ${db.codeLanguage === id ? 'selected' : ''}>${name}</option>`
        )}</select></label>
        <textarea id="preview" readonly spellcheck="false" wrap="off" aria-label="${t('Código de la solicitud')}"></textarea>
        <p>${t('El código incluye los valores resueltos y las credenciales de la solicitud.')} <span id="codeNote"></span></p>`,
        t('Copiar'),
        () => {
          copy(ctx.$('#preview').value)
        }
      )
      const show = () => {
        const {value} = ctx.$('#codeLanguage')
        const code = generateCode(value, source)
        ctx.$('#preview').value = code
        ctx.$('#codeNote').textContent = code.includes('$TOKEN')
          ? t('Define TOKEN en la terminal: CuyMan calcula ese token al enviar.')
          : ''
      }
      show()
      ctx.$('#codeLanguage').onchange = () => {
        db.codeLanguage = ctx.$('#codeLanguage').value
        persist()
        show()
      }
    },
    field: id => {
      ctx.active.field = ctx.field = id
      ctx.renderFields()
      ctx.renderInputs()
    },
    graphSchema: ctx.exploreSchema,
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
    download: () => {
      const {r, result, socket} = ctx.active
      if (isLive(r)) return download(t('mensajes') + '.json', transcript(socket))
      download(
        t('respuesta') + '.' + fileExtension(result),
        result.bytes ?? result.text, // Mientras llegan eventos solo está el texto.
        'application/octet-stream'
      )
    },
    sendMessage: ctx.sendMessage,
    endMessages: ctx.endMessages,
    applySubs: ctx.applySubs,
    clearMessages: () => ctx.active.socket.log.clear(),
    findResponse: ctx.openSearch,
    closeSearch: ctx.closeSearch,
    nextMatch: () => ctx.showMatch(1),
    previousMatch: () => ctx.showMatch(-1),
    responseTab: id => {
      ctx.responseView = id
      ctx.renderResponse()
    },
    keys: () =>
      dialog(
        t('Atajos de teclado'),
        html`<p>${t('Usa ⌘ en Mac o Ctrl en Windows y Linux.')}</p>${[
          [t('Enviar o cancelar'), 'Enter'],
          [t('Guardar solicitud'), 'S'],
          [t('Buscar solicitudes'), 'K'],
          [t('Buscar en la respuesta'), 'F'],
          [t('Nueva solicitud'), 'O']
        ].map(([name, k]) => html`<div class="shortcut">${name}<kbd>⌘ + ${k}</kbd></div>`)}`
      ),
    settings: () => {
      dialog(
        t('Preferencias'),
        html`<label>${t('Idioma')}<select id="language">${[
          ['auto', t('Automático (idioma del sistema)')],
          ['es', 'Español'],
          ['en', 'English']
        ].map(
          ([value, name]) =>
            html`<option value="${value}" ${languageChoice() === value ? 'selected' : ''}>${name}</option>`
        )}</select></label>
      <label>${t('Tiempo de espera en segundos')}<input id="timeout" type="number" min="1" max="120" required value="${db.timeout}"></label>
      <label class="updateChoice"><input type="checkbox" id="redirects" ${sendDefaults(db).redirects ? 'checked' : ''}>${t('Seguir redirecciones')}</label>
      <label class="updateChoice"><input type="checkbox" id="useCookies" ${sendDefaults(db).cookies ? 'checked' : ''}>${t('Guardar y enviar cookies durante la sesión')}</label>
      ${
        ctx.nativeUpdates
          ? html`<label class="updateChoice"><input type="checkbox" id="autoUpdates" disabled>${t('Buscar actualizaciones al abrir CuyMan')}</label>
      <p>${t('Cuando haya una versión nueva, podrás instalarla y reiniciar desde aquí.')}</p>`
          : ''
      }
      <button type="button" class="outline" data-act="updates">${t('Buscar actualizaciones')}</button><p id="updateResult" role="status"></p>
      <p>${t('CuyMan {version} · Código abierto bajo licencia MIT. Las colecciones y entornos se guardan en este navegador. El historial se borra al recargar.', {version: '0.40.0'})}</p>`,
        t('Guardar'),
        () => {
          db.timeout = ctx.$('#timeout').valueAsNumber
          db.redirects = ctx.$('#redirects').checked
          db.cookies = ctx.$('#useCookies').checked
          ctx.renderInputs()
          const toggle = ctx.$('#autoUpdates')
          if (toggle && !toggle.disabled)
            ctx.nativeUpdates
              .postMessage(toggle.checked ? 'enable' : 'disable')
              .catch(() => notify(t('No se guardó la preferencia de actualizaciones.')))
          persist()
          const choice = ctx.$('#language').value
          if (choice !== languageChoice()) {
            saveLanguageChoice(choice)
            location.reload()
          }
        }
      )
      ctx.loadUpdatePreference()
    }
  }

  return {actions}
}
