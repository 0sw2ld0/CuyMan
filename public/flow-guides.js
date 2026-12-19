import {routes, setRoute, nextBranch} from './flow-vars.js'
import {arrangeFlow} from './flow-view.js'

// Las guías siempre nacen como copias locales, sin programación.
export const guides = [
  [
    'condition',
    'Decidir con un campo JSON',
    'Consulta un usuario. Si activo vale true, sigue la salida Sí. Cambia el valor a false en la condición para probar la otra ruta.'
  ],
  [
    'refresh',
    'Recuperar una petición con 401',
    'El servicio devuelve 401. CuyMan renueva un token ficticio y repite la petición una vez. Busca Recuperado en el historial.'
  ],
  [
    'parallel',
    'Consultar dos servicios a la vez',
    'A y B empiezan juntas. Unión espera a ambas y envía sus dos resultados a Eco. Abre el JSON de Eco para verlos.'
  ],
  [
    'auto',
    'Reintentos automáticos',
    'La rama B falla una vez con 503. Tras 500 ms se repite sola y la unión termina correctamente. Revisa los intentos en el historial.'
  ],
  [
    'limits',
    'Limitar y reintentar ramas',
    'Ejecuta tres ramas con un máximo de dos simultáneas. La B devuelve 503 la primera vez. Pulsa Reejecutar ramas fallidas para recuperar solo B.'
  ],
  [
    'nested',
    'Tres ramas y un paralelo anidado',
    'A y B consultan usuarios. C abre dos servicios en paralelo. Su unión entrega el resultado a la unión principal, que comprueba C.ok.'
  ],
  [
    'combined',
    'Combinar paralelo, 401 y condición',
    'A renueva su token mientras B solicita un identificador. Tras la unión, la condición comprueba A.ok y elige una ruta.'
  ]
]

export function parallelBlock(make, x, y) {
  const fork = make('parallel', x, y),
    a = make('http', x + 315, y - 100),
    b = make('http', x + 315, y + 100)
  const join = make('join', x + 630, y)
  Object.assign(fork, {name: 'En paralelo', success: a.id, error: b.id, join: join.id})
  Object.assign(a, {name: 'Servicio A', success: join.id})
  Object.assign(b, {name: 'Servicio B', success: join.id})
  Object.assign(join, {name: 'Unir resultados', policy: 'all'})
  return [fork, a, b, join]
}

export function guideFlow(make, flow, id, origin) {
  const url = path => origin + '/api/' + path
  const nodes = []
  function service(name, path, x, y) {
    const n = Object.assign(make('http', x, y), {name, url: url(path)})
    nodes.push(n)
    return n
  }
  function refresh(n) {
    Object.assign(n, {name: 'Servicio privado', url: url('guia/privado')})
    const c = Object.assign(make('condition', n.x + 300, n.y + 190), {
      name: 'Renovar sesión',
      mode: 'refresh',
      url: url('guia/renovar'),
      success: n.success
    })
    n.error = c.id
    nodes.push(c)
  }
  function decide(n, path, x, y) {
    const c = Object.assign(make('condition', x, y), {
      name: '¿' + path + ' es verdadero?',
      mode: 'route',
      rule: 'json',
      path,
      equals: 'true'
    })
    n.success = c.id
    c.success = service('Confirmar', 'eco?resultado=si', x + 300, y - 100).id
    c.error = service('Revisar', 'eco?resultado=no', x + 300, y + 100).id
    nodes.push(c)
  }
  if (id === 'limits' || id === 'auto') {
    const [p, a, b, j] = parallelBlock(make, 0, 0)
    nodes.push(p, a, b, j)
    p.concurrency = 2
    if (id === 'auto') Object.assign(p, {retries: 2, retryDelayMs: 500})
    a.name = 'A · Identificador'
    Object.assign(b, {name: 'B · Fallo temporal', url: url('guia/reintento?id=' + flow.id)})
    const c = service('C · Consulta', 'usuarios', 0, 0)
    c.success = j.id
    setRoute(p, 'C', c.id)
    arrangeFlow({entry: p.id, nodes})
  } else if (id === 'nested') {
    const [p, a, b, j] = parallelBlock(make, 0, 0)
    const [sub, c, d, inner] = parallelBlock(make, 0, 0)
    nodes.push(p, a, b, sub, c, d, inner, j)
    setRoute(p, 'C', sub.id)
    Object.assign(a, {name: 'A · Primer usuario', url: url('usuarios/1')})
    Object.assign(b, {name: 'B · Segundo usuario', url: url('usuarios/2')})
    sub.name = 'C · Consultas en paralelo'
    Object.assign(c, {name: 'C · Identificador', url: url('uuid')})
    Object.assign(d, {name: 'C · Lista', url: url('usuarios')})
    Object.assign(inner, {name: 'Unión de C', success: j.id})
    j.name = 'Unión de A, B y C'
    decide(j, 'C.ok', 0, 0)
    arrangeFlow({entry: p.id, nodes})
  } else if (id === 'condition') decide(service('Consultar usuario', 'usuarios/1', 40, 165), 'activo', 340, 165)
  else if (id === 'refresh') {
    const n = service('Servicio privado', 'guia/privado', 40, 40)
    n.success = service('Continuar', 'eco?acceso=ok', 650, 40).id
    refresh(n)
  } else {
    const [fork, a, b, join] = parallelBlock(make, 40, 185)
    nodes.push(fork, a, b, join)
    b.name = 'B · Generar identificador'
    if (id === 'combined') {
      a.y = 35
      b.y = 440
      join.x += 305
      join.y = 112
      refresh(a)
      decide(join, 'A.ok', join.x + 300, join.y)
    } else {
      Object.assign(a, {name: 'A · Consultar usuario', url: url('usuarios/1')})
      const echo = service('Eco de ambas respuestas', 'eco?nombre={{nombre}}&uuid={{uuid}}', 980, 185)
      echo.bindings = {
        nombre: {from: a.id, field: 'json', path: ['nombre'], encodeQuery: true},
        uuid: {from: b.id, field: 'json', path: ['uuid']}
      }
      join.success = echo.id
    }
  }
  return {...flow, nodes, entry: nodes[0].id, name: guides.find(g => g[0] === id)[1], enabled: false, mac: false}
}

