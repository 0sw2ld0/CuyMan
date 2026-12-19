import AppKit
import WebKit

/// Texto de la app según el idioma preferido del sistema: español si empieza por «es»; si no, inglés.
func localized(_ spanish: String, _ english: String) -> String {
    (Locale.preferredLanguages.first ?? "es").lowercased().hasPrefix("es") ? spanish : english
}

@MainActor
final class Desktop: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate {
    private let origin = URL(string: "http://127.0.0.1:4177/")!
    private let server = Process()
    private let updates = Updates()
    private let control = Pipe()
    private let output = Pipe()
    private var window: NSWindow!
    private var web: WKWebView!
    private var quitting = false
    private var ready = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        menu()
        let size = NSRect(x: 0, y: 0, width: 1260, height: 810)
        window = NSWindow(contentRect: size, styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        window.title = "CuyMan"
        window.minSize = NSSize(width: 700, height: 500)
        window.isReleasedWhenClosed = false
        window.center()
        window.setFrameAutosaveName("CuyMan")
        let config = WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(updates, contentWorld: .page, name: "cuymanUpdates")
        config.userContentController.addScriptMessageHandler(Vault(pipe:control.fileHandleForWriting), contentWorld: .page, name:"cuymanVault")
        web = WKWebView(frame: size, configuration: config)
        web.uiDelegate = self
        web.navigationDelegate = self
        window.contentView = web
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        let app = Bundle.main.resourceURL!.appendingPathComponent("app")
        server.executableURL = Bundle.main.url(forAuxiliaryExecutable: "node")
        server.arguments = [app.appendingPathComponent("desktop.mjs").path]
        server.currentDirectoryURL = app
        var env = ProcessInfo.processInfo.environment.filter {
            ["HOME", "USER", "TMPDIR", "LANG", "LOGNAME", "SHELL", "LC_ALL", "TZ"].contains($0.key)
        }
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        server.environment = env
        server.standardInput = control
        server.standardOutput = output
        server.terminationHandler = { [weak self] child in
            let status = child.terminationStatus
            DispatchQueue.main.async { [weak self] in
                self?.fail(status == 2
                    ? localized("El puerto 4177 está ocupado. Si ya iniciaste CuyMan en Terminal, ciérralo antes de abrir la app.",
                                "Port 4177 is in use. If you already started CuyMan in Terminal, quit it before opening the app.")
                    : localized("Se detuvo el servidor local. Vuelve a abrir CuyMan.",
                                "The local server stopped. Open CuyMan again."))
            }
        }
        do { try server.run() }
        catch { fail(error.localizedDescription); return }
        // No abrir una página de otro proceso que ya esté escuchando en el puerto.
        let pipe = output.fileHandleForReading
        DispatchQueue.global().async {
            let signal = pipe.readData(ofLength: 6)
            DispatchQueue.main.async { [weak self] in
                guard let self, !self.quitting, self.server.isRunning, signal == Data("READY\n".utf8) else { return }
                self.ready = true
                self.updates.start()
                self.web.load(URLRequest(url: self.origin))
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 25) { [weak self] in
            if self?.ready == false { self?.fail(localized("El servidor local tardó demasiado en iniciarse.",
                                                           "The local server took too long to start.")) }
        }
    }

    private func fail(_ message: String) {
        guard !quitting else { return }
        quitting = true
        let alert = NSAlert()
        alert.messageText = "CuyMan"
        alert.informativeText = message
        alert.runModal()
        NSApp.terminate(nil)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        quitting = true
        try? control.fileHandleForWriting.close()
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard updates.restarting, !quitting else { return .terminateNow }
        web.evaluateJavaScript("window.cuymanRestartWarning?.() ?? ''") { [weak self] value, _ in
            guard let self, let warning = value as? String, !warning.isEmpty else {
                sender.reply(toApplicationShouldTerminate: true)
                return
            }
            let alert = NSAlert()
            alert.messageText = localized("¿Reiniciar CuyMan ahora?", "Restart CuyMan now?")
            alert.informativeText = warning
            alert.addButton(withTitle: localized("Volver a CuyMan", "Back to CuyMan"))
            alert.addButton(withTitle: localized("Reiniciar", "Restart"))
            alert.beginSheetModal(for: self.window) { choice in
                sender.reply(toApplicationShouldTerminate: choice == .alertSecondButtonReturn)
            }
        }
        return .terminateLater
    }

    @objc private func editHistory(_ sender: NSMenuItem) {
        let redo = sender.tag == 1
        let control = redo ? "wfRedo" : "wfUndo"
        web.evaluateJavaScript("""
        (() => {
          if (document.querySelector('#flows')?.hidden !== false || document.querySelector('#modal')?.open ||
              document.activeElement?.closest('input,textarea,[contenteditable]')) return false
          document.getElementById('\(control)')?.click()
          return true
        })()
        """) { handled, _ in
            if handled as? Bool != true {
                NSApp.sendAction(NSSelectorFromString(redo ? "redo:" : "undo:"), to: nil, from: nil)
            }
        }
    }

    private func menu() {
        let bar = NSMenu()
        func submenu(_ title: String) -> NSMenu {
            let item = NSMenuItem()
            bar.addItem(item)
            let menu = NSMenu(title: title)
            item.submenu = menu
            return menu
        }
        let app = submenu("CuyMan")
        app.addItem(withTitle: localized("Acerca de CuyMan", "About CuyMan"), action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(withTitle: localized("Buscar actualizaciones…", "Check for Updates…"), action: #selector(Updates.check(_:)), keyEquivalent: "").target = updates
        app.addItem(.separator())
        app.addItem(withTitle: localized("Ocultar CuyMan", "Hide CuyMan"), action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: localized("Salir de CuyMan", "Quit CuyMan"), action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let edit = submenu(localized("Edición", "Edit"))
        for (tag, title, key) in [(0, localized("Deshacer", "Undo"), "z"), (1, localized("Rehacer", "Redo"), "Z")] {
            let item = edit.addItem(withTitle: title, action: #selector(editHistory(_:)), keyEquivalent: key)
            item.tag = tag
            item.target = self
        }
        for (title, selector, key) in [(localized("Cortar", "Cut"), "cut:", "x"), (localized("Copiar", "Copy"), "copy:", "c"),
                                      (localized("Pegar", "Paste"), "paste:", "v"),
                                      (localized("Seleccionar todo", "Select All"), "selectAll:", "a")] {
            edit.addItem(withTitle: title, action: NSSelectorFromString(selector), keyEquivalent: key)
        }
        let windows = submenu(localized("Ventana", "Window"))
        windows.addItem(withTitle: localized("Minimizar", "Minimize"), action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windows.addItem(withTitle: localized("Cerrar", "Close"), action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        NSApp.windowsMenu = windows
        NSApp.mainMenu = bar
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if action.navigationType == .linkActivated,
           url.absoluteString.range(of: #"^https://github\.com/0sw2ld0/CuyMan/releases/download/v[0-9]+\.[0-9]+\.[0-9]+/CuyMan\.dmg$"#, options: .regularExpression) != nil {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        let local = url.scheme == origin.scheme && url.host == origin.host && url.port == origin.port
        if action.shouldPerformDownload && (local || url.scheme == "blob") {
            decisionHandler(.download)
        } else {
            decisionHandler(local && url.path == "/" ? .allow : .cancel)
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { fail(error.localizedDescription) }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.urls : nil) }
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse,
                  suggestedFilename: String, completionHandler: @escaping @MainActor @Sendable (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = (suggestedFilename as NSString).lastPathComponent
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.url : nil) }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if (error as NSError).code != NSURLErrorCancelled {
            NSAlert(error: error).beginSheetModal(for: window)
        }
    }
}

let app = NSApplication.shared
let delegate = Desktop()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
