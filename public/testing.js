import {checkTarget,fields,loadPlan} from './load-plan.js'
import {generateTests,inferShape} from './generate-tests.js'

const $ = selector=>document.querySelector(selector)
const command = (body,signal)=>fetch('/load',{
  method:'POST',headers:{'Content-Type':'application/json','X-CuyMan':$('meta[name=cuyman]').content},
  body:JSON.stringify(body),signal
})

async function readProgress(response,render) {
  if (!response.ok) throw Error((await response.json()).error ?? 'No se pudo iniciar la carga.')
  const reader=response.body.getReader()
  const decoder=new TextDecoder()
  let pending='',finished=false
  try {
    while (true) {
      const {done,value}=await reader.read()
      if (done) break
      pending+=decoder.decode(value,{stream:true})
      const lines=pending.split('\n')
      pending=lines.pop()
      for (const line of lines) {
        const report=JSON.parse(line)
        if (report.error) throw Error(report.error)
        finished=report.state!=='running'
        render(report)
      }
    }
    if (!finished) throw Error('Se interrumpió la conexión antes de completar la carga.')
  } finally {reader.releaseLock()}
}

function generator({request,result,apply}) {
  const cases = request.responseCases ?? []
  const sample = result?.json && result.text.length<=512000 ? result.text : ''
  const defaultSource = result ? 'observed' : cases.length ? '0' : 'custom'
  const host=$('#qaGenerator')
  host.innerHTML=`<div class="toolLine">
    <label>Generar desde<select id="qaSource">
      ${result?'<option value="observed">Última respuesta · '+result.status+'</option>':''}
      ${cases.map((c,i)=>`<option value="${i}">Contrato · HTTP ${c.status}${c.status>=400?' · Error':''}</option>`).join('')}
      <option value="custom">Ejemplo manual</option>
    </select></label>
    <label>Estado esperado<input id="qaStatus" type="number" min="100" max="599"></label>
    <label>Tiempo máximo (ms)<input id="qaBudget" type="number" min="1" max="120000" placeholder="Opcional"></label>
    </div>
    <label id="qaSampleBox">Ejemplo JSON opcional<textarea id="qaSample" spellcheck="false" placeholder='{"id": 1, "nombre": "Ejemplo"}'></textarea></label>
    <div class="toolLine">
      <label class="toolCheck"><input type="checkbox" id="qaShape">Validar estructura JSON</label>
      <label class="toolCheck"><input type="checkbox" id="qaMime">Comprobar Content-Type JSON</label>
    </div>
    <p id="qaExplain"></p>
    <details open><summary>Vista previa del script posterior</summary><pre id="qaPreview"></pre></details>
    <p class="danger" id="qaError" role="alert"></p>
    <div class="toolEnd"><button type="button" id="qaClone" class="outline">Crear caso aparte</button>
    <button type="button" id="qaAdd" class="primary">Añadir al script</button></div>
    <p>Al añadir, se conservan tus pruebas. Un caso aparte abre un borrador con sus propias validaciones. Ajusta los datos para provocar el resultado esperado y guarda los cambios. Nada se envía desde aquí.</p>`
  const source=$('#qaSource'),status=$('#qaStatus'),body=$('#qaSample')
  const shape=$('#qaShape'),mime=$('#qaMime'),budget=$('#qaBudget')
  source.value=defaultSource
  let code
  function preview() {
    const c=cases[source.value]
    const acceptsBody=request.method!=='HEAD' && ![204,205,304].includes(status.valueAsNumber)
    shape.disabled=!acceptsBody || !!c && !c.json
    mime.disabled=shape.disabled || !shape.checked
    $('#qaError').textContent=''
    code=''
    try {
      const json=!shape.disabled && shape.checked
      let rule=c?.rule
      if (json && !c && body.value.trim()) {
        let value
        try {value=JSON.parse(body.value)} catch {throw Error('El ejemplo no es JSON válido.')}
        rule=inferShape(value)
      }
      code=generateTests({status:status.valueAsNumber,json,rule,contentType:mime.checked,
        thresholdMs:budget.value===''?undefined:budget.valueAsNumber})
    } catch(error) {$('#qaError').textContent=error.message}
    $('#qaPreview').textContent=code
    $('#qaAdd').disabled=$('#qaClone').disabled=!code
  }
  function choose() {
    const c=cases[source.value]
    const observed=source.value==='observed'
    status.value=c?.status ?? (observed?result.status:200)
    status.disabled=!!c
    $('#qaSampleBox').hidden=!!c || request.method==='HEAD'
    body.value=observed?sample:''
    shape.checked=c?.json ?? !!body.value
    mime.checked=shape.checked
    $('#qaExplain').textContent=c?
      'Se usan los tipos y campos obligatorios declarados para este estado. Para probar un error, revisa el escenario en una copia.':
      'Las claves presentes en todos los objetos de la muestra se consideran obligatorias. Solo se copian nombres y tipos. Revisa la vista previa antes de compartir el script.'
    preview()
  }
  source.onchange=choose
  body.oninput=()=>{shape.checked=!!body.value.trim();preview()}
  for (const field of [status,budget,shape,mime]) field.oninput=preview
  for (const id of ['qaAdd','qaClone']) $('#'+id).onclick=()=>{
    try {apply(code,status.valueAsNumber,id==='qaClone')}
    catch(error) {$('#qaError').textContent=error.message}
  }
  choose()
}

