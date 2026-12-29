// Diálogos para compartir e importar un espacio de trabajo.
import {html} from './html.js'
import {activeScripts} from './runner.js'
import {t} from './i18n.js'
import {exportWorkspace, mergeWorkspace, readWorkspace, relinkFlow} from './workspace.js'

const $ = s => document.querySelector(s)
const maxSize = 20 * 1024 * 1024
const kinds = {
  collections: [
    t('Colecciones'),
    c => t(c.items.length === 1 ? '{n} solicitud' : '{n} solicitudes', {n: c.items.length})
  ],
  envs: [t('Entornos'), e => t(e.vars.length === 1 ? '{n} variable' : '{n} variables', {n: e.vars.length})],
  flows: [t('Flujos'), () => '']
}
// Una lista con casillas por tipo. `data` es {collections, envs, flows}.
const picker = data =>
  html`<div class="specList pickList" id="wsList">${Object.entries(kinds)
    .filter(([kind]) => data[kind].length)
    .map(
      ([kind, [title, detail]]) =>
        html`<fieldset><legend><strong>${title}</strong></legend>${data[kind].map(
          (item, i) =>
            html`<label class="toolCheck"><input type="checkbox" data-kind="${kind}" data-index="${i}" checked><span class="grow">${item.name}</span><small>${detail(item)}</small></label>`
        )}</fieldset>`
    )}</div>`
const chosen = kind =>
  new Set([...document.querySelectorAll(`#wsList [data-kind=${kind}]:checked`)].map(el => Number(el.dataset.index)))
// Conserva las posiciones: los enlaces de los flujos dependen de ellas.
const keep = (list, kind) => list.map((item, i) => (chosen(kind).has(i) ? item : undefined))
const required = () => {
  if (!document.querySelector('#wsList input:checked')) throw new Error(t('Elige al menos un elemento.'))
}

export async function shareWorkspace({db, dialog, download, flows, notify}) {
  const {rows: saved, failed} = await flows.shareable()
  const globals = db.globals ?? []
  const data = {collections: db.collections, envs: db.envs, flows: saved.map(row => row.flow)}
  dialog(
    t('Compartir espacio de trabajo'),
    html`<div class="toolStack" id="wsBox">
      <label>${t('Nombre')}<input id="wsName" required maxlength="80" value="${t('Espacio de trabajo')}"></label>
      ${picker(data)}
      ${globals.length ? html`<label class="toolCheck"><input type="checkbox" id="wsGlobals" checked>${t('Variables globales')} · ${globals.length}</label>` : ''}
      <label class="toolCheck"><input type="checkbox" id="wsSecrets">${t('Incluir tokens y contraseñas de variables y solicitudes')}</label>
      <p id="wsHidden" role="status"></p>
      ${failed.length ? html`<p class="notice">${t('No se pueden compartir estos flujos: {list}', {list: failed.join(', ')})}</p>` : ''}
      <p>${t('Se comparten los datos guardados, sin historial ni respuestas de los flujos. Revisa las direcciones, los cuerpos, los scripts y los comandos Bash: pueden contener datos privados.')}</p></div>`,
    t('Descargar archivo'),
    () => {
      required()
      const name = $('#wsName').value.trim() || t('Espacio de trabajo')
      const text = JSON.stringify({...build().document, name}, null, 2)
      if (new Blob([text]).size > maxSize)
        throw new Error(t('El espacio de trabajo supera 20 MiB. Comparte menos elementos.'))
      download(name + '.cuyman.json', text)
      setTimeout(() => notify(t('Archivo listo. La otra persona lo abre con Importar → Espacio de trabajo.')), 0)
    }
  )
  function build() {
    return exportWorkspace({
      name: '',
      collections: db.collections.filter((_, i) => chosen('collections').has(i)),
      envs: db.envs.filter((_, i) => chosen('envs').has(i)),
      flows: saved.filter((_, i) => chosen('flows').has(i)),
      globals: $('#wsGlobals')?.checked ? globals : [],
      secrets: $('#wsSecrets').checked
    })
  }
  function describe() {
    const {hidden} = build()
    const shown = hidden.slice(0, 8).join(', ')
    $('#wsHidden').className = $('#wsSecrets').checked ? 'notice' : 'muted'
    $('#wsHidden').textContent = $('#wsSecrets').checked
      ? t('El archivo llevará tus credenciales en texto plano. Envíalo solo por un canal seguro.')
      : hidden.length
        ? t('Valores que no viajan: {list}', {list: shown + (hidden.length > 8 ? ' +' + (hidden.length - 8) : '')})
        : t('No se encontraron tokens ni contraseñas en variables, cabeceras, parámetros o cuerpos.')
  }
  $('#wsBox').onchange = describe
  describe()
}

export function importWorkspace(document, {db, dialog, flows, notify, persist, render}) {
  const data = readWorkspace(document)
  const scripts = data.collections.reduce((sum, c) => sum + c.items.filter(r => activeScripts(r, c).length).length, 0)
  const commands = data.flows.flatMap(({name, document: {flow}}) =>
    (Array.isArray(flow.nodes) ? flow.nodes : [])
      .filter(n => n?.type === 'bash')
      .map(n => ({name, step: n.name, command: n.command}))
  )
  dialog(
    t('Importar espacio de trabajo'),
    html`<div class="toolStack"><strong>${data.name}</strong>${picker(data)}
      ${data.globals.length ? html`<label class="toolCheck"><input type="checkbox" id="wsGlobals" checked>${t('Variables globales que aún no tienes')} · ${data.globals.length}</label>` : ''}
      ${scripts ? html`<p class="notice">${t(scripts === 1 ? '{n} solicitud tiene scripts. Llegan desactivados hasta que los revises.' : '{n} solicitudes tienen scripts. Llegan desactivados hasta que los revises.', {n: scripts})}</p>` : ''}
      ${commands.length ? html`<details class="sharedCommands" open><summary>${t('Revisa los comandos Bash antes de ejecutar')}</summary>${commands.map(row => html`<pre class="wfPreview">${row.name} · ${row.step}\n${row.command}</pre>`)}</details>` : ''}
      <p>${t('Se añade a lo que ya tienes, sin sustituir nada. Los flujos llegan sin horario y nada se ejecuta al importar.')}</p></div>`,
    t('Importar'),
    () => {
      required()
      const picked = {collections: keep(data.collections, 'collections'), envs: keep(data.envs, 'envs')}
      const steps = data.flows.filter((_, i) => chosen('flows').has(i))
      const before = {collections: [...db.collections], envs: [...db.envs], globals: structuredClone(db.globals ?? [])}
      mergeWorkspace(db, {
        collections: picked.collections.filter(Boolean),
        envs: picked.envs.filter(Boolean),
        globals: $('#wsGlobals')?.checked ? data.globals : []
      })
      if (!persist()) {
        Object.assign(db, before)
        return false
      }
      render()
      setTimeout(() => finish(steps, picked), 0)
    }
  )
  async function finish(steps, picked) {
    const failed = []
    for (const step of steps)
      try {
        await flows.adopt(step.document, draft => relinkFlow(draft, step, picked, db))
      } catch (e) {
        failed.push(step.name + ' · ' + e.message)
      }
    const env = picked.envs.find(Boolean)
    notify(
      [
        failed.length
          ? t('Espacio importado, salvo estos flujos: {list}', {list: failed.join(', ')})
          : t('Espacio de trabajo importado.'),
        env ? t('Elige el entorno «{name}» arriba y completa los valores vacíos.', {name: env.name}) : ''
      ]
        .filter(Boolean)
        .join(' ')
    )
  }
}
