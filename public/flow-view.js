const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n))

// Las posiciones de los servicios siempre se guardan en unidades del diagrama.
export function zoomAt(view,scale,x,y) {
  const z=clamp(scale,.02,3)
  return {z,x:x-(x-view.x)*z/view.z,y:y-(y-view.y)*z/view.z}
}

export function fitView(nodes,width,height,maxZoom=1.5) {
  const left=Math.min(...nodes.map(n=>n.x)), top=Math.min(...nodes.map(n=>n.y))
  const right=Math.max(...nodes.map(n=>n.x))+232, bottom=Math.max(...nodes.map(n=>n.y))+160
  const z=clamp(Math.min((width-52)/(right-left),(height-52)/(bottom-top)),.02,maxZoom)
  return {z,x:(width-(left+right)*z)/2,y:(height-(top+bottom)*z)/2}
}

export function flowView(root,nodes,icon) {
  const $=s=>root.querySelector(s)
  const pane=$('#wfScroll'),canvas=$('#wfCanvas'),tools=$('#wfView')
  const control=(id,name,label)=>`<button id="${id}" title="${label}" aria-label="${label}">${icon(name,16)}</button>`
  tools.innerHTML=`<div class="wfScale">
    ${control('wfOut','minus','Alejar')}
    <button id="wfPercent" aria-label="Restablecer al 100 %" title="Restablecer al 100 %"></button>
    ${control('wfIn','plus','Acercar')}</div>
    ${control('wfFit','fit','Encuadrar todo el flujo')}
    ${control('wfPanel','panel','Mostrar u ocultar el editor del servicio')}
    ${control('wfExpand','expand','Ampliar canvas')}`
  let view={x:0,y:0,z:1}, fitting=false,drag,gesture
  const wide=()=>root.classList.contains('wfWide')
  const expand=$('#wfExpand'),panel=$('#wfPanel')
  function paint(next) {
    view=next
    canvas.style.transform=`translate(${view.x}px,${view.y}px) scale(${view.z})`
    const spacing=19*view.z
    const dots=spacing<9?spacing*Math.ceil(9/spacing):spacing
    pane.style.backgroundSize=dots+'px '+dots+'px'
    pane.style.backgroundPosition=view.x+'px '+view.y+'px'
    $('#wfPercent').textContent=Math.round(view.z*100)+'%'
    $('#wfIn').disabled=view.z>=3
    $('#wfOut').disabled=view.z<=.02
  }
  function zoom(z,x=pane.clientWidth/2,y=pane.clientHeight/2) {
    fitting=false
    paint(zoomAt(view,z,x,y))
  }
  function fit() {
    if (!pane.clientWidth || !pane.clientHeight) return
    fitting=true
    paint(fitView(nodes(),pane.clientWidth,pane.clientHeight))
  }
  function focus(node) {
    const x=view.x+node.x*view.z,y=view.y+node.y*view.z
    if (x<12 || y<12 || x+232*view.z>pane.clientWidth-12 || y+160*view.z>pane.clientHeight-12) {
      fitting=false
      paint({...view,x:pane.clientWidth/2-(node.x+116)*view.z,y:pane.clientHeight/2-(node.y+80)*view.z})
    }
  }
  function layout() {
    const active=wide()
    expand.innerHTML=icon(active?'shrink':'expand',16)+'<span>'+(active?'Restaurar':'Ampliar')+'</span>'
    expand.title=active?'Restaurar canvas (Esc)':'Ampliar canvas'
    expand.setAttribute('aria-label',expand.title)
    expand.setAttribute('aria-pressed',String(active))
    panel.setAttribute('aria-pressed',String(!root.classList.contains('wfNoPanel')))
  }
  function toggleWide() {
    const active=root.classList.toggle('wfWide')
    root.classList.toggle('wfNoPanel',active)
    layout()
    if (fitting) fit()
  }
  expand.onclick=toggleWide
  panel.onclick=()=>{
    root.classList.toggle('wfNoPanel')
    layout()
    if (fitting) fit()
  }
  $('#wfIn').onclick=()=>zoom(view.z*1.2)
  $('#wfOut').onclick=()=>zoom(view.z/1.2)
  $('#wfPercent').onclick=()=>zoom(1)
  $('#wfFit').onclick=fit

  function anchored(event,z) {
    const bounds=pane.getBoundingClientRect()
    zoom(z,event.clientX-bounds.left,event.clientY-bounds.top)
  }
  pane.addEventListener('wheel',e=>{
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault()
      if (!gesture) anchored(e,view.z*Math.exp(-clamp(e.deltaY*(e.deltaMode?16:1),-150,150)*.005))
    } else if (wide() || !matchMedia('(max-width:780px)').matches || e.deltaX) {
      e.preventDefault()
      fitting=false
      const unit=e.deltaMode?16:1
      paint({...view,x:view.x-e.deltaX*unit,y:view.y-e.deltaY*unit})
    }
  },{passive:false})
  // WebKit usa eventos de gesto para la pinza del trackpad.
  pane.addEventListener('gesturestart',e=>{e.preventDefault();gesture=view.z})
  pane.addEventListener('gesturechange',e=>{e.preventDefault();if (gesture) anchored(e,gesture*e.scale)})
  pane.addEventListener('gestureend',e=>{e.preventDefault();gesture=null})
  pane.onpointerdown=e=>{
    if (e.button!==0 || e.target.closest('.wfNode') || !e.isPrimary) return
    drag={x:e.clientX-view.x,y:e.clientY-view.y}
    pane.setPointerCapture(e.pointerId)
    pane.classList.add('panning')
  }
  pane.onpointermove=e=>{
    if (!drag || !pane.hasPointerCapture(e.pointerId)) return
    fitting=false
    paint({...view,x:e.clientX-drag.x,y:e.clientY-drag.y})
  }
  pane.onlostpointercapture=e=>{
    if (e.target!==pane) return
    drag=null
    pane.classList.remove('panning')
  }
  const keys=e=>{
    if (root.hidden || document.querySelector('dialog[open]')) return
    if (e.key==='Escape' && wide()) {toggleWide();return}
    if (e.target.closest('input,textarea,select,[contenteditable]') || e.altKey || e.metaKey || e.ctrlKey) return
    const id={'+':'wfIn','=':'wfIn','-':'wfOut','0':'wfPercent','1':'wfFit'}[e.key]
    if (id) {e.preventDefault();$('#'+id).click()}
  }
  document.addEventListener('keydown',keys)
  let width=pane.clientWidth,height=pane.clientHeight
  const observer=new ResizeObserver(()=>{
    if (!pane.clientWidth || !pane.clientHeight) return
    const dx=(pane.clientWidth-width)/2,dy=(pane.clientHeight-height)/2
    width=pane.clientWidth
    height=pane.clientHeight
    if (fitting) fit()
    else paint({...view,x:view.x+dx,y:view.y+dy})
  })
  observer.observe(pane)
  layout()
  const initial=fitView(nodes(),width,height,1)
  paint(initial)
  return {
    focus,fit,
    showPanel(){if (root.classList.contains('wfNoPanel')) panel.click()},
    point(e) {
      const rect=canvas.getBoundingClientRect()
      return {x:(e.clientX-rect.left)/view.z,y:(e.clientY-rect.top)/view.z}
    },
    destroy(){observer.disconnect();document.removeEventListener('keydown',keys)}
  }
}

