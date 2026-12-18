// Prueba aislada del cliente empaquetado. No usa las colecciones del usuario.
import AppKit
import WebKit

let app = NSApplication.shared
let config = WKWebViewConfiguration()
config.websiteDataStore = .nonPersistent()
let page = WKWebView(frame: NSRect(x: 0, y: 0, width: 1260, height: 810), configuration: config)
let window = NSWindow(contentRect: page.frame, styleMask: [.titled], backing: .buffered, defer: false)
window.contentView = page
let origin = URL(string: CommandLine.arguments[1])!
guard origin.host == "127.0.0.1" && origin.scheme == "http" else { exit(2) }
page.load(URLRequest(url: origin))
Task { @MainActor in
    do {
        for _ in 0..<200 {
            if try await page.evaluateJavaScript("!!document.querySelector('.status')") as? Bool == true { break }
            try await Task.sleep(for: .milliseconds(100))
        }
        let result = try await page.callAsyncJavaScript("""
        const $ = s=>document.querySelector(s)
        const check = (ok,message)=>{if (!ok) throw Error(message)}
        check($('.status')?.textContent.includes('200'),'No se recibió el ejemplo')
        $('#showFlows').click()
        for(let n=0;n<100 && !$('#wfFit');n++) await new Promise(r=>setTimeout(r,50))
        check($('.wfNode') && $('#wfFit'), 'No se abrió el canvas')
        const area=$('#wfScroll'), w=area.clientWidth, h=area.clientHeight
        $('#wfExpand').click()
        check(area.clientWidth>w && area.clientHeight>h,'No se amplió el canvas')
        $('#wfPercent').click()
        $('#wfIn').click()
        check($('#wfPercent').textContent==='120%','El zoom no alcanzó 120 %')
        $('#wfFit').click()
        const bounds=area.getBoundingClientRect()
        for (const node of document.querySelectorAll('.wfNode')) {
            const b=node.getBoundingClientRect()
            check(b.left>=bounds.left && b.right<=bounds.right && b.top>=bounds.top && b.bottom<=bounds.bottom,'Nodo fuera del encuadre')
        }
        $('#wfExpand').click()
        check($('#wfDirty').hidden && area.clientWidth===w,'Cambió el flujo al restaurar')
        const count=()=>document.querySelectorAll('.wfNode').length, initial=count()
        $('#wfHttp').click()
        check(count()===initial+1 && !$('#wfDirty').hidden, 'Falta el nuevo borrador')
        $('#wfUndo').click()
        check(count()===initial && $('#wfDirty').hidden, 'No se deshizo el cambio')
        $('#wfRedo').click()
        check(count()===initial+1 && $('#wfRunFrom') && $('#wfCurl'), 'Falló rehacer')
        $('#wfCurl').click()
        $('#curlText').value='curl -X PUT --json {} https://example.test/uno'
        $('#modal .primary').click()
        check($('[data-prop=url]').value==='https://example.test/uno','Falló cURL')
        return 'WebKit · HTTP 200 · zoom, encuadre, borrador, deshacer, rehacer y cURL correctos'
        """, arguments: [:], in: nil, contentWorld: .page)
        print(result as? String ?? "OK")
        exit(0)
    } catch {
        print(error as NSError)
        exit(1)
    }
}
app.run()
