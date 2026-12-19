import {language, t} from './i18n.js'
import {html} from './html.js'
// Búsqueda de actualizaciones y extensión de VS Code.
export function appUpdates(ctx) {
  const {dialog, modal, notify} = ctx
  async function loadUpdatePreference() {
    const toggle = ctx.$('#autoUpdates')
    if (!toggle) return
    try {
      toggle.checked = await ctx.nativeUpdates.postMessage('status')
      toggle.disabled = false
    } catch {
      ctx.$('#updateResult').textContent = t('No se pudo consultar la preferencia de macOS.')
    }
  }

  async function checkUpdates() {
    const result = ctx.$('#updateResult')
    if (!result) return
    const button = ctx.$('[data-act=updates]')
    button.disabled = true
    result.textContent = t('Consultando la última versión en GitHub…')
    try {
      if (ctx.nativeUpdates) {
        await ctx.nativeUpdates.postMessage('check')
        result.textContent = ''
        return
      }
      const res = await fetch('/updates', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CuyMan-Language': language(),
          'X-CuyMan': ctx.$('meta[name=cuyman]').content
        },
        body: '{}'
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      result.textContent = data.available
        ? t('Disponible · CuyMan {version}', {version: data.latest}) + '  '
        : t('Tu versión está al día · {version}', {version: data.installed})
      if (data.available && data.download) {
        const link = document.createElement('a')
        link.href = data.download
        link.textContent = t('Descargar DMG para Mac')
        result.append(link)
      }
    } catch (e) {
      result.textContent = t('No se pudo comprobar la versión. {error}', {error: e.message})
    } finally {
      button.disabled = false
    }
  }

  async function extensionRequest(path) {
    const response = await fetch(path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CuyMan-Language': language(),
        'X-CuyMan': ctx.$('meta[name=cuyman]').content
      },
      body: '{}'
    })
    const result = await response.json()
    if (result.error) throw new Error(result.error)
    return result
  }

  function extensionMessage(result) {
    if (result.state === 'updated')
      return t('Extensión de VS Code actualizada a {version}. Recarga la ventana del editor si estaba abierta.', {
        version: result.version
      })
    if (result.state === 'newer')
      return t('Se conservó la versión más reciente de la extensión, {version}.', {version: result.version})
    if (result.state === 'current') return t('La extensión de VS Code ya está actualizada.')
    return t('CuyMan instalado en Visual Studio Code.')
  }

  function vscodeDialog() {
    dialog(
      t('CuyMan para Visual Studio Code'),
      html`<p>${t('Abre el cliente en una pestaña del editor desde la paleta de comandos con «CuyMan: Abrir cliente HTTP». También puedes abrir una URL seleccionada con el menú contextual.')}</p>
      <p>${t('La instalación usa el paquete local de CuyMan en el perfil predeterminado de VS Code para Mac. Si ya tienes la extensión, la app de Mac la actualizará al abrir una versión nueva.')}</p>
      <a href="/CuyMan.vsix" download>${t('Descargar paquete VSIX')}</a>`,
      t('Instalar en VS Code'),
      () => {
        const btn = ctx.$('#dialogForm .primary')
        btn.disabled = true
        btn.textContent = t('Comprobando…')
        extensionRequest('/install-vscode')
          .then(result => {
            if (btn.isConnected) modal.close()
            notify(extensionMessage(result))
          })
          .catch(error => {
            btn.disabled = false
            btn.textContent = t('Reintentar')
            notify(error.message)
          })
        return false
      }
    )
  }

  return {vscodeDialog, checkUpdates, loadUpdatePreference, extensionRequest, extensionMessage}
}
