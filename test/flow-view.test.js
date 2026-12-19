import test from 'node:test'
import assert from 'node:assert/strict'
import {fitView, zoomAt, createsCycle, connectionPath, project, unproject, edgeSpeed} from '../public/flow-view.js'

test('el zoom conserva el punto bajo el cursor incluso después de desplazar el canvas', () => {
  const view = {x: 115, y: -42, z: 1.5}
  for (const z of [0.02, 0.45, 1, 1.25, 3]) {
    const next = zoomAt(view, z, 275, 90)
    assert.ok(Math.abs((275 - next.x) / next.z - (275 - view.x) / view.z) < 1e-8)
    assert.ok(Math.abs((90 - next.y) / next.z - (90 - view.y) / view.z) < 1e-8)
  }
  assert.equal(zoomAt(view, 0, 0, 0).z, 0.02)
  assert.equal(zoomAt(view, 8, 0, 0).z, 3)
})

test('encuadrar deja margen para los puertos sin mover los servicios', () => {
  const nodes = [
    {x: 12, y: 45},
    {x: 8000, y: 8000},
    {x: 4532, y: 500}
  ]
  const original = structuredClone(nodes)
  for (const [width, height] of [
    [320, 340],
    [1410, 800],
    [700, 320]
  ]) {
    const view = fitView(nodes, width, height)
    for (const n of nodes) {
      assert.ok(n.x * view.z + view.x > 20)
      assert.ok(n.y * view.z + view.y > 20)
      assert.ok((n.x + 232) * view.z + view.x < width - 20)
      assert.ok((n.y + 160) * view.z + view.y < height - 20)
    }
  }
  assert.deepEqual(nodes, original)
})

test('un único nodo se centra y mantiene un tamaño legible', () => {
  const view = fitView([{x: 300, y: 500}], 1600, 900)
  assert.equal(view.z, 1.5)
  assert.equal(view.x + (300 + 116) * view.z, 800)
  assert.equal(view.y + (500 + 80) * view.z, 450)
})

test('las conexiones bloquean ciclos por cualquiera de las dos salidas y permiten destinos compartidos', () => {
  const nodes = [{id: 'a', success: 'b', error: 'c'}, {id: 'b', error: 'd'}, {id: 'c', success: 'd'}, {id: 'd'}]
  assert.equal(createsCycle(nodes, 'a', 'a'), true)
  assert.equal(createsCycle(nodes, 'd', 'a'), true)
  assert.equal(createsCycle(nodes, 'd', 'b'), true)
  assert.equal(createsCycle(nodes, 'c', 'a'), true)
  assert.equal(createsCycle(nodes, 'b', 'c'), false)
  assert.equal(createsCycle(nodes, 'b', 'd'), false)
  assert.equal(createsCycle(nodes, 'a', 'd'), false)
})

test('la vista previa y la ruta definitiva salen del punto que se arrastró', () => {
  const node = {x: 32, y: 50},
    end = {x: 500, y: 150}
  assert.match(connectionPath(node, 'success', end), /^M258 161 C.+ 500 150$/)
  assert.match(connectionPath(node, 'error', end), /^M258 189 C.+ 500 150$/)
})

test('un arrastre al 80 % cruza el origen sin cambiar el punto de agarre', () => {
  const view = {x: 452, y: 378, z: 0.8}
  const point = project(view, {x: 46, y: 152})
  const moved = unproject(view, {x: point.x - 180, y: point.y - 265.6})
  assert.equal(Math.round(moved.x), -179)
  assert.equal(Math.round(moved.y), -180)
  const next = zoomAt(view, 1.6, point.x - 180, point.y - 265.6)
  assert.ok(Math.abs(project(next, moved).y - (point.y - 265.6)) < 1e-8)
})

test('el encuadre incluye los cuatro cuadrantes a distancias mayores que una superficie CSS', () => {
  const nodes = [
    {x: -1e9, y: -1e8},
    {x: 1e9, y: 1e8},
    {x: -2000, y: 2000},
    {x: 15000, y: -25000}
  ]
  const view = fitView(nodes, 1200, 700)
  assert.ok(view.z > 0 && view.z < 0.02)
  for (const node of nodes) {
    const p = project(view, node)
    assert.ok(p.x > 20 && p.y > 20 && p.x < 1180 && p.y < 680)
    const original = unproject(view, p)
    assert.ok(Math.abs(node.x - original.x) < 1e-5 && Math.abs(node.y - original.y) < 1e-5)
  }
  assert.ok(zoomAt(view, view.z * 1.2, 600, 350).z < 0.02)
  assert.match(
    connectionPath({x: -300, y: -200}, 'success', {x: -20, y: 200}, {x: 200, y: 120, z: 1}),
    /^M126 31 C.+ 180 320$/
  )
})

test('el desplazamiento de borde acelera hacia afuera y se detiene en el centro', () => {
  assert.equal(edgeSpeed(400, 800), 0)
  assert.ok(edgeSpeed(0, 800) > edgeSpeed(20, 800))
  assert.equal(edgeSpeed(0, 800), -edgeSpeed(800, 800))
  assert.equal(edgeSpeed(-50, 800), edgeSpeed(0, 800))
})
