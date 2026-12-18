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
        const until=async(fn,msg)=>{
          for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,30))}
          throw Error(msg+' · '+($('.dialogError')?.textContent||''))
        }
        const fill=(q,value)=>{const el=$(q);el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}))}
        const close=async()=>{$('#modal').close();await new Promise(r=>setTimeout(r,40))}
        $('[data-act=mock]').click()
        await until(()=>$('#mockStart'),'Servidor simulado')
        fill('#mockPath','/usuarios')
        $('#mockStart').click()
        await until(()=>$('#mockAddress').textContent.startsWith('http:'),'Inicio mock')
        const testOrigin=$('#mockAddress').textContent
        await close()
        $('[data-act=env]').click()
        $('[data-act=addEnv]').click()
        fill('#envName','QA simulado')
        fill('#vars input[placeholder="Variable"]','baseUrl')
        fill('#vars input[placeholder="Valor"]',testOrigin)
        $('#modal .primary').click()
        await new Promise(r=>setTimeout(r,40))
        $('[data-act=compare]').click()
        $('#cmpStart').click()
        await until(()=>$('.compareResult table'),'Comparador de entornos')
        check(document.querySelectorAll('.compareResult').length===2,'Faltan respuestas')
        await close()
        $('[data-act=mock]').click()
        await until(()=>$('#mockStop'),'No se abrió el mock')
        $('#mockStop').click()
        await until(()=>$('#mockStop').hidden,'No se detuvo el mock')
        await close()
        const transfer=new DataTransfer()
        transfer.items.add(new File([JSON.stringify({openapi:'3.0.2',info:{title:'Demo API'},
          servers:[{url:location.origin}],paths:{'/api/uuid':{get:{summary:'Ejemplo'}}}})],'demo.json'))
        $('#file').files=transfer.files
        $('#file').dispatchEvent(new Event('change'))
        await until(()=>$('.specList'),'Vista previa OpenAPI')
        $('#modal .primary').click()
        check($('#url').value.includes('{{openapiBaseUrl}}/api/uuid'),'Solicitud OpenAPI')
        $('#send').click()
        await until(()=>$('#result')?.textContent.includes('uuid'),'Se usó otro servidor al importar')
        $('#showFlows').click()
        for(let n=0;n<100 && !$('#wfFit');n++) await new Promise(r=>setTimeout(r,50))
        check($('.wfNode') && $('#wfFit'), 'No se abrió el canvas')
        $('.wfNode .breakpoint').click()
        $('#wfDebug').click()
        check($('#break0').checked,'No se guardó el punto de interrupción')
        $('#debugBash').checked=true
        $('#dbgStart').click()
        await until(()=>$('#debugState').textContent.startsWith('En pausa'),'Pausa inicial')
        $('#dbgStep').click()
        await until(()=>$('#debugInfo').textContent.includes('previousStatus'),'Variables de entrada')
        $('#dbgStop').click()
        await until(()=>$('#debugState').textContent.startsWith('Detenido'),'Detener depuración')
        await close()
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
        $('#wfCondition').click()
        $('[data-condition=refresh]').click()
        check($('[data-prop=tokenPath]').value==='access_token' && $('#wfCopy'),'No se puede configurar la renovación')
        $('#wfUndo').click()
        $('#wfParallel').click()
        check($('.wfNode[data-kind=join]') && $('#wfLines > path.parallel'),'No se insertó el bloque paralelo')
        $('#wfAddBranch').click()
        check($('.wfNode.selected [data-route=C]') && $('[data-nest=C]'),'Falta la tercera rama')
        $('[data-nest=C]').click()
        check(document.querySelectorAll('.wfNode[data-kind=join]').length===2,'Falta la unión interna')
        $('#wfAddBranch').click()
        check(document.querySelectorAll('#wfLines > path.parallel').length===6,'Faltan salidas anidadas')
        $('[data-remove-branch=B]').click()
        $('#modal .primary').click()
        check($('.wfNode.selected [data-route=C]') && !$('.wfNode.selected [data-route=B]'),'Cambió la clave de C')
        for (let k=0;k<5;k++) $('#wfUndo').click()
        for (const id of ['condition','parallel','refresh','combined','nested']) {
          $('#wfGuides').click()
          $('[data-guide='+id+']').click()
          check($('#wfInfo').textContent.includes('manual'),'Ejemplo programado por error')
          $('#wfRun').click()
          await until(()=>$('#wfEvents button strong.success') && $('#wfRun').textContent.includes('Ejecutar'),'No terminó '+id+' '+$('#wfEvents').textContent)
          check(!$('#wfEvents strong.error'),'Falló el ejemplo '+id)
          if (['refresh','combined'].includes(id)) check($('#wfEvents strong.recovered'),'Falta Recuperado')
        }
        $('#wfGuides').click()
        $('[data-guide=limits]').click()
        check($('#wfBranchLimit').value==='2','Falta el límite inicial')
        const limit=$('#wfBranchLimit')
        limit.value='1'
        limit.dispatchEvent(new Event('change'))
        check($('.wfNode.selected .wfNeeds').textContent.includes('secuencial'),'No se aplicó el límite')
        $('#wfUndo').click()
        check($('#wfBranchLimit').value==='2','No se recuperó el límite')
        $('#wfRun').click()
        await until(()=>!$('#wfNodeRetry').hidden && !$('#wfNodeRetry').disabled,'Faltan las ramas pendientes')
        $('#wfNodeRetry').click()
        check(document.querySelectorAll('#wfRetryChoices input').length===1 && $('#wfRetryChoices input').value==='B','La selección incluye ramas correctas')
        $('#modal .primary').click()
        await until(()=>$('#wfNodeRetry').hidden && $('#wfEvents button strong.success'),'No se recuperó la rama B')
        return 'WebKit · seis guías, límite y reintento selectivo, ramas dinámicas, paralelo anidado, 401, mock, comparación, OpenAPI, depuración · HTTP 200 · zoom, borradores, cURL, arrastre negativo, conexiones y flujo manual compartido'
        """, arguments: [:], in: nil, contentWorld: .page)
        print(result as? String ?? "OK")
        exit(0)
    } catch {
        print(error as NSError)
        exit(1)
    }
}
app.run()
