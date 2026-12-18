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
