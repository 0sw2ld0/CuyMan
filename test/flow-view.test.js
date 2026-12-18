import test from 'node:test'
import assert from 'node:assert/strict'
import {fitView,zoomAt,createsCycle,connectionPath} from '../public/flow-view.js'

test('el zoom conserva el punto bajo el cursor incluso después de desplazar el canvas',()=>{
  const view={x:115,y:-42,z:1.5}
  for (const z of [.02,.45,1,1.25,3]) {
    const next=zoomAt(view,z,275,90)
    assert.ok(Math.abs((275-next.x)/next.z-(275-view.x)/view.z)<1e-8)
    assert.ok(Math.abs((90-next.y)/next.z-(90-view.y)/view.z)<1e-8)
  }
  assert.equal(zoomAt(view,0,0,0).z,.02)
  assert.equal(zoomAt(view,8,0,0).z,3)
})

test('encuadrar deja margen para los puertos sin mover los servicios',()=>{
  const nodes=[{x:12,y:45},{x:8000,y:8000},{x:4532,y:500}]
  const original=structuredClone(nodes)
  for (const [width,height] of [[320,340],[1410,800],[700,320]]) {
    const view=fitView(nodes,width,height)
    for (const n of nodes) {
      assert.ok(n.x*view.z+view.x>20)
      assert.ok(n.y*view.z+view.y>20)
      assert.ok((n.x+232)*view.z+view.x<width-20)
      assert.ok((n.y+160)*view.z+view.y<height-20)
    }
  }
  assert.deepEqual(nodes,original)
})

test('un único nodo se centra y mantiene un tamaño legible',()=>{
  const view=fitView([{x:300,y:500}],1600,900)
  assert.equal(view.z,1.5)
  assert.equal(view.x+(300+116)*view.z,800)
  assert.equal(view.y+(500+80)*view.z,450)
})

test('las conexiones bloquean ciclos por cualquiera de las dos salidas y permiten destinos compartidos',()=>{
  const nodes=[{id:'a',success:'b',error:'c'},{id:'b',error:'d'},{id:'c',success:'d'},{id:'d'}]
  assert.equal(createsCycle(nodes,'a','a'),true)
  assert.equal(createsCycle(nodes,'d','a'),true)
  assert.equal(createsCycle(nodes,'d','b'),true)
  assert.equal(createsCycle(nodes,'c','a'),true)
  assert.equal(createsCycle(nodes,'b','c'),false)
  assert.equal(createsCycle(nodes,'b','d'),false)
  assert.equal(createsCycle(nodes,'a','d'),false)
})

test('la vista previa y la ruta definitiva salen del punto que se arrastró',()=>{
  const node={x:32,y:50}, end={x:500,y:150}
  assert.match(connectionPath(node,'success',end),/^M258 161 C.+ 500 150$/)
  assert.match(connectionPath(node,'error',end),/^M258 189 C.+ 500 150$/)
})