const states = {running:'En curso',completed:'Finalizada',cancelled:'Cancelada',deadline:'Límite de tiempo'}
function display(report,esc) {
  const {stats:s,plan,state}=report
  const duration=ms=>ms==null?'—':ms+' ms'
  const tiles=[
    ['Peticiones/s',s.rps],['Errores',s.errors+' · '+s.errorPercent+' %'],['Tiempo total',(s.elapsedMs/1000).toFixed(2)+' s'],
    ['Media',duration(s.mean)],['p50',duration(s.p50)],['p90',duration(s.p90)],
    ['p95',duration(s.p95)],['p99',duration(s.p99)],['Máximo',duration(s.max)]
  ]
  const grade=state==='completed'?(report.ok?' · Objetivo cumplido':' · Revisar resultados'):''
  const outcomes=Object.entries(s.statuses).map(([status,count])=>{
    const label=({network:'Transporte',size:'Tamaño excedido',timeout:'Tiempo agotado'})[status] ?? 'HTTP '+status
    return `<div><span>${esc(label)}</span><progress value="${count}" max="${s.count}"></progress><b>${count}</b></div>`
  })
  $('#loadResult').innerHTML=`<div class="toolLine"><strong role="status">${states[state]}${grade}</strong>
    <b>${s.count} / ${plan.total}</b></div><progress value="${s.count}" max="${plan.total}"></progress>
    <div class="loadTiles">${tiles.map(([k,v])=>`<div>${k}<strong>${v}</strong></div>`).join('')}</div>
    <div class="loadOutcomes">${outcomes.join('')}</div>
    <p>${s.slow} por encima de ${plan.thresholdMs} ms. El objetivo exige p95 dentro del límite y cero errores.</p>`
}

