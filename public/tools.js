import {differences} from './diff.js'
import {methods,request} from './model.js'

const $=s=>document.querySelector(s)
const escape=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const vault=window.webkit?.messageHandlers?.cuymanVault
const btn=(id,text,style='outline')=>`<button type="button" class="${style}" id="${id}">${text}</button>`
const check=(id,text)=>`<label class="toolCheck"><input type="checkbox" id="${id}">${text}</label>`
const message=e=>e?.message??String(e)
const bind=(id,fn)=>$(id).onclick=async e=>{
  const button=e.currentTarget
  button.disabled=true
  try {await fn()} catch(error) {
    if (button.isConnected) {
      const box=$('.dialogError')
      box.hidden=false
      box.textContent=message(error)
    }
  } finally {button.disabled=false}
}

export async function toolRequest(path,input) {
  const res=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json',
    'X-CuyMan':$('meta[name=cuyman]').content},body:JSON.stringify(input)})
  const result=await res.json()
  if (!res.ok) throw Error(result.error || 'No se pudo completar la operación.')
  return result
}

export async function authorize(payload) {
  if (!payload.vault) return
  if (!vault) throw Error('Esta solicitud usa el Llavero. Ábrela en la app de CuyMan para Mac.')
  const origin=new URL(payload.url).origin
  payload.vault.ticket=await vault.postMessage({action:'authorize',name:payload.vault.name,origin})
}

export function vaultDialog({dialog,origin,use,auth,notify}) {
  if (!vault) return notify('El Llavero está disponible en la app de CuyMan para macOS.')
  dialog('Llavero de macOS',`<div class="toolStack" id="vaultBox">
    <p>Elige un secreto para esta solicitud o guarda uno nuevo. Solo se usará en el destino autorizado.</p>
    <div id="vaultList">Consultando el Llavero…</div>
    <div class="toolLine"><label>Nombre<input id="vaultName" placeholder="token-qa" maxlength="64"></label>
    <label>Origen permitido<input id="vaultOrigin" value="${escape(origin)}" placeholder="https://api.ejemplo.com"></label></div>
    <label>Token o contraseña<input id="vaultValue" autocomplete="new-password" type="password"></label>
    <p>Usa HTTPS o un servidor local. La colección guarda únicamente el nombre. Para renovar un secreto usa el mismo nombre y destino.</p>
    <div class="toolEnd">${btn('vaultSave','Guardar y usar','primary')}</div></div>`)
  const password=$('#vaultValue')
  $('#modal').addEventListener('close',()=>{password.value=''},{once:true})
  const apply=name=>{use('{{vault:'+name+'}}');$('#modal').close();notify('Llavero · '+name+' · '+(auth==='basic'?'Basic':'Bearer'))}
  async function list() {
    const box=$('#vaultList')
    const rows=await vault.postMessage({action:'list'})
    if (!box.isConnected) return
    box.innerHTML=rows.map(({name,origin},i)=>`<div class="secretRow"><div><strong>${escape(name)}</strong><small>${escape(origin)}</small></div>
      ${btn('useSecret'+i,'Usar')}${btn('removeSecret'+i,'Eliminar','danger')}</div>`).join('') || '<p>Aún no hay secretos de CuyMan.</p>'
    rows.forEach(({name,origin},i)=>{
      bind('#useSecret'+i,()=>apply(name))
      const remove=$('#removeSecret'+i)
      bind('#removeSecret'+i,async()=>{
        if (!remove.dataset.confirm) {remove.dataset.confirm='yes'; remove.textContent='Confirmar borrado';return}
        await vault.postMessage({action:'remove',name})
        await list()
      })
    })
  }
  bind('#vaultSave',async()=>{
    const name=$('#vaultName').value.trim(), value=$('#vaultValue').value
    if (!/^[\w.-]{1,64}$/.test(name)||!value) throw Error('Usa un nombre sin espacios y escribe el secreto.')
    const dest=new URL($('#vaultOrigin').value)
    if (dest.pathname!=='/' || dest.search || dest.hash || dest.username || dest.password) throw Error('Indica solo el origen, sin ruta ni credenciales.')
    const existing=await vault.postMessage({action:'list'})
    const save=$('#vaultSave')
    if (!save) return
    if (existing.some(row=>row.name===name) && save.dataset.replace!==name) {
      save.textContent='Confirmar reemplazo de '+name
      save.dataset.replace=name
      return
    }
    await vault.postMessage({action:'save',name,value,origin:dest.origin})
    if (save.isConnected) apply(name)
  })
  list().catch(e=>notify(message(e)))
}