// Una salida no puede volver al origen, ni siquiera por otra rama.
export function createsCycle(nodes,source,destination) {
  const byId=new Map(nodes.map(n=>[n.id,n]))
  const seen=new Set(),pending=[destination]
  while (pending.length) {
    const id=pending.pop()
    if (id===source) return true
    if (seen.has(id)) continue
    seen.add(id)
    const n=byId.get(id)
    if (n) pending.push(n.success,n.error)
  }
  return false
}

export function connectionPath(n,route,end) {
  const x=n.x+226,y=n.y+(route==='success'?111:139)
  const d=Math.max(40,Math.abs(end.x-x)*.45)
  return `M${x} ${y} C${x+d} ${y} ${end.x-d} ${end.y} ${end.x} ${end.y}`
}

// La captura mantiene el arrastre aunque el puntero ya esté fuera del botón.
export function dragConnection(port,source,{point,target,valid,finish}) {
  const route=port.dataset.route
  port.onpointerdown=e=>{
    if (e.button!==0 || !e.isPrimary) return
    const canvas=port.closest('#wfCanvas')
    const svg=canvas.querySelector('#wfLines')
    let line,hover
    const controller=new AbortController()
    const options={signal:controller.signal}
    port.setPointerCapture(e.pointerId)
    const destination=event=>{
      const card=document.elementFromPoint(event.clientX,event.clientY)?.closest('.wfNode')
      return card && canvas.contains(card)?card:null
    }
    function move(event) {
      if (event.pointerId!==e.pointerId) return
      if (!line) {
        if (Math.hypot(event.clientX-e.clientX,event.clientY-e.clientY)<4) return
        line=document.createElementNS('http://www.w3.org/2000/svg','path')
        line.setAttribute('class',route+' wfPreviewLine')
        line.setAttribute('marker-end','url(#wf-'+route+')')
        svg.append(line)
        port.classList.add('wiring')
        canvas.classList.add('wiring')
      }
      const card=destination(event)
      if (hover!==card) {
        hover?.classList.remove('wfTarget','wfBlocked',route+'Target')
        hover=card
        if (hover) {
          if (valid(hover.dataset.node)) hover.classList.add('wfTarget',route+'Target')
          else hover.classList.add('wfBlocked')
        }
      }
      const dest=hover?.classList.contains('wfTarget') && target(hover.dataset.node)
      line.setAttribute('d',connectionPath(source,route,dest?{x:dest.x-4,y:dest.y+78}:point(event)))
    }
    function end(event) {
      if (event && event.pointerId!==e.pointerId) return
      controller.abort()
      if (event?.type==='pointerup') move(event)
      if (!line) return
      const id=event?.type==='pointerup'?destination(event)?.dataset.node:null
      line.remove()
      port.classList.remove('wiring')
      canvas.classList.remove('wiring')
      hover?.classList.remove('wfTarget','wfBlocked',route+'Target')
      const blank=!id && event?.type==='pointerup' && document.elementFromPoint(event.clientX,event.clientY)?.closest('#wfScroll')
      finish(id,blank?point(event):null)
    }
    port.addEventListener('pointermove',move,options)
    for (const event of ['pointerup','pointercancel','lostpointercapture']) port.addEventListener(event,end,options)
    document.addEventListener('keydown',event=>{
      if (event.key==='Escape' && line) {
        event.preventDefault()
        event.stopImmediatePropagation()
        end()
      }
    },{capture:true,signal:controller.signal})
    window.addEventListener('blur',()=>end(),options)
  }
}
