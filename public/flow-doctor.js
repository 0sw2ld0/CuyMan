// Doctor de los flujos: qué está mal configurado en una llamada del historial o antes de ejecutar, y cómo arreglarlo.
import {dependencies} from './flow-vars.js'
import {activeScripts} from './runner.js'
import {t} from './i18n.js'

// Solo ve los nombres escritos en el script. Uno construido al ejecutarlo no se puede saber de antemano.
function saves(events, key, phase) {
  const name = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const call = new RegExp(`(?:\\.set|setEnvironmentVariable|setGlobalVariable)\\(\\s*(['"\`])${name}\\1`)
  return events.some(e => (!phase || e.listen === phase) && call.test(e.code))
}

// Pasos que terminan siempre o a veces antes de este.
function before(flow, n) {
  const found = new Set()
  const visit = id => {
    for (const p of flow.nodes) {
      const next = [p.success, p.error, p.join, ...Object.values(p.branches ?? {})]
      if (!next.includes(id) || found.has(p)) continue
      found.add(p)
      visit(p.id)
    }
  }
  visit(n.id)
  return found
}

// Quién puede dar valor a una variable: el propio paso, otro del flujo o una solicitud que aún no está en él.
function sourcesOf(key, {flow, node, db}) {
  const earlier = before(flow, node)
  const steps = flow.nodes.filter(p => p !== node && p.request && saves(p.request.item.events, key))
  const used = new Set(flow.nodes.map(p => p.request?.id))
  const outside = db.collections.flatMap(c =>
    c.items.filter(r => !used.has(r.id) && saves(activeScripts(r, c), key)).map(r => ({r, c}))
  )
  return {
    own: !!node.request && saves(node.request.item.events, key, 'prerequest'),
    ready: steps.filter(p => earlier.has(p) && p.request.scripts),
    off: steps.filter(p => earlier.has(p) && !p.request.scripts),
    late: steps.filter(p => !earlier.has(p)),
    outside
  }
}

function advice(key, ctx) {
  const {node, db, environment} = ctx
  const {own, ready, off, late, outside} = sourcesOf(key, ctx)
  if (own)
    return node.request.scripts
      ? t('Debía guardarla el script previo de esta solicitud. Revisa su consola.')
      : t('La guarda el script previo de esta solicitud, que está desactivado. Actívalo en el panel del paso.')
  if (ready.length)
    return t('Debía guardarla el script de «{name}». Comprueba que ese paso terminó bien.', {name: ready[0].name})
  if (off.length)
    return t('La guarda el script de «{name}», que está desactivado. Actívalo en ese paso.', {name: off[0].name})
  if (late.length)
    return t('La guarda el script de «{name}», que no va antes de este paso. Conéctalo antes.', {name: late[0].name})
  const env = db.envs.find(e => e.name === environment)
  if (env?.vars.some(v => v.key === key && !v.enabled))
    return t('Está desactivada en el entorno «{name}». Actívala.', {name: env.name})
  if (outside.length)
    return t('La guarda el script de «{name}» ({collection}). Añade esa solicitud antes de este paso.', {
      name: outside[0].r.name,
      collection: outside[0].c.name
    })
  const other = db.envs.find(e => e !== env && e.vars.some(v => v.key === key && v.enabled && v.value.trim()))
  if (other)
    return t('Tiene valor en el entorno «{name}». Elígelo en Entorno del flujo o copia la variable.', {
      name: other.name
    })
  return environment
    ? t('Escribe su valor en el entorno «{name}» o vincúlala a un campo de un paso anterior.', {name: environment})
    : t('Elige un entorno que la tenga o vincúlala a un campo de un paso anterior.')
}
const variableIssue = (key, empty, ctx) => ({
  level: 'error',
  text: empty
    ? t('La variable «{key}» está vacía.', {key})
    : ctx.environment
      ? t('Falta la variable «{key}» en el entorno «{name}».', {key, name: ctx.environment})
      : t('Falta la variable «{key}».', {key}),
  hint: advice(key, ctx)
})
const scriptsOff = level => ({
  level,
  text: t('Sus scripts están desactivados.'),
  hint: t('Si preparan variables, firmas o tokens, marca «Ejecutar sus scripts y pruebas» en el panel del paso.')
})

const networkHints = {
  ENOTFOUND: () => t('No se encontró el servidor. Revisa el dominio de la URL, la VPN o el proxy.'),
  EAI_AGAIN: () => t('No se encontró el servidor. Revisa el dominio de la URL, la VPN o el proxy.'),
  ECONNREFUSED: () => t('Nadie responde en esa dirección. Revisa el puerto y que el servicio esté encendido.'),
  ECONNRESET: () => t('El servidor cortó la conexión. Revisa si pide VPN, proxy o un certificado de cliente.'),
  CUY_TIMEOUT: () => t('Revisa la VPN o el proxy, o aumenta el tiempo máximo por paso en Programar.'),
  CUY_SIZE: () => t('Pide menos datos, por ejemplo con paginación.')
}
const certificate = /CERT|SELF_SIGNED|UNABLE_TO/