export function compareDialog({dialog,envs,selected,method,url,run,editEnv,scripts}) {
  const order=[...envs].sort((a,b)=>Number(b.id===selected)-Number(a.id===selected))
  dialog('Comparar entornos',`<div class="toolStack wideTool" id="compareBox">
    <strong class="toolEndpoint">${escape(method)} · ${escape(url)}</strong>
    <p>El primer entorno marcado será la referencia. Cada envío usa una copia independiente de las variables.</p>
    <div class="envChoices">${order.map((e,i)=>check('cmp'+i,escape(e.name))).join('')}${btn('manageCompare','Gestionar entornos','')}</div>
    <p>Se enviará una solicitud real por entorno.${scripts?' Se ejecutarán los scripts activados, incluidas las solicitudes secundarias.':''}</p>
    ${!['GET','HEAD','OPTIONS'].includes(method)||scripts?check('cmpConsent','Confirmo los envíos y sus posibles cambios en los servicios.'):''}
    <div class="toolEnd"><span id="cmpProgress" role="status"></span>${btn('cmpStart','Comparar respuestas','primary')}</div>
    <div id="cmpResults"></div></div>`)
  $('#cmp0').checked=true
  if (order.length===2) $('#cmp1').checked=true
  const start=$('#cmpStart'),box=$('#cmpResults'),progress=$('#cmpProgress')
  let cancel
  $('#manageCompare').onclick=editEnv
  $('#modal').addEventListener('close',()=>cancel?.abort(),{once:true})
  start.onclick=async()=>{
    if (cancel) {cancel.abort();return}
    const targets=order.filter((_,i)=>$('#cmp'+i).checked)
    if (targets.length<2 || targets.length>8) {progress.textContent='Elige entre 2 y 8 entornos.';return}
    if ($('#cmpConsent') && !$('#cmpConsent').checked) {progress.textContent='Confirma los envíos para continuar.';return}
    cancel=new AbortController()
    start.textContent='Cancelar'
    const inputs=$('#compareBox').querySelectorAll('input,#manageCompare')
    inputs.forEach(x=>x.disabled=true)
    box.replaceChildren()
    const results=[]
    for (const env of targets) {
      progress.textContent='Consultando '+env.name+'…'
      try {results.push({...await run(env,cancel),name:env.name})}
      catch(e) {results.push({name:env.name,error:message(e)})}
      if (cancel.signal.aborted || !box.isConnected) break
    }
    progress.textContent=cancel.signal.aborted?'Comparación cancelada':targets.length+' entornos'
    inputs.forEach(x=>x.disabled=false)
    cancel=null
    start.textContent='Comparar de nuevo'
    const [first]=results
    const show=v=>{
      if (v===undefined) return 'Ausente'
      const text=JSON.stringify(v)
      return escape(text.length>1200?text.slice(0,1200)+'…':text)
    }
    box.innerHTML=results.map((r,i)=>{
      const diff=i && !first.error && !r.error?differences(first.text,r.text):null
      const status=r.error?'Error':`HTTP ${r.status} · ${r.ms} ms · ${r.size} B`
      const badge=!i?'Referencia':!diff?'Sin comparación':diff.rows.length||diff.truncated?diff.rows.length+(diff.truncated?'+':'')+' diferencias':'Cuerpo idéntico'
      return `<section class="compareResult"><div class="toolLine"><strong>${escape(r.name)}</strong>
        <span class="${r.error || r.status!==first.status?'danger':'muted'}">${status}</span><b>${badge}</b></div>
        ${r.error?`<p class="danger">${escape(r.error)}</p>`:`<details><summary>Ver respuesta</summary><pre>${escape((r.pretty??r.text).slice(0,64000))}</pre></details>`}
        ${diff?.rows.length?`<table><thead><tr><th>Ruta</th><th>${escape(first.name)}</th><th>${escape(r.name)}</th></tr></thead><tbody>${diff.rows.map(d=>
          `<tr><td>${escape(d.path)}<small>${d.kind}</small></td><td>${show(d.left)}</td><td>${show(d.right)}</td></tr>`).join('')}</tbody></table>`:''}</section>`
    }).join('')
  }
}

