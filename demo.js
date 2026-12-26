import {randomUUID} from 'node:crypto'

// Un espacio de prueba efímero por proceso. Los cambios se pierden al salir.
export function createDemo() {
  const users = [
    ['Valentina Torres', 'Lima'],
    ['Mateo Flores', 'Cusco'],
    ['Lucía Ramos', 'Arequipa'],
    ['Andrés Castro', 'Trujillo'],
    ['Sofía Vera', 'Iquitos'],
    ['Nicolás Ruiz', 'Piura']
  ].map(([nombre, ciudad], i) => ({
    id: i + 1,
    nombre,
    email: nombre.split(' ')[0].toLowerCase().normalize('NFD').replace(/\p{M}/gu, '') + '@example.com',
    ciudad,
    activo: i % 3 !== 1
  }))
  const attempts = new Set()
  let nextId = users.length + 1
  return function demo(req, url, body, reply) {
    const {pathname, searchParams} = url
    const {method} = req
    if (pathname === '/api/eco') {
      return reply(200, {metodo: method, parametros: [...searchParams], cabeceras: req.headers, cuerpo: body})
    }
    if (pathname === '/api/guia/reintento') {
      const id = searchParams.get('id')
      if (!id || id.length > 80) return reply(400, {error: 'Indica el identificador de la guía.'})
      if (attempts.has(id)) return reply(200, {recuperado: true})
      if (attempts.size >= 500) attempts.delete(attempts.values().next().value)
      attempts.add(id)
      return reply(503, {error: 'Fallo temporal de ejemplo. La siguiente llamada a esta ruta devolverá 200.'})
    }
    if (pathname === '/api/guia/privado') {
      if (req.headers.authorization !== 'Bearer cuyman-demo') return reply(401, {error: 'Sesión de ejemplo vencida'})
      return reply(200, {autorizado: true, usuario: 'Cuyturo'})
    }
    if (pathname === '/api/guia/renovar' && method === 'POST') return reply(200, {access_token: 'cuyman-demo'})
    if (pathname === '/api/uuid') return reply(200, {uuid: randomUUID()})
    const match = pathname.match(/^\/api\/usuarios(?:\/(\d+))?\/?$/)
    const missing = () => reply(404, {error: 'Recurso no encontrado'})
    if (!match) return missing()
    const id = match[1] && Number(match[1])
    const index = users.findIndex(u => u.id === id)
    if (id !== undefined && index < 0) return missing()
    if (['GET', 'HEAD'].includes(method)) {
      if (id) return reply(200, users[index])
      const page = Number(searchParams.get('pagina') ?? 1)
      const limit = Number(searchParams.get('limite') ?? 10)
      if (![page, limit].every(n => Number.isSafeInteger(n) && n > 0)) {
        return reply(400, {error: 'pagina y limite deben ser enteros positivos'})
      }
      return reply(200, {pagina: page, total: users.length, usuarios: users.slice((page - 1) * limit, page * limit)})
    }
    if (id && method === 'DELETE') return reply(200, {eliminado: users.splice(index, 1)[0]})
    if (id ? ['PUT', 'PATCH'].includes(method) : method === 'POST') {
      let data
      try {
        data = JSON.parse(body)
      } catch {}
      if (!data || typeof data !== 'object' || Array.isArray(data))
        return reply(400, {error: 'Se espera un objeto JSON'})
      if (!id) {
        const user = {...data, id: nextId++}
        users.push(user)
        return reply(201, user)
      }
      users[index] = {...(method === 'PATCH' ? users[index] : {}), ...data, id}
      return reply(200, users[index])
    }
    reply(405, {error: 'Método no admitido para esta ruta'})
  }
}

// Eventos SSE de ejemplo: GET /api/eventos?cantidad=5&cada=600
export function demoEvents(res, params) {
  const whole = (name, initial, max) => {
    const n = Number(params.get(name) ?? initial)
    return Number.isInteger(n) && n > 0 ? Math.min(n, max) : initial
  }
  const total = whole('cantidad', 5, 1000)
  const every = whole('cada', 600, 60000)
  res.writeHead(200, {'Content-Type': 'text/event-stream; charset=utf-8'})
  let n = 0
  const next = () => {
    n++
    const last = n === total
    const data = JSON.stringify({numero: n, total, mensaje: `Evento ${n} de ${total}`})
    res.write(`id: ${n}\nevent: ${last ? 'fin' : 'avance'}\ndata: ${data}\n\n`)
    if (last) {
      clearInterval(timer)
      res.end()
    }
  }
  const timer = setInterval(next, every)
  res.on('close', () => clearInterval(timer))
  next()
}