function statusIssue(status, {request, setup}) {
  const names = Object.keys(request?.headers ?? {})
  const credential =
    (setup && setup.auth !== 'none') || names.some(k => /authorization|api[-_]?key|token|cookie/i.test(k))
  const error = (text, hint) => ({level: 'error', text, hint})
  if (status === 401)
    return credential
      ? error(
          t('El servidor rechazó la credencial (401).'),
          t('El token puede haber caducado o ser de otro entorno. Ejecuta antes el paso que lo obtiene.')
        )
      : error(
          t('Se envió sin autorización (401).'),
          t('Configura la pestaña Autorización de la solicitud o de su colección.')
        )
  if (status === 403)
    return error(t('La credencial no tiene permiso (403).'), t('Revisa los permisos, el usuario y el entorno elegido.'))
  if (status === 404)
    return error(t('La dirección no existe (404).'), t('Revisa la ruta y las variables que forman la URL.'))
  if (status === 405)
    return error(t('El servicio no admite este método (405).'), t('Comprueba si espera GET, POST u otro.'))
  if (status === 407) return error(t('El proxy pide credenciales (407).'), t('Añádelas en Red, en la barra inferior.'))
  if (status === 415)
    return error(
      t('El servicio no admite este tipo de contenido (415).'),
      t('Revisa el formato del cuerpo y la cabecera Content-Type.')
    )
  if (status === 429)
    return error(t('Demasiadas peticiones (429).'), t('Reduce las ejecuciones simultáneas o espera antes de repetir.'))
  if (status >= 500)
    return error(
      t('El servidor falló al procesar la llamada ({status}).', {status}),
      t('Suele ser un problema del servicio. Mira el detalle de la respuesta.')
    )
  if (status >= 400)
    return error(
      t('El servicio rechazó los datos ({status}).', {status}),
      t('Compara el cuerpo y los parámetros con lo que espera. La respuesta suele indicar el campo.')
    )
  if (status >= 300 && status !== 304)
    return {
      level: 'warn',
      text: t('Respondió con una redirección que no se siguió ({status}).', {status}),
      hint: t('Actívalas en los ajustes de la solicitud o usa la dirección final.')
    }
}

// Lo que se puede explicar de una llamada ya hecha. `node` puede faltar si el paso se quitó del flujo.
export function diagnose(event, details, {flow, node, db}) {
  if (!details || event.state === 'start') return []
  const {setup, tests = [], response, request, error, code} = details
  const issues = []
  const target = {flow, node, db, environment: setup?.environment}
  for (const [keys, empty] of [
    [setup?.missing ?? [], false],
    [setup?.empty ?? [], true]
  ])
    for (const key of keys) {
      if (node) issues.push(variableIssue(key, empty, target))
      else issues.push({level: 'error', text: t('Falta la variable «{key}».', {key})})
    }
  const failed = tests.filter(row => row.ok === false)
  if (details.command != null && event.state === 'error')
    issues.push({
      level: 'error',
      text: t('El comando terminó con el código {status}.', {status: event.status}),
      hint: t('Lee la salida de error.')
    })
  else if (error && !setup?.missing.length && !failed.length)
    issues.push({
      level: 'error',
      text: error,
      hint: certificate.test(code)
        ? t('Añade su autoridad de certificación en Red, en la barra inferior.')
        : networkHints[code]?.()
    })
  const status = statusIssue(Number(response?.status), details)
  if (status) issues.push(status)
  for (const row of failed)
    issues.push({level: 'error', text: t('Falló la prueba «{name}».', {name: row.name}), hint: row.error})
  if (setup?.scripts.total && !setup.scripts.on) issues.push(scriptsOff(event.state === 'error' ? 'error' : 'warn'))
  const type = list => String(list.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? '')
  if (request?.body && typeof request.body === 'object' && !setup) {
    if (!/json/i.test(type(Object.entries(request.headers ?? {}))))
      issues.push({
        level: 'warn',
        text: t('El cuerpo es JSON, pero no se indica en la cabecera Content-Type.'),
        hint: t('Añade Content-Type: application/json si el servicio no lo entiende.')
      })
  }
  if (response?.status < 300 && /html/i.test(type(response.headers ?? [])))
    issues.push({
      level: 'warn',
      text: t('Respondió una página web, no datos.'),
      hint: t('Puede ser la pantalla de acceso o la de un proxy. Revisa la URL si esperabas JSON.')
    })
  if (event.slow)
    issues.push({
      level: 'warn',
      text: t('Tardó {ms} ms y el umbral es de {threshold} ms.', {ms: event.ms, threshold: event.threshold})
    })
  if (details.reason) issues.push({level: 'warn', text: details.reason})
  return issues
}

// Revisión previa del flujo, sin enviar nada. Conviene sincronizar antes las copias de las solicitudes.
export function checkup(flow, db) {
  const plan = dependencies(flow)
  const {globals = [], environment, collections = {}} = flow.scope ?? {}
  return flow.nodes
    .map(node => {
      const issues = []
      const {needs, missing} = plan.get(node.id)
      for (const {key} of missing)
        issues.push({
          level: 'error',
          text: t('Falta asignar «{key}».', {key}),
          hint: t('Dale un valor fijo o vincúlala a un campo de un paso anterior en el panel del paso.')
        })
      if (node.request) {
        const values = new Map(
          [...globals, ...(collections[node.request.collectionId]?.vars ?? []), ...(environment?.vars ?? [])].map(v => [
            v.key,
            v.value
          ])
        )
        const target = {flow, node, db, environment: environment?.name}
        for (const {key, binding} of needs) {
          if (binding || values.get(key)?.trim()) continue
          const {own, ready} = sourcesOf(key, target)
          if (ready.length || (own && node.request.scripts)) continue
          issues.push(variableIssue(key, values.has(key), target))
        }
        if (node.request.item.events.length && !node.request.scripts) issues.push(scriptsOff('warn'))
      }
      return {node, issues}
    })
    .filter(row => row.issues.length)
}