function performancePanel({prepareTarget,download,esc,hasScripts}) {
  const host=$('#qaLoad')
  let payload
  try {
    payload=prepareTarget()
    checkTarget(payload)
  } catch (error) {
    host.textContent=error.message
    return
  }
  const target=new URL(payload.url)
  host.innerHTML=`<div class="toolEndpoint">${esc(payload.method+' '+target.origin+target.pathname+(target.search?'?…':''))}</div>
    <p>Se repite la petición actual con sus variables ya resueltas. ${hasScripts?'Esta solicitud tiene scripts. ':''}La carga omite scripts, pruebas y redirecciones. Duración máxima de dos minutos.</p>
    <div class="loadInputs">${Object.entries(fields).map(([key,f])=>`<label>${f.label}<input type="number" id="load-${key}" min="${f.min}" max="${f.max}" value="${f.initial}"></label>`).join('')}</div>
    <p id="loadTotal"></p>
    <label class="toolCheck"><input type="checkbox" id="loadConsent">Tengo permiso para probar este servicio.${['GET','HEAD','OPTIONS'].includes(payload.method)?'':' Entiendo que cada envío puede modificar datos.'}</label>
    <div class="toolEnd"><button type="button" id="loadDownload" class="outline" hidden>Exportar JSON</button>
    <button type="button" id="loadStop" class="outline danger" hidden>Detener</button>
    <button type="button" id="loadStart" class="primary">Iniciar carga</button></div>
    <p id="loadError" role="alert" class="danger"></p><div id="loadResult" class="toolStack"></div>`
  const controls=Object.keys(fields).map(key=>[key,$('#load-'+key)])
  const consent=$('#loadConsent'),start=$('#loadStart'),stop=$('#loadStop'),save=$('#loadDownload')
  const modal=$('#modal'),error=$('#loadError')
  const plan=()=>loadPlan(Object.fromEntries(controls.map(([k,input])=>[k,input.valueAsNumber])))
  function refresh() {
    start.disabled=true
    error.textContent=''
    try {
      const config=plan()
      $('#loadTotal').textContent=`${config.total} peticiones · ${config.users} usuarios × ${config.iterations} envíos.${config.total>1?' Se usarán las mismas credenciales en todas las peticiones.':''}`
      start.disabled=!consent.checked
    } catch(e) {$('#loadTotal').textContent='';error.textContent=e.message}
  }
  for (const [,input] of controls) input.oninput=()=>{consent.checked=false;refresh()}
  consent.onchange=refresh
  refresh()
  start.onclick=async()=>{
    if (!consent.checked || start.hidden) return
    const config=plan()
    const id=crypto.randomUUID()
    const controller=new AbortController()
    const close=()=>{if (!modal.open || !host.isConnected) controller.abort()}
    modal.addEventListener('close',close)
    stop.hidden=stop.disabled=false
    save.hidden=start.hidden=true
    $('#loadResult').replaceChildren()
    for (const input of [consent,$('#qaGenerateTab'),...controls.map(([,el])=>el)]) input.disabled=true
    stop.onclick=async()=>{
      stop.disabled=true
      try {
        const response=await command({id,action:'stop'})
        if (!response.ok) controller.abort()
      } catch {controller.abort()}
    }
    try {
      const response=await command({action:'start',id,plan:config,payload,confirmed:true},controller.signal)
      await readProgress(response,report=>{
        if (!host.isConnected || controller.signal.aborted) return
        display(report,esc)
        if (report.samples) {
          save.hidden=false
          save.onclick=()=>download('carga-cuyman.json',JSON.stringify(report,null,2))
        }
      })
    } catch(e) {
      controller.abort()
      error.textContent=e.name==='AbortError'?'Carga detenida.':e.message
    } finally {
      modal.removeEventListener('close',close)
      if (host.isConnected) {
        for (const input of [consent,$('#qaGenerateTab'),...controls.map(([,el])=>el)]) input.disabled=false
        stop.hidden=true
        consent.checked=false
        start.hidden=false
        start.disabled=true
      }
    }
  }
}

export function testingDialog(options) {
  options.dialog('Pruebas · '+options.request.name,`<div class="toolStack wideTool" id="qaPanel">
    <div class="toolLine"><button type="button" id="qaGenerateTab">Generar pruebas</button>
      <button type="button" id="qaLoadTab">Prueba de carga</button></div>
    <div id="qaGenerator" class="toolStack"></div><div id="qaLoad" class="toolStack" hidden></div>
    </div>`)
  let ready=false
  function select(load) {
    $('#qaGenerator').hidden=load
    $('#qaLoad').hidden=!load
    $('#qaGenerateTab').classList.toggle('selectedTool',!load)
    $('#qaLoadTab').classList.toggle('selectedTool',load)
    if (load && !ready) {performancePanel(options);ready=true}
  }
  $('#qaGenerateTab').onclick=()=>select(false)
  $('#qaLoadTab').onclick=()=>select(true)
  generator(options)
  select(false)
}
