// Se ejecuta en una app de prueba con preferencias y sitio web independientes.
import AppKit
import Sparkle
import WebKit

@main
@MainActor
struct UpdateSmoke {
    static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        let updates = Updates()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(updates, contentWorld: .page, name: "cuymanUpdates")
        let page = WKWebView(frame: NSRect(x: 0, y: 0, width: 1260, height: 810), configuration: config)
        let window = NSWindow(contentRect: page.frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.contentView = page
        let mode = CommandLine.arguments[1]
        let defaults = UserDefaults.standard
        defaults.removeObject(forKey: "SUEnableAutomaticChecks")
        if mode == "disabled" { defaults.set(false, forKey: "SUEnableAutomaticChecks") }
        let expectsFeed = mode == "valid" || mode == "older"
        var loaded = false
        var offered = false
        let found = NotificationCenter.default.addObserver(forName: .SUUpdaterDidFindValidUpdate, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { offered = true }
        }
        let observer = NotificationCenter.default.addObserver(forName: .SUUpdaterDidFinishLoadingAppCast, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { loaded = true }
        }
        Task { @MainActor in
            defer {
                NotificationCenter.default.removeObserver(observer)
                NotificationCenter.default.removeObserver(found)
            }
            updates.start()
            updates.start()
            page.load(URLRequest(url: URL(string:"http://127.0.0.1:4177/")!))
            do {
                for _ in 0..<100 {
                    if try await page.evaluateJavaScript("!!window.cuymanRestartWarning") as? Bool == true { break }
                    try await Task.sleep(for:.milliseconds(100))
                }
                let result = try await page.callAsyncJavaScript("""
                const $=s=>document.querySelector(s)
                const check=(ok,msg)=>{if (!ok) throw Error(msg)}
                async function openSettings() {
                    $('[data-act=settings]').click()
                    for(let i=0;i<100 && $('#autoUpdates')?.disabled;i++) await new Promise(r=>setTimeout(r,30))
                    check($('#autoUpdates') && !$('#autoUpdates').disabled,$('#updateResult').textContent)
                    return $('#autoUpdates').checked
                }
                const expected=mode!=='disabled'
                check(await openSettings()===expected,'Preferencia inicial incorrecta')
                if (expected) {
                  $('#autoUpdates').click()
                  $('#dialogForm .primary').click()
                  check(!await openSettings(),'No desactivó la búsqueda')
                  $('#autoUpdates').click()
                  $('#dialogForm .primary').click()
                  check(await openSettings(),'No reactivó la búsqueda')
                }
                const bridge=window.webkit.messageHandlers.cuymanUpdates
                let rejected=false
                try {await bridge.postMessage('https://example.test/archivo.dmg')} catch {rejected=true}
                check(rejected,'Se aceptó una dirección externa')
                return 'Preferencias y control de mensajes correctos'
                """, arguments:["mode":mode], in:nil, contentWorld:.page)
                print(result ?? "OK")
                for _ in 0..<(expectsFeed ? 200 : 25) {
                    if loaded && (mode != "older" || offered) { break }
                    try await Task.sleep(for:.milliseconds(100))
                }
                guard offered == (mode == "older") else { print("Oferta de actualización incorrecta", mode, offered); exit(1) }
                guard loaded == expectsFeed else { print("Estado del catálogo incorrecto",mode,loaded); exit(1) }
                print("Sparkle ·",mode,"· catálogo aceptado",loaded,"· actualización detectada",offered)
                withExtendedLifetime((window,updates)) { exit(0) }
            } catch { print(error as NSError); exit(1) }
        }
        app.run()
    }
}
