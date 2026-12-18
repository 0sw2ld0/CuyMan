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
        // WebKit no concede captura física a un evento sintético.
        $('#wfExpand').click()
        $('#wfPercent').click()
        const first=$('.wfNode'), box=first.getBoundingClientRect()
        first.setPointerCapture=()=>{}
        const start={pointerId:1,button:0,isPrimary:true,clientX:box.x+45,clientY:box.y+26}
        first.dispatchEvent(new PointerEvent('pointerdown',start))
        first.dispatchEvent(new PointerEvent('pointermove',{...start,clientX:start.clientX-180,clientY:start.clientY-210}))
        first.dispatchEvent(new PointerEvent('lostpointercapture',start))
        const moved=$('.wfNode').getBoundingClientRect()
        check(Math.abs(moved.x-box.x+180)<1 && Math.abs(moved.y-box.y+210)<1,'Se bloqueó el arrastre sobre el origen')
        const key=Object.keys(localStorage).find(k=>k.startsWith('cuyman.drafts.flow.'))
        const origin=JSON.parse(localStorage.getItem(key)).flow.nodes[0]
        check(origin.x<0 && origin.y<0,'Faltan coordenadas negativas')
        const line=$('#wfLines > path.success')
        const port=line.getPointAtLength(0).matrixTransform(line.getScreenCTM())
        check(Math.abs(port.x-moved.right)<1 && Math.abs(port.y-moved.y-111)<1,'Se desplazó la conexión')
        $('#wfShare').click()
        for (let i=0;i<100 && !$('#wfCopyFlow');i++) await new Promise(r=>setTimeout(r,30))
        check($('#wfCopyFlow'),'No se abrió Compartir flujo')
        const pkg=JSON.parse($('#preview').value)
        check(pkg.format==='cuyman.flow' && !pkg.schedule && pkg.flow.nodes[0].x<0,'Exportación incorrecta')
        $('#modal [data-act=importFlow]').click()
        $('#wfPaste').value=JSON.stringify(pkg)
        $('#modal .primary').click()
        for (let i=0;i<100 && !$('.sharedCommands');i++) await new Promise(r=>setTimeout(r,30))
        check($('.sharedCommands'),'Falta la revisión de comandos')
        $('#modal .primary').click()
        check($('#wfPick').options.length===2 && !$('#wfDirty').hidden,'Falta el borrador independiente')
        check($('#wfInfo').textContent.includes('Ejecución manual'),'Se activó el horario')
        return 'WebKit · HTTP 200 · zoom, borradores, cURL, arrastre negativo, conexiones y flujo manual compartido'
        """, arguments: [:], in: nil, contentWorld: .page)
        print(result as? String ?? "OK")
        exit(0)
    } catch {
        print(error as NSError)
        exit(1)
    }
}
app.run()
