// Panel lateral: colecciones, carpetas y solicitudes. Se ordenan arrastrando o desde el menú de cada una.
import {addFolder, folderList, outline, parentOf, place, removeFolder, renameFolder, step} from './tree.js'
import {authEditor} from './auth-editor.js'
import {authSource, authName, newAuth} from './auth.js'
import {expander, uid} from './model.js'
import {icon} from './icons.js'
import {html, joinHtml} from './html.js'
import {t} from './i18n.js'

export function collectionTree(ctx) {
  const {$, ask, button, changed, collection, db, dialog, modal, notify, persist, tabs} = ctx
  const verb = method => html`<span class="verb ${method}">${method}</span>`
  // Las claves de carpeta solo son únicas dentro de su colección.
  const foldId = (c, key) => c.id + '/' + key
  const ownerOf = id => db.collections.find(c => c.items.some(r => r.id === id))

  function renderTree() {
    const {side} = ctx
    $('#sideTabs').innerHTML = joinHtml(
      ['Colecciones', 'Historial'].map(
        (name, i) =>
          html`<button data-act="side" data-id="${name}" class="${side === name ? 'selected' : ''}">${icon(i ? 'history' : 'folder')}${t(name)}</button>`
      )
    )
    const filter = $('#filter').value.trim().toLowerCase()
    const has = (...texts) => texts.join(' ').toLowerCase().includes(filter)
    const matches = r => has(r.name, r.url, r.method, ...(r.folders ?? []))
    const row = (r, inHistory = false) =>
      html`<div class="row ${!inHistory && ctx.active.r.id === r.id ? 'current' : ''}" ${inHistory ? '' : html`draggable="true" data-node="${r.id}"`}>
        <button data-act="${inHistory ? 'reopen' : 'open'}" data-id="${r.id}" title="${r.name}">${verb(r.method)}<span class="clip">${r.name}</span></button>
        ${inHistory ? '' : button('itemMenu', 'more', t('Opciones de solicitud'), r.id)}</div>`
    // Cada nivel va dentro de su carpeta, así el sangrado sale del propio anidado.
    function level(c, nodes, whole) {
      return joinHtml(
        nodes.map(node => {
          if (node.r) return whole || matches(node.r) ? row(node.r) : ''
          const all = whole || (filter && has(node.name))
          const content = level(c, node.items, all)
          if (filter && !content && !all) return ''
          const id = foldId(c, node.key)
          const open = filter || !ctx.folded.has(id)
          return html`<div class="subfolder"><div class="folder" draggable="true" data-node="${node.key}">
            <button data-act="fold" data-id="${id}" title="${node.name}" aria-expanded="${open ? 'true' : 'false'}">${icon(open ? 'down' : 'right', 14)}${icon(open ? 'folderOpen' : 'folder', 17)}<span class="clip">${node.name}</span></button>
            ${button('folderMenu', 'more', t('Opciones de carpeta'), id)}</div>
            ${open ? html`<div class="nested" data-parent="${node.key}">${content || html`<p class="muted">${t('Carpeta vacía')}</p>`}</div>` : ''}</div>`
        })
      )
    }
    const list =
      side === 'Historial'
        ? joinHtml(ctx.history.filter(matches).map(r => row(r, true)))
        : joinHtml(
            db.collections.map(c => {
              const content = level(c, outline(c), filter && c.name.toLowerCase().includes(filter))
              if (!content && filter) return ''
              const open = filter || !ctx.folded.has(c.id)
              return html`<div class="group" data-collection="${c.id}">
        <div class="folder"><button data-act="fold" data-id="${c.id}" aria-expanded="${open ? 'true' : 'false'}">${icon(open ? 'down' : 'right', 14)}${icon(open ? 'folderOpen' : 'folder', 18)}
        <span class="clip">${c.name}</span><small>${c.items.length}</small></button>${button('groupMenu', 'more', t('Opciones de colección'), c.id)}</div>
        ${open ? html`<div class="items" data-parent="">${content || html`<button class="muted" data-act="new" data-id="${c.id}">${t('+ Añadir solicitud')}</button>`}</div>` : ''}</div>`
            })
          )
    $('#tree').innerHTML =
      list ||
      html`<p class="muted">${filter ? t('Sin resultados') : side === 'Historial' ? t('Aquí verás las solicitudes enviadas en esta sesión.') : t('Crea o importa una colección.')}</p>`
    $('.asideFoot').innerHTML =
      side === 'Colecciones'
        ? html`<button data-act="collection">${icon('plus')}${t('Nueva colección')}</button>`
        : html`<button data-act="clear">${icon('trash')}${t('Limpiar historial')}</button>`
  }

  // Las pestañas abiertas tienen su propia copia de la solicitud: se actualiza en qué carpeta está.
  function refresh(c) {
    for (const tab of tabs) {
      const r = tab.group === c.id && c.items.find(item => item.id === tab.r.id)
      if (r) Object.assign(tab.r, {folders: r.folders, folderKeys: r.folderKeys})
    }
    persist()
    ctx.render()
  }

  // —— Arrastrar ——
  let dragged
  const clear = () => {
    for (const el of $('#tree').querySelectorAll('.dropBefore, .dropAfter, .dropInto'))
      el.classList.remove('dropBefore', 'dropAfter', 'dropInto')
  }
  // Dónde caería: encima o debajo de una fila, o dentro de una carpeta.
  function target(event) {
    const group = event.target.closest('.group')
    if (!dragged || group?.dataset.collection !== dragged.group) return
    const line = event.target.closest('.row, .folder')
    if (!line) return
    const {top, height} = line.getBoundingClientRect()
    const position = (event.clientY - top) / height
    const id = line.dataset.node
    if (!id) return {line, mark: 'dropInto', parent: ''} // La cabecera de la colección.
    const parent = line.closest('[data-parent]').dataset.parent
    if (line.classList.contains('folder') && position > 0.25) return {line, mark: 'dropInto', parent: id}
    if (position < 0.5) return {line, mark: 'dropBefore', parent, before: id}
    const next = (line.closest('.subfolder') ?? line).nextElementSibling
    return {
      line,
      mark: 'dropAfter',
      parent,
      before: next?.dataset.node ?? next?.querySelector('[data-node]')?.dataset.node
    }
  }
  $('#tree').ondragstart = event => {
    const line = event.target.closest?.('[data-node]')
    if (!line || $('#filter').value) return event.preventDefault()
    dragged = {id: line.dataset.node, group: line.closest('.group').dataset.collection}
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', line.textContent.trim())
  }
  $('#tree').ondragover = event => {
    clear()
    const to = target(event)
    if (!to) return
    event.preventDefault()
    to.line.classList.add(to.mark)
  }
  $('#tree').ondragleave = clear
  $('#tree').ondragend = () => {
    clear()
    dragged = undefined
  }
  $('#tree').ondrop = event => {
    const to = target(event)
    clear()
    if (!to) return
    event.preventDefault()
    const c = collection(dragged.group)
    if (place(c, dragged.id, to)) {
      if (to.parent) ctx.folded.delete(foldId(c, to.parent))
      refresh(c)
    }
  }

  // —— Menús ——
  const splitFold = id => {
    const c = db.collections.find(c => id.startsWith(c.id + '/'))
    return {c, folder: folderList(c).find(f => f.key === id.slice(c.id.length + 1))}
  }
  // Botones para cambiar el orden y mover, comunes a carpetas y solicitudes.
  function moveButtons(c, id, exclude = []) {
    const parent = parentOf(c, id)
    const places = folderList(c).filter(f => !exclude.includes(f.key))
    return {
      markup: html`<div class="menu"><button type="button" data-step="-1">${icon('up')}${t('Subir')}</button>
        <button type="button" data-step="1">${icon('down')}${t('Bajar')}</button>
        ${places.length ? html`<label class="moveTo">${t('Mover a')}<select id="moveTo"><option value="">${c.name}</option>${places.map(f => html`<option value="${f.key}" ${f.key === parent ? 'selected' : ''}>${f.path}</option>`)}</select></label>` : ''}</div>`,
      bind() {
        for (const el of modal.querySelectorAll('[data-step]'))
          el.onclick = () => {
            if (step(c, id, Number(el.dataset.step))) refresh(c)
          }
        if ($('#moveTo'))
          $('#moveTo').onchange = e => {
            place(c, id, {parent: e.target.value})
            if (e.target.value) ctx.folded.delete(foldId(c, e.target.value))
            refresh(c)
            modal.close()
          }
      }
    }
  }

  function itemMenu(id) {
    const c = ownerOf(id)
    const r = c.items.find(r => r.id === id)
    const move = moveButtons(c, id)
    dialog(
      r.name,
      html`<div class="menu"><button type="button" data-act="duplicate">${icon('copy')}${t('Duplicar')}</button>
      <button type="button" class="danger" data-act="deleteItem">${icon('trash')}${t('Eliminar solicitud')}</button></div>${move.markup}`
    )
    move.bind()
    $('[data-act=duplicate]').onclick = () => {
      modal.close()
      ctx.openTab({...r, id: uid(), name: t('{name} (copia)', {name: r.name})}, c.id)
      changed()
    }
    $('[data-act=deleteItem]').onclick = () =>
      ask(t('Eliminar solicitud'), t('Se eliminará «{name}» de la colección.', {name: r.name}), () => {
        c.items.splice(c.items.indexOf(r), 1)
        ctx.detach([id])
      })
  }

  // Crea una carpeta. Con `folder` va dentro de esa.
  function newFolder(c, folder) {
    dialog(
      t('Nueva carpeta'),
      html`<label>${t('Nombre')}<input id="folderName" required></label><p>${t('Se creará en {place}.', {place: [c.name, folder?.path].filter(Boolean).join(' / ')})}</p>`,
      t('Crear'),
      () => {
        const name = $('#folderName').value.trim()
        if (!name) throw new Error(t('Escribe un nombre.'))
        addFolder(c, name, folder?.key)
        ctx.folded.delete(c.id)
        if (folder) ctx.folded.delete(foldId(c, folder.key))
        ctx.side = 'Colecciones'
        $('#filter').value = ''
        refresh(c)
      }
    )
    $('#folderName').focus()
  }

  // Qué hereda una carpeta, para explicarlo en su formulario.
  const inheritedText = ({auth, name}) =>
    auth.type === 'none'
      ? t('Nada que heredar: ni la colección ni sus carpetas tienen autorización.')
      : t('Usa la de «{name}» · {type}', {name, type: authName(auth.type)})
  // Autorización de una colección o carpeta. Las variables salen del entorno activo y de la colección.
  function groupAuth(el, c, auth, inherited, onChange = () => {}) {
    el.collection = c // Para sugerir sus variables al escribir.
    authEditor(el, {
      auth,
      inherited,
      notify,
      onChange,
      resolve: expander(ctx.scopeVars(c))
    })
  }

  function folderMenu(id) {
    const {c, folder} = splitFold(id)
    const {key, name, names, keys, nested, requests} = folder
    const auth = structuredClone(c.folderAuth?.[key] ?? newAuth('inherit'))
    const above = {folders: names.slice(0, -1), folderKeys: keys.slice(0, -1)}
    const source = authSource({auth: newAuth('inherit'), ...above}, c)
    const move = moveButtons(c, key, nested)
    dialog(
      t('Editar carpeta'),
      html`<label>${t('Nombre')}<input id="folderName" required value="${name}"></label>
      <div class="menu"><button type="button" data-folder="request">${icon('plus')}${t('Nueva solicitud')}</button>
      <button type="button" data-folder="folder">${icon('folder')}${t('Nueva carpeta')}</button>
      <button type="button" data-folder="run">${icon('play')}${t('Ejecutar')}</button>
      <button type="button" data-folder="flow">${icon('flow')}${t('Crear flujo')}</button>
      <button type="button" class="danger" data-folder="remove">${icon('trash')}${t('Eliminar')}</button></div>
      ${move.markup}
      <div><strong>${t('Autorización')}</strong><div id="groupAuth"></div></div>`,
      t('Guardar'),
      () => {
        const value = $('#folderName').value.trim()
        if (!value) throw new Error(t('Escribe un nombre.'))
        renameFolder(c, key, value)
        const {[key]: _, ...others} = c.folderAuth ?? {}
        c.folderAuth = auth.type === 'inherit' ? others : {...others, [key]: auth}
        refresh(c)
      }
    )
    move.bind()
    groupAuth($('#groupAuth'), c, auth, inheritedText(source))
    const on = (what, action) => (modal.querySelector(`[data-folder=${what}]`).onclick = action)
    on('request', () => {
      modal.close()
      ctx.newRequest(c.id, {folders: names, folderKeys: keys})
    })
    on('folder', () => newFolder(c, folder))
    on('run', () => ctx.runCollection(c, key))
    on('flow', () => {
      modal.close()
      ctx.flows.fromCollection(c, key)
    })
    on('remove', () =>
      ask(
        t('Eliminar carpeta'),
        t(
          'Se eliminarán «{name}» y sus {n} solicitudes guardadas. Las pestañas abiertas se conservarán como borradores.',
          {
            name,
            n: requests.length
          }
        ),
        () => {
          const ids = removeFolder(c, key)
          ctx.detach(ids)
        }
      )
    )
  }

  return {renderTree, itemMenu, folderMenu, newFolder, groupAuth, inheritedText}
}