export async function mockDialog({dialog,notify,use,copy}) {
  const call=(action,data)=>toolRequest('mock',{action,...data})
  const state=await call('status')
  const fresh=()=>({method:'GET',path:'/usuarios/:id',status:200,delay:0,json:true,body:'{\n  "id": 1,\n  "nombre": "Cuyturo"\n}'})
  let rows=state.rows.length?state.rows:[fresh()], current=0
  dialog('Servidor simulado',`<div class="toolStack wideTool" id="mockBox">
    <div class="toolLine"><span id="mockAddress"></span><label>Puerto<input id="mockPort" type="number" min="0" max="65535" value="0"></label>
      ${btn('mockStop','Detener','danger')}${btn('mockStart','Iniciar','primary')}</div>
    <p>Solo en esta Mac. El puerto 0 elige uno libre. Las rutas y las respuestas se mantienen en memoria hasta detener el servidor o cerrar CuyMan.</p>
    <div class="toolSplit"><div><div id="mockRoutes"></div>${btn('mockAdd','+ Añadir ruta')}</div><div class="toolStack">
      <div class="toolLine"><label>Método<select id="mockMethod">${methods.map(m=>`<option>${m}</option>`).join('')}</select></label>
      <label>Ruta<input id="mockPath" placeholder="/usuarios/:id"></label></div>
      <div class="toolLine"><label>Estado HTTP<input id="mockStatus" type="number" min="200" max="599"></label>
      <label>Demora en ms<input id="mockDelay" type="number" min="0" max="60000"></label>${check('mockJson','JSON')}</div>
      <label>Respuesta<textarea id="mockBody" spellcheck="false"></textarea></label>
      <div class="toolLine">${btn('mockRemove','Eliminar ruta','danger')}${btn('mockCopy','Copiar URL')}${btn('mockUse','Crear solicitud')}</div>
    </div></div><div class="toolLine"><strong>Últimas llamadas</strong>${btn('mockRefresh','Actualizar','')}</div><div id="mockHits"></div></div>`)
  const fields=['method','path','status','delay','json','body']
  const field=k=>$('#mock'+k[0].toUpperCase()+k.slice(1))
  const changed=()=>JSON.stringify(rows)!==JSON.stringify(state.rows)
  function routeList() {
    $('#mockRoutes').innerHTML=rows.map((r,i)=>`<button type="button" data-route-index="${i}" class="${i===current?'selectedTool':''}"><b>${escape(r.method)}</b> ${escape(r.path)}</button>`).join('')
    $('#mockRoutes').querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{current=i;draw()})
    $('#mockRemove').disabled=rows.length===1
    $('#mockCopy').disabled=$('#mockUse').disabled=!state.origin||changed()
  }
  function draw() {
    const running=!!state.origin
    $('#mockAddress').textContent=state.origin||'Servidor detenido'
    $('#mockPort').disabled=running
    if (running) $('#mockPort').value=new URL(state.origin).port
    $('#mockStop').hidden=!running
    $('#mockStart').textContent=running?'Aplicar cambios':'Iniciar servidor'
    $('#mockHits').textContent=state.hits.length?state.hits.map(h=>new Date(h.time).toLocaleTimeString()+'   '+h.method+' '+h.path+'  ·  '+h.status).join('\n'):'Aún no hay llamadas.'
    for (const k of fields) {
      const el=field(k)
      const prop=k==='json'?'checked':'value'
      el[prop]=rows[current][k]
      el.oninput=()=>{
        rows[current][k]=el.type==='number'?el.valueAsNumber:el[prop]
        routeList()
      }
    }
    routeList()
  }
  async function command(action) {
    const next=await call(action,{port:Number($('#mockPort').value),rows})
    if (!$('#mockBox')) return
    Object.assign(state,next)
    if (action==='start') {
      current=state.rows.findIndex(r=>r.path===rows[current].path && r.method===rows[current].method)
      if (current<0) current=0
      rows=structuredClone(next.rows)
    }
    $('.dialogError').hidden=true
    draw()
  }
  for (const action of ['start','stop','status']) bind(action==='status'?'#mockRefresh':action==='stop'?'#mockStop':'#mockStart',()=>command(action))
  $('#mockAdd').onclick=()=>{rows.push({...fresh(),path:'/ruta-'+(rows.length+1)});current=rows.length-1;draw()}
  $('#mockRemove').onclick=()=>{rows.splice(current,1);current=0;draw()}
  const address=()=>state.origin+rows[current].path.replace(/\/:[^/]+/g,'/1')
  $('#mockCopy').onclick=()=>{const url=address();$('#modal').close();copy(url)}
  $('#mockUse').onclick=()=>{const r=rows[current];$('#modal').close();use(request('Simulación '+r.path,r.method,address()))}
  rows=structuredClone(rows)
  draw()
}

