// Diálogo que muestra las operaciones de un servidor GraphQL y arma una consulta con los campos elegidos.
import {
  buildOperation,
  childrenOf,
  defaultPaths,
  introspectionQuery,
  isRequired,
  readSchema,
  resultType,
  typeText
} from './graphql.js'
import {icon} from './icons.js'
import {html, joinHtml} from './html.js'
import {t} from './i18n.js'

const $ = selector => document.querySelector(selector)
const schemas = new Map() // Por dirección, mientras la app está abierta.
const kinds = {query: 'Query', mutation: 'Mutation', subscription: 'Subscription'}

// `send(query)` hace la introspección con la dirección y las credenciales de la solicitud.
export function graphqlExplorer({dialog, url, send, current, scripts, apply}) {
  let schema, chosen, args, paths
  dialog(
    t('Esquema de GraphQL'),
    html`<div id="graphExplorer"><p class="muted" role="status">${t('Consultando el esquema…')}</p></div>`,
    t('Usar en la solicitud'),
    () => {
      if (!chosen) throw Error(t('Elige una operación.'))
      apply(buildOperation(schema, chosen.kind, chosen.field, {args, paths}))
    }
  )
  const root = $('#graphExplorer')
  const submit = $('#dialogForm .actions .primary')
  submit.disabled = true

  async function load() {
    try {
      if (!schemas.has(url)) {
        const response = await send(introspectionQuery)
        let doc
        try {
          doc = JSON.parse(response.text)
        } catch {
          throw Error(
            t('El servidor respondió {status} sin un JSON de GraphQL. Revisa la URL y la autorización.', {
              status: response.status
            })
          )
        }
        schemas.set(url, readSchema(doc))
      }
      schema = schemas.get(url)
      if (root.isConnected) draw()
    } catch (e) {
      if (!root.isConnected) return
      root.innerHTML = html`<div class="empty error">${icon('braces', 30)}<p>${e.message}</p>
        ${scripts ? html`<p class="muted">${t('Los scripts previos no se ejecutan al consultar el esquema.')}</p>` : ''}
        <button type="button" class="outline" id="graphRetry">${t('Reintentar')}</button></div>`
      $('#graphRetry').onclick = retry
    }
  }
  function retry() {
    schemas.delete(url)
    submit.disabled = true
    root.innerHTML = html`<p class="muted" role="status">${t('Consultando el esquema…')}</p>`
    load()
  }

  function draw() {
    const total = schema.roots.reduce((n, {fields}) => n + fields.length, 0)
    root.innerHTML = html`<div class="graphOperations">
        <div class="graphSearch"><input type="search" aria-label="${t('Buscar operación')}" placeholder="${t('Buscar entre {n}', {n: total})}" spellcheck="false">
        <button type="button" class="square" id="graphReload" title="${t('Volver a consultar el esquema')}" aria-label="${t('Volver a consultar el esquema')}">${icon('redo')}</button></div>
        <div id="graphList"></div></div>
      <div id="graphDetail"><p class="muted">${t('Elige una operación para ver sus argumentos y campos.')}</p></div>`
    $('#graphReload').onclick = retry
    const input = root.querySelector('input[type=search]')
    const list = () => {
      const text = input.value.trim().toLowerCase()
      $('#graphList').innerHTML =
        joinHtml(
          schema.roots.map(({kind, fields}) => {
            const rows = fields
              .map((field, index) => ({field, index}))
              .filter(({field}) => (field.name + ' ' + (field.description ?? '')).toLowerCase().includes(text))
            if (!rows.length) return ''
            return html`<h3>${kinds[kind]}<small>${rows.length}</small></h3>${rows
              .slice(0, 300)
              .map(
                ({field, index}) =>
                  html`<button type="button" data-operation="${kind}/${index}" title="${field.description}" class="${chosen?.field === field ? 'selected' : ''}"><span>${field.name}</span><small>${typeText(field.type)}</small></button>`
              )}${rows.length > 300 ? html`<p class="muted">${t('Hay {n} más. Escribe parte del nombre.', {n: rows.length - 300})}</p>` : ''}`
          })
        ) || html`<p class="muted">${t('Sin resultados')}</p>`
    }
    input.oninput = list
    input.onkeydown = e => {
      if (e.key !== 'Enter') return
      e.preventDefault()
      $('#graphList button')?.click()
    }
    $('#graphList').onclick = e => {
      const row = e.target.closest('[data-operation]')
      if (!row) return
      const [kind, index] = row.dataset.operation.split('/')
      choose(kind, schema.roots.find(item => item.kind === kind).fields[index])
      list()
    }
    list()
    input.focus()
  }

  function choose(kind, field) {
    chosen = {kind, field}
    args = new Set()
    const type = resultType(field)
    paths = new Set(defaultPaths(schema, type))
    submit.disabled = false
    const deprecated = field.isDeprecated ? html` <small class="danger">${t('obsoleto')}</small>` : ''
    $('#graphDetail').innerHTML = html`<h3>${field.name}${deprecated}</h3>
      ${field.description ? html`<p>${field.description}</p>` : ''}
      ${
        field.args.length
          ? html`<strong>${t('Argumentos')}</strong><div class="graphArgs">${field.args.map(
              arg =>
                html`<label class="toolCheck" title="${arg.description}"><input type="checkbox" data-arg="${arg.name}" ${isRequired(arg) ? 'checked disabled' : ''}><span>${arg.name}</span><small>${typeText(arg.type)}</small></label>`
            )}</div>`
          : ''
      }
      ${childrenOf(schema, type).length ? html`<strong>${t('Campos')}</strong><div class="graphTree"></div>` : ''}
      <strong>${t('Resultado')}</strong><pre id="graphPreview" tabindex="0"></pre>
      ${current ? html`<p class="muted">${t('Sustituye la consulta que hay en la solicitud.')}</p>` : ''}`
    const tree = root.querySelector('.graphTree')
    if (tree) branch(tree, type, '')
    for (const box of root.querySelectorAll('[data-arg]'))
      box.onchange = () => {
        if (box.checked) args.add(box.dataset.arg)
        else args.delete(box.dataset.arg)
        preview()
      }
    $('#graphDetail').scrollTop = 0
    preview()
  }
  function preview() {
    const {query, variables} = buildOperation(schema, chosen.kind, chosen.field, {args, paths})
    $('#graphPreview').textContent = query + (variables ? '\n\n' + variables : '')
  }

  // Cada nivel se dibuja al abrirlo, así un esquema con ciclos no crece sin fin.
  function branch(host, typeName, prefix) {
    const children = childrenOf(schema, typeName)
    const label = ({field, key, type}) =>
      html`<span>${field ? key : '… on ' + type}</span><small>${field ? typeText(field.type) : ''}</small>${field?.isDeprecated ? html`<small class="danger">${t('obsoleto')}</small>` : ''}`
    host.innerHTML = joinHtml(
      children.map((child, i) =>
        child.leaf
          ? html`<label class="toolCheck" title="${child.field.description}"><input type="checkbox" data-field="${i}">${label(child)}</label>`
          : html`<details data-branch="${i}"><summary title="${child.field?.description}">${icon('right', 13)}${label(child)}</summary><div></div></details>`
      )
    )
    for (const box of host.querySelectorAll('[data-field]')) {
      const path = prefix + children[box.dataset.field].key
      box.checked = paths.has(path)
      box.onchange = () => {
        if (box.checked) paths.add(path)
        else paths.delete(path)
        preview()
      }
    }
    for (const details of host.querySelectorAll('[data-branch]')) {
      const child = children[details.dataset.branch]
      const path = prefix + child.key + '/'
      const open = () => {
        if (details.lastElementChild.childElementCount) return
        branch(details.lastElementChild, child.type, path)
      }
      details.ontoggle = () => details.open && open()
      if ([...paths].some(other => other.startsWith(path))) details.open = true
    }
  }
  load()
}
