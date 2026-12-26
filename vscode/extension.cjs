const vscode = require('vscode')
const {randomBytes} = require('node:crypto')
const {pathToFileURL} = require('node:url')

let server, starting, panel
const key = randomBytes(24).toString('hex')
// Español si VS Code está en español; inglés en cualquier otro idioma.
const spanish = () =>
  String(vscode.env.language || '')
    .toLowerCase()
    .startsWith('es')
const text = (es, en) => (spanish() ? es : en)

async function start(context) {
  const {createServer, networkFile} = await import(pathToFileURL(context.asAbsolutePath('app/server.js')).href)
  server = createServer({embedKey: key, networkFile: networkFile()})
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(4178, '127.0.0.1', resolve)
  })
}

function activate(context) {
  async function open(url) {
    try {
      await (starting ??= start(context))
    } catch (e) {
      starting = undefined
      vscode.window.showErrorMessage(
        text('No se pudo iniciar CuyMan en el puerto local 4178. ', 'Could not start CuyMan on local port 4178. ') +
          e.message
      )
      return
    }
    if (panel && !url) {
      panel.reveal()
      return
    }
    const current = vscode.window.createWebviewPanel('cuyman.http', 'CuyMan', vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: []
    })
    current.iconPath = vscode.Uri.file(context.asAbsolutePath('app/public/icon.png'))
    if (!url) panel = current
    current.onDidDispose(() => {
      if (panel === current) panel = undefined
    })
    const origin = 'http://127.0.0.1:4178'
    const fragment = url ? '#url=' + encodeURIComponent(url) : ''
    current.webview.html = `<!doctype html><html lang="${spanish() ? 'es' : 'en'}"><head>
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${origin}; style-src 'unsafe-inline'">
      <style>body{margin:0;padding:0}iframe{width:100%;height:100vh;display:block;border:0}</style></head>
      <body><iframe title="CuyMan" allow="clipboard-write" src="${origin}/?editor=${key}${fragment}"></iframe></body></html>`
  }
  context.subscriptions.push(
    vscode.commands.registerCommand('cuyman.open', () => open()),
    vscode.commands.registerCommand('cuyman.selection', () => {
      const editor = vscode.window.activeTextEditor
      const url = editor?.document.getText(editor.selection).trim()
      if (!url || !/^https?:\/\/\S+$/i.test(url))
        return vscode.window.showWarningMessage(
          text('Selecciona una URL HTTP o HTTPS.', 'Select an HTTP or HTTPS URL.')
        )
      return open(url)
    })
  )
}
function deactivate() {
  server?.stopFlows()
  server?.close()
  server?.closeAllConnections()
}
module.exports = {activate, deactivate}
