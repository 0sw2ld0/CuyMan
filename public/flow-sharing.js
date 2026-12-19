// Compartir un flujo como JSON y revisar o importar uno recibido.
import {$} from './flow-labels.js'
import {html} from './html.js'
import {readableNode} from './flow-format.js'
import {t} from './i18n.js'

export function flowSharing(ctx) {
  const {activate, api, apply, choices, dialog, download, icon, load, notify, syncControls} = ctx
  function summary(flow, missing) {
    const bash = flow.nodes.filter(n => n.type === 'bash')
    return html`<div class="flowSummary"><strong>${flow.name}</strong>
      <p>${flow.nodes.filter(n => n.type === 'http').length} HTTP · ${bash.length} Bash · ${t(flow.nodes.length === 1 ? '{n} paso' : '{n} pasos', {n: flow.nodes.length})} · ${t('Ejecución manual')}</p></div>
      ${missing.length ? html`<p>${t('Variables por completar')} · ${missing.join(', ')}</p>` : ''}
      ${
        bash.length
          ? html`<details class="sharedCommands" open><summary>${t('Revisa los comandos Bash antes de ejecutar')}</summary>
        ${bash.map(n => html`<pre class="wfPreview">${n.name}${n.cwd ? html` · ${n.cwd}` : ''}\n${n.command}</pre>`)}</details>`
          : ''
      }`
  }

  async function share() {
    try {
      const {document: pkg, missing} = await api('exportFlow', {flow: ctx.current})
      const {flow} = pkg
      const {schedule, ...manual} = pkg
      let text
      dialog(
        t('Compartir flujo'),
        html`${summary(flow, missing)}${html`
        <p>${t('Se omiten respuestas, historial y valores fijos. Revisa el JSON antes de compartirlo. Las URL, los cuerpos y los comandos pueden contener datos privados.')}</p>
        ${schedule ? html`<label class="updateChoice"><input type="checkbox" id="wfShareSchedule">${t('Incluir horario inactivo')} · ${schedule.cron} · ${schedule.zone}</label>` : ''}
        <label>${t('Vista previa del archivo')}<textarea id="preview" readonly spellcheck="false"></textarea></label>
        <div class="menu"><button type="button" class="outline" id="wfCopyFlow">${icon('copy')}${t('Copiar JSON')}</button>
        <button type="button" data-act="importFlow">${icon('download')}${t('Importar flujo')}</button></div>`}`,
        t('Descargar JSON'),
        () => download(flow.name + '.cuyman.flow.json', text)
      )
      const copy = $('#wfCopyFlow')
      const toggle = $('#wfShareSchedule')
      function preview() {
        const data = toggle?.checked ? pkg : manual
        const pretty = JSON.stringify(data, null, 2)
        text = new Blob([pretty]).size > 2 * 1024 * 1024 ? JSON.stringify(data) : pretty
        $('#preview').value = text
        copy.innerHTML = html`${icon('copy')}${t('Copiar JSON')}`
      }
      if (toggle) toggle.onchange = preview
      preview()
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(text)
          copy.textContent = t('JSON copiado')
        } catch {
          $('#preview').select()
          copy.textContent = t('Usa ⌘C o Ctrl+C')
        }
      }
    } catch (e) {
      notify(e.message)
    }
  }

  function importFlow() {
    dialog(
      t('Importar flujo'),
      html`<p>${t('Elige un archivo .cuyman.flow.json o pega el JSON que te compartieron.')}</p>
      <button type="button" class="outline" id="wfFile">${icon('folder')}${t('Elegir archivo JSON')}</button>
      <label>${t('JSON del flujo')}<textarea id="wfPaste" rows="7" spellcheck="false"></textarea></label>`,
      t('Revisar flujo'),
      () => {
        let pkg
        try {
          pkg = JSON.parse($('#wfPaste').value.trim())
        } catch {
          throw new Error(t('Pega un JSON de flujo válido o elige un archivo.'))
        }
        reviewFlow(pkg)
        return false
      }
    )
    $('#wfFile').onclick = () => $('#file').click()
  }

  async function reviewFlow(pkg) {
    try {
      const {draft, missing, hasSchedule} = await api('importFlow', {document: pkg})
      const data = await api('list')
      apply(data, true)
      const names = new Set(choices().map(f => f.name))
      const original = draft.name
      for (let i = 2; names.has(draft.name); i++) draft.name = original.slice(0, 88) + ' (' + i + ')'
      dialog(
        t('Revisar flujo'),
        html`${summary(draft, missing)}${html`
        <p>${t('Se abrirá una copia como borrador. Revisa los destinos y comandos antes de pulsar Ejecutar.')}</p>
        ${hasSchedule ? html`<p>${t('Horario incluido · {cron} · {zone}. Solo se activará si lo eliges en Programar y guardas.', {cron: draft.cron, zone: draft.zone})}</p>` : ''}
        <details><summary>${t('Configuración de los pasos')}</summary>
        <textarea readonly id="preview" aria-label="${t('Configuración del flujo')}"></textarea></details>`}`,
        t('Abrir como borrador'),
        () => {
          if (ctx.dirty && !ctx.stored)
            throw new Error(t('Guarda primero el flujo actual. No hay espacio para su borrador.'))
          if (!ctx.drafts.put(draft.id, {flow: draft, selected: draft.entry})) return false
          activate()
          load(draft, false)
          ctx.base = null
          ctx.dirty = true
          syncControls()
          ctx.viewport.fit()
          setTimeout(() => notify(t('Borrador importado para ejecución manual.')), 0)
        }
      )
      $('#preview').value = JSON.stringify(draft.nodes.map(readableNode), null, 2)
    } catch (e) {
      notify(e.message)
    }
  }

  return {share, importFlow, reviewFlow}
}