// Delimita la rama antes de modificarla. Nunca incluye su unión ni destinos
// compartidos con otras ramas si se está editando un borrador incompleto.
export function branchSteps(flow, fork, key) {
  const byId = new Map(flow.nodes.map(n => [n.id, n]))
  const steps = new Set()
  const head = routes(fork)[key]
  let reaches = false
  function visit(id) {
    if (!id) return
    if (id === fork.join) {
      reaches = true
      return
    }
    const n = byId.get(id)
    if (!n || steps.has(n)) return
    steps.add(n)
    for (const to of Object.values(routes(n))) visit(to)
  }
  visit(head)
  if (!reaches || !steps.size || steps.has(fork) || steps.has(byId.get(flow.entry))) return
  for (const n of flow.nodes) {
    if (steps.has(n)) continue
    for (const [port, id] of Object.entries(routes(n))) {
      if (steps.has(byId.get(id)) && !(n === fork && port === key)) return
    }
    if (n.type === 'parallel' && steps.has(byId.get(n.join))) return
  }
  if ([...steps].some(n => n.type === 'parallel' && !steps.has(byId.get(n.join)))) return
  return steps
}

export function addBranch(flow, fork, make, type = 'http') {
  const key = nextBranch(fork)
  const n = make(type, fork.x + 315, fork.y)
  n.name = (type === 'bash' ? 'Tarea ' : 'Servicio ') + key
  n.success = fork.join
  setRoute(fork, key, n.id)
  flow.nodes.push(n)
  return n
}

export function nestBranch(flow, fork, key, make) {
  const steps = branchSteps(flow, fork, key)
  if (!steps) throw Error('Conecta la rama a su propia unión antes de anidar otro paralelo.')
  const [inner, , extra, join] = parallelBlock(make, fork.x + 315, fork.y)
  const suffix = ' · ' + key + ' (' + (1 + flow.nodes.filter(n => n.type === 'parallel').length) + ')'
  inner.name = 'Paralelo' + suffix
  join.name = 'Unión' + suffix
  extra.name = 'Servicio B' + suffix
  for (const n of steps) {
    for (const [port, id] of Object.entries(routes(n))) if (id === fork.join) setRoute(n, port, join.id)
  }
  inner.success = routes(fork)[key]
  join.success = fork.join
  setRoute(fork, key, inner.id)
  flow.nodes.push(inner, extra, join)
  return inner
}
