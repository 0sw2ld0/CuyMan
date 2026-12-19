// Compartir un flujo como JSON y revisar o importar uno recibido.
import {$} from './flow-labels.js'

export function flowSharing(ctx) {
  const {activate, api, apply, choices, dialog, download, esc, icon, load, notify, syncControls} = ctx
  function summary(flow, missing) {
    const bash = flow.nodes.filter(n => n.type === 'bash')
    return `<div class="flowSummary"><strong>${esc(flow.name)}</strong>
      <p>${flow.nodes.filter(n => n.type === 'http').length} HTTP · ${bash.length} Bash · ${flow.nodes.length} pasos · Ejecución manual</p></div>
      ${missing.length ? `<p>Variables por completar · ${esc(missing.join(', '))}</p>` : ''}
      ${
        bash.length
          ? `<details class="sharedCommands" open><summary>Revisa los comandos Bash antes de ejecutar</summary>
        ${bash.map(n => `<pre class="wfPreview">${esc(n.name)}${n.cwd ? ' · ' + esc(n.cwd) : ''}\n${esc(n.command)}</pre>`).join('')}</details>`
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
        'Compartir flujo',
        summary(flow, missing) +
          `
        <p>Se omiten respuestas, historial y valores fijos. Revisa el JSON antes de compartirlo. Las URL, los cuerpos y los comandos pueden contener datos privados.</p>
        ${schedule ? `<label class="updateChoice"><input type="checkbox" id="wfShareSchedule">Incluir horario inactivo · ${esc(schedule.cron)} · ${esc(schedule.zone)}</label>` : ''}
        <label>Vista previa del archivo<textarea id="preview" readonly spellcheck="false"></textarea></label>
        <div class="menu"><button type="button" class="outline" id="wfCopyFlow">${icon('copy')}Copiar JSON</button>
        <button type="button" data-act="importFlow">${icon('download')}Importar flujo</button></div>`,
        'Descargar JSON',
        () => download(flow.name + '.cuyman.flow.json', text)
      )
      const copy = $('#wfCopyFlow')
      const toggle = $('#wfShareSchedule')
      function preview() {
        const data = toggle?.checked ? pkg : manual
        const pretty = JSON.stringify(data, null, 2)
        text = new Blob([pretty]).size > 2 * 1024 * 1024 ? JSON.stringify(data) : pretty
        $('#preview').value = text
        copy.innerHTML = icon('copy') + 'Copiar JSON'
      }
      if (toggle) toggle.onchange = preview
      preview()
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(text)
          copy.textContent = 'JSON copiado'
        } catch {
          $('#preview').select()
          copy.textContent = 'Usa ⌘C o Ctrl+C'
        }
      }
    } catch (e) {
      notify(e.message)
    }
  }

  function importFlow() {
    dialog(
      'Importar flujo',
      `<p>Elige un archivo .cuyman.flow.json o pega el JSON que te compartieron.</p>
      <button type="button" class="outline" id="wfFile">${icon('folder')}Elegir archivo JSON</button>
      <label>JSON del flujo<textarea id="wfPaste" rows="7" spellcheck="false"></textarea></label>`,
      'Revisar flujo',
      () => {
        let pkg
        try {
          pkg = JSON.parse($('#wfPaste').value.trim())
        } catch {
          throw new Error('Pega un JSON de flujo válido o elige un archivo.')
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
        'Revisar flujo',
        summary(draft, missing) +
          `
        <p>Se abrirá una copia como borrador. Revisa los destinos y comandos antes de pulsar Ejecutar.</p>
        ${hasSchedule ? `<p>Horario incluido · ${esc(draft.cron)} · ${esc(draft.zone)}. Solo se activará si lo eliges en Programar y guardas.</p>` : ''}
        <details><summary>Configuración de los pasos</summary>
        <textarea readonly id="preview" aria-label="Configuración del flujo"></textarea></details>`,
        'Abrir como borrador',
        () => {
          if (ctx.dirty && !ctx.stored)
            throw new Error('Guarda primero el flujo actual. No hay espacio para su borrador.')
          if (!ctx.drafts.put(draft.id, {flow: draft, selected: draft.entry})) return false
          activate()
          load(draft, false)
          ctx.base = null
          ctx.dirty = true
          syncControls()
          ctx.viewport.fit()
          setTimeout(() => notify('Borrador importado para ejecución manual.'), 0)
        }
      )
      $('#preview').value = JSON.stringify(draft.nodes, null, 2)
    } catch (e) {
      notify(e.message)
    }
  }

  return {share, importFlow, reviewFlow}
}
