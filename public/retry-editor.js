import {loopField,requirements} from './flow-vars.js'

const $=selector=>document.querySelector(selector)
const pretty=value=>JSON.stringify(value,null,2)
const formatCode=status=>status==null?'—':status===-1?'Error':String(status)

export function retryEditor({groups,preferred,flow,api,apply,dialog,esc,time,option,notify,modeLabel}) {
  const drafts=new Map()
  let group,rows=[],selected=new Set(),active,version=0,busy=false
  dialog('Reejecutar fallidos',`<label>Servicio y ejecución<select id="wfBatch">
    ${groups.map(g=>option(g.id,g.name+' · '+time(g.time)+' · '+g.count+(g.count===1?' fallido':' fallidos'),preferred)).join('')}
    </select></label>
    <div id="wfBatchInfo"></div>
    <div id="retryEditor">
      <section class="retryList"><label><input type="checkbox" id="retryAll">Seleccionar todos<span id="retryCount"></span></label>
        <div id="retryRows"></div></section>
      <section id="retryDetail"></section>
    </div>
    <p id="retryHint">Solo se enviarán las filas marcadas, con sus cambios. Las demás seguirán pendientes con sus datos anteriores. Revisa que la operación se pueda repetir.</p>`,
    'Reejecutar selección',()=>{send();return false})
  const modal=$('#modal'),form=$('#dialogForm'),submit=form.querySelector('.primary')
  const select=$('#wfBatch'),all=$('#retryAll'),list=$('#retryRows'),detail=$('#retryDetail')
  form.addEventListener('input',()=>{ form.querySelector('.dialogError').hidden=true })
  const current=v=>v===version && modal.open && form.isConnected
  const draft=pos=>drafts.get(group.id)?.get(pos)
  function counts() {
    all.disabled=!rows.length || busy
    all.checked=!!rows.length && selected.size===rows.length
    all.indeterminate=!!selected.size && selected.size<rows.length
    $('#retryCount').textContent=selected.size+'/'+rows.length
    submit.disabled=!selected.size || busy
    submit.textContent=busy?'Enviando…':'Reejecutar selección ('+selected.size+')'
  }
  function rowState(position) {
    const el=list.querySelector('[data-row="'+position+'"]')
    const d=draft(position)
    const marker=el.querySelector('small')
    marker.textContent=d?.invalid?'JSON inválido':d?'Editado':el.hasAttribute('data-incomplete')?'Faltan datos':''
    marker.hidden=!marker.textContent
    marker.classList.toggle('invalid',!!d?.invalid)
  }
  function renderRows() {
    list.innerHTML=rows.map(r=>`<div data-row="${r.position}" ${r.incomplete?'data-incomplete':''}>
      <input type="checkbox" aria-label="Seleccionar elemento ${r.position}" ${selected.has(r.position)?'checked':''}>
      <button type="button"><span>Elemento ${r.position}</span><b>${esc(formatCode(r.status))}</b>
        <small hidden></small></button></div>`).join('')
    for (const r of rows) if (r.incomplete || draft(r.position)) rowState(r.position)
    counts()
  }
  all.onchange=()=>{
    selected=new Set(all.checked?rows.map(r=>r.position):[])
    list.querySelectorAll('input').forEach(input=>{input.checked=all.checked})
    counts()
  }
  list.onchange=e=>{
    const pos=Number(e.target.closest('[data-row]').dataset.row)
    if (e.target.checked) selected.add(pos)
    else selected.delete(pos)
    counts()
  }
  list.onclick=e=>{
    const button=e.target.closest('button')
    if (button) show(Number(button.closest('[data-row]').dataset.row))
  }
  async function show(position) {
    active=position
    const v=++version
    list.querySelector('.active')?.classList.remove('active')
    const row=list.querySelector('[data-row="'+position+'"]')
    row.classList.add('active')
    row.scrollIntoView({block:'nearest'})
    detail.textContent='Cargando elemento…'
    try {
      const {failure:f,item,editable}=await api('failures',{id:flow.id,group:group.id,position})
      if (!current(v)) return
      const n=flow.nodes.find(n=>n.id===group.node)
      const bindings=n?requirements(n).map(i=>loopField(n.bindings?.[i.key],n.forEach)).filter(Boolean):[]
      const initial=pretty(item)
      detail.innerHTML=`<div class="retryTitle"><strong>Elemento ${position} de ${group.total}</strong>
        ${f?`<b>${esc(formatCode(f.status))}</b><span>${f.ms} ms · Intento ${f.attempt}</span>`:''}</div>
        <p class="retryReason">${esc(f?.message || 'Este lote anterior no conserva el detalle del fallo.')}</p>
        <nav><button type="button" data-view="item">JSON del elemento</button>
          <button type="button" data-view="request">Solicitud</button><button type="button" data-view="response">Respuesta</button></nav>
        <div class="retryInput">
          ${editable?`<textarea id="retryJson" aria-label="JSON del elemento ${position}" spellcheck="false"></textarea>
            <div class="retryTools"><span id="retryValidation" role="status"></span>
            <button type="button" id="retryFormat">Formatear</button><button type="button" id="retryReset">Restaurar</button></div>
            <p>${bindings.length?'Campos vinculados · '+esc(bindings.join(', '))+'.':'Este paso no usa campos individuales del elemento.'} ${initial.includes('"***"')?'Conserva los valores ocultos con ***.':''}</p>`:
            '<p>Este lote permite repetir las entradas originales, pero no contiene el JSON para editarlo.</p>'}
        </div><pre id="retryRead" hidden></pre>`
      const read=$('#retryRead')
      const views=detail.querySelectorAll('[data-view]')
      for (const b of views) b.onclick=()=>{
        for (const other of views) other.setAttribute('aria-pressed',String(other===b))
        const key=b.dataset.view
        detail.querySelector('.retryInput').hidden=key!=='item'
        read.hidden=key==='item'
        read.textContent=key==='item'?'':pretty(f?.[key]) ?? 'No hay datos guardados.'
      }
      views[0].click()
      if (!editable) return
      const input=$('#retryJson'),validation=$('#retryValidation')
      input.value=draft(position)?.text ?? initial
      input.oninput=()=>{
        const text=input.value
        let invalid=false
        try { JSON.parse(text) } catch { invalid=true }
        const changes=drafts.get(group.id)
        if (initial===text) changes.delete(position)
        else changes.set(position,{text,invalid})
        validation.textContent=invalid?'JSON inválido':initial===text?'Sin cambios':'JSON válido'
        validation.classList.toggle('invalid',invalid)
        rowState(position)
        $('#retryReset').disabled=initial===text
        $('#retryFormat').disabled=invalid
      }
      $('#retryReset').onclick=()=>{input.value=initial;input.dispatchEvent(new Event('input',{bubbles:true}))}
      $('#retryFormat').onclick=()=>{input.value=pretty(JSON.parse(input.value));input.oninput()}
      input.oninput()
    } catch (e) { if (current(v)) detail.textContent=e.message }
  }
  select.onchange=async()=>{
    const v=++version
    group=groups.find(g=>g.id===select.value)
    if (!drafts.has(group.id)) drafts.set(group.id,new Map())
    selected=new Set()
    rows=[]
    renderRows()
    const n=flow.nodes.find(n=>n.id===group.node)
    const loop=n?.forEach
    $('#wfBatchInfo').innerHTML=`<b>${group.count} de ${group.total} elementos</b>${group.volatile?' · Solo en memoria':''}
      ${loop?`<span>${modeLabel(loop.concurrency)} · Reintentos automáticos · ${loop.retries ?? 0}${loop.retries?' · Espera '+(loop.retryDelayMs ?? 1000)+' ms':''}</span>`:''}
      <code>${esc(n?.type==='bash'?n.command:n?n.method+' '+n.url:'Paso no disponible')}</code>`
    detail.textContent='Cargando fallidos…'
    try {
      const {items}=await api('failures',{id:flow.id,group:group.id})
      if (!current(v)) return
      rows=items
      if (rows.length===1) selected.add(rows[0].position)
      renderRows()
      if (rows.length) show(rows[0].position)
    } catch (e) { if (current(v)) detail.textContent=e.message }
  }
  async function send() {
    if (busy || !selected.size) return
    const selection=[]
    for (const {position} of rows) {
      if (!selected.has(position)) continue
      const d=draft(position)
      if (d?.invalid) {
        if (active!==position) await show(position)
        $('#retryJson')?.focus()
        return notify('Corrige el JSON del elemento '+position+' antes de enviar.')
      }
      selection.push(d?{position,item:JSON.parse(d.text)}:{position})
    }
    busy=true
    counts()
    select.disabled=true
    $('#retryEditor').inert=true
    try {
      const data=await api('retry',{id:flow.id,group:group.id,selection})
      if (form.isConnected) modal.close()
      apply(data)
    } catch (e) {
      busy=false
      if (form.isConnected && modal.open) {
        select.disabled=false
        $('#retryEditor').inert=false
        counts()
        notify(e.message)
      }
    }
  }
  modal.addEventListener('close',()=>{if (!modal.open && form.isConnected) form.remove()},{once:true})
  select.onchange()
}