export function debugDialog({dialog,flow,points,redraw}) {
  const nodes=flow.nodes
  const name=id=>nodes.find(n=>n.id===id)?.name || ''
  const bash=nodes.filter(n=>n.type==='bash')
  dialog('Depurar · '+flow.name,`<div class="toolStack wideTool" id="debugBox">
    <p>Pausa antes del primer paso. Marca los pasos donde quieras detenerte al continuar. Una lista se ejecuta como un paso con su concurrencia habitual.</p>
    <div class="toolSplit"><div><strong>Puntos de interrupción</strong><div id="debugNodes">${nodes.map((n,i)=>check('break'+i,escape(n.name))).join('')}</div></div>
      <div class="toolStack"><strong id="debugState">Listo para depurar</strong>
      <div id="debugInfo">${bash.length?bash.map(n=>`<strong>${escape(n.name)}</strong><pre>${escape(n.command)}</pre>`).join(''):''}
      <p>Se ejecutará una copia del flujo con llamadas reales, sin activar ni cambiar su cron. La sesión se descarta al cerrar.</p>
      ${bash.length?check('debugBash','He revisado los comandos y autorizo su ejecución local.'):''}</div>
      <div class="toolLine">${btn('dbgStart','Iniciar depuración','primary')}${btn('dbgStep','Paso a paso','primary')}${btn('dbgContinue','Continuar')}${btn('dbgStop','Detener','danger')}</div>
      <div id="debugTrace"></div></div></div></div>`)
  const root=$('#debugBox')
  let session,timer,closed=false,busy=false
  const labels={running:'Ejecutando',paused:'En pausa',success:'Finalizado',error:'Error',cancelled:'Detenido',skipped:'Omitido',recovered:'Recuperado',retrying:'Reintentando'}
  const call=(action,data)=>toolRequest('debug',{action,id:session?.id,pause:session?.pause,points:[...points],...data})
  nodes.forEach((n,i)=>{
    const el=$('#break'+i)
    el.checked=points.has(n.id)
    el.onchange=()=>{if (el.checked) points.add(n.id); else points.delete(n.id);redraw()}
  })
  function controls() {
    const active=['paused','running'].includes(session?.state)
    $('#dbgStart').hidden=!!session
    $('#dbgStep').hidden=$('#dbgContinue').hidden=!active
    $('#dbgStop').hidden=!active
    $('#dbgStep').disabled=$('#dbgContinue').disabled=busy || session?.state!=='paused'
    $('#dbgStart').disabled=$('#dbgStop').disabled=busy
  }
  function render() {
    const s=session, info=s.inspection
    $('#debugState').textContent=labels[s.state]+(s.node?' · '+name(s.node):'')
    nodes.forEach((n,i)=>$('#break'+i).parentElement.classList.toggle('selectedTool',n.id===s.node))
    $('#debugInfo').innerHTML=info?info.error?`<p>${escape(info.error)}</p>`:
      `<p>Variables de entrada${info.count>1?' · '+info.count+' elementos, vista de los primeros '+info.vars.length:''}</p>
      <pre>${escape(JSON.stringify(info.count===1?info.vars[0]:info.vars,null,2))}</pre>`:escape(s.error||'')
    $('#debugTrace').innerHTML=[...s.trace??[]].reverse().map((r,i)=>`<details ${!i?'open':''}>
      <summary>${escape(name(r.node))} ${r.iteration?' · #'+r.iteration:''} · ${labels[r.status]} ${r.code??''} · ${r.ms} ms</summary>
      <pre>${escape(r.output||'Sin salida')}</pre></details>`).join('')
  }
  async function action(op) {
    if (busy||closed) return
    clearTimeout(timer)
    busy=true
    controls()
    try {
      const next=await call(op,op==='start'?{flow,bash:!!$('#debugBash')?.checked}:undefined)
      session=next
      if (closed || !root.isConnected) {if (next.id) await call('stop');return}
      $('.dialogError').hidden=true
      render()
    } catch(e) {
      if (!closed) { $('.dialogError').hidden=false;$('.dialogError').textContent=message(e) }
    } finally {
      busy=false
      if (!closed && root.isConnected) {
        controls()
        if (session?.state==='running'||session?.state==='paused') timer=setTimeout(()=>action('status'),session.state==='running'?400:45000)
      }
    }
  }
  for (const op of ['Start','Step','Continue','Stop']) $('#dbg'+op).onclick=()=>action(op.toLowerCase())
  $('#modal').addEventListener('close',()=>{
    closed=true
    clearTimeout(timer)
    if (session?.id) call('stop').catch(()=>{})
  },{once:true})
  controls()
}
