import {randomInt} from 'node:crypto'
import {parentPort, workerData} from 'node:worker_threads'
import {readFile} from 'node:fs/promises'
import {getQuickJS} from 'quickjs-emscripten'
import {cookieJar} from './cookies.js'
import {setNetwork} from './network.js'
import {dynamicValue} from './public/dynamic.js'
import {scriptRequest} from './script-http.js'

// Esta función se convierte en código para el intérprete WebAssembly. Ningún
// objeto de Node ni descriptor de archivo cruza el límite.
/* global chai -- chai lo carga el intérprete aislado, no Node. */
function sandbox(input, generate) {
  const {request, response, scopes, scripts, phase} = input
  const tests = [],
    logs = [],
    changes = []
  const print = (...args) => {
    if (logs.length < 100)
      logs.push(
        args
          .map(a => (typeof a === 'string' ? a : JSON.stringify(a)))
          .join(' ')
          .slice(0, 4000)
      )
  }
  const console = {log: print, info: print, warn: print, error: print, debug: print}
  const maps = {}
  const makeScope = name => {
    const map = (maps[name] = new Map((scopes[name] || []).filter(r => r.enabled).map(r => [r.key, r.value])))
    return {
      get: key => map.get(key),
      has: key => map.has(key),
      set(key, value) {
        key = String(key)
        map.set(key, value)
        changes.push([name, key, String(value)])
      },
      unset(key) {
        map.delete(key)
        changes.push([name, String(key), null])
      },
      clear() {
        for (const key of map.keys()) this.unset(key)
      },
      toObject: () => Object.fromEntries(map),
      replaceIn: text => String(text).replace(/{{\s*([^{}]+?)\s*}}/g, (m, k) => (map.has(k) ? map.get(k) : m))
    }
  }
  function headers(rows = [], sensitive = false) {
    const same = (h, k) => (sensitive ? h.key === k : h.key.toLowerCase() === String(k).toLowerCase())
    return {
      count: () => rows.length,
      idx: i => rows[i],
      one: k => rows.find(h => same(h, k)),
      find: fn => rows.find(fn),
      filter: fn => rows.filter(fn),
      map: fn => rows.map(fn),
      clear() {
        rows.length = 0
      },
      get: k => rows.find(h => same(h, k))?.value,
      has: k => rows.some(h => same(h, k)),
      add(h) {
        rows.push({key: String(h.key), value: String(h.value ?? '')})
      },
      remove(k) {
        for (let i = rows.length - 1; i >= 0; i--) if (same(rows[i], k)) rows.splice(i, 1)
      },
      set(key, value) {
        this.upsert({key, value})
      },
      unset(key) {
        this.remove(key)
      },
      upsert(h) {
        if (!sensitive) this.remove(h.key)
        const entry = this.one(h.key)
        if (!entry) return this.add(h)
        entry.value = String(h.value ?? '')
        delete entry.raw
      },
      all: () => rows.slice(),
      each: fn => rows.forEach(fn),
      toObject: () => Object.fromEntries(rows.map(h => [h.key, h.value]))
    }
  }
  const body = {
    mode: request.mode,
    raw: request.body,
    update(v) {
      this.raw = String(v?.raw ?? v)
    },
    toString() {
      return this.raw
    }
  }
  if (request.mode === 'urlencoded') body.urlencoded = headers((request.encoded ??= []), true)
  if (request.mode === 'graphql') body.graphql = request.graphql

  const query = request.query ?? [],
    pathVars = request.pathVars ?? []
  const initialQuery = JSON.stringify(query)
  const originalQuery = new Map(query.map(p => [p, [p.key, p.value]]))
  function rawPair(p) {
    const old = originalQuery.get(p)
    return old && old[0] === p.key && old[1] === p.value ? p.raw : undefined
  }
  const base = (request.url ?? '').split(/[?#]/, 1)[0]
  const hash = (request.url ?? '').match(/#.*/)?.[0] ?? ''
  const encode = v => encodeURIComponent(v).replace(/%7B/g, '{').replace(/%7D/g, '}')
  const url = {
    query: headers(query, true),
    variables: headers(pathVars, true),
    getPath: () => base.replace(/^(?:https?:\/\/)?[^/]*/i, '') || '/',
    getQueryString: () => query.map(p => rawPair(p) ?? encode(p.key) + '=' + encode(p.value)).join('&'),
    toString() {
      return base + (query.length ? '?' + this.getQueryString() : '') + hash
    },
    includes(...args) {
      return this.toString().includes(...args)
    },
    startsWith(...args) {
      return this.toString().startsWith(...args)
    },
    endsWith(...args) {
      return this.toString().endsWith(...args)
    },
    toJSON() {
      return this.toString()
    }
  }
  let nextRequest,
    skipped = false
  const skip = Error('Solicitud omitida')
  const execution = {
    setNextRequest(target) {
      if (target !== null && (typeof target !== 'string' || !target.trim()))
        throw Error('Usa un nombre, ID o null en setNextRequest.')
      nextRequest = target
    },
    skipRequest() {
      if (phase !== 'prerequest') throw Error('skipRequest solo se admite antes de enviar.')
      skipped = true
      throw skip
    }
  }
  // Las llamadas pendientes se completan desde el bucle de eventos del worker.
  // Tanto la entrada como la salida de la cola son JSON sin objetos del host.
  const pending = new Set(),
    actions = [],
    callbacks = new Map()
  let sequence = 0,
    failure,
    currentTest
  function track(promise, onFailure) {
    const task = Promise.resolve(promise).then(
      () => pending.delete(task),
      error => {
        pending.delete(task)
        if (onFailure) onFailure(error)
      }
    )
    pending.add(task)
    return promise
  }
  const fail = error => {
    failure ??= new Error(String(error))
  }
  function schedule(kind, value) {
    const id = ++sequence
    const promise = new Promise((resolve, reject) => {
      callbacks.set(id, {resolve, reject, kind})
      actions.push({id, kind, value})
    })
    return {id, promise}
  }
  function setTimer(callback, delay, ...args) {
    if (typeof callback !== 'function') throw new TypeError('setTimeout requiere una función.')
    const {id, promise} = schedule('timer', Number(delay) || 0)
    track(
      promise.then(fired => fired && callback(...args)),
      currentTest ?? fail
    )
    return id
  }
  function clearTimer(id) {
    const job = callbacks.get(id)
    if (job?.kind !== 'timer') return
    callbacks.delete(id)
    actions.push({kind: 'cancel', id})
    job.resolve(false)
  }
  // Con el mismo nombre en dos rutas gana la más concreta, que llega primero.
  const cookies = new Map((input.cookies ?? []).toReversed().map(c => [c.key, c.value]))
  const pm = {
    info: {
      eventName: phase,
      requestName: request.name,
      requestId: request.id,
      iteration: input.iteration?.index ?? 0,
      iterationCount: input.iteration?.count ?? 1
    },
    execution,
    globals: makeScope('globals'),
    collectionVariables: makeScope('collection'),
    environment: makeScope('environment'),
    iterationData: makeScope('data'),
    variables: makeScope('local'),
    expect: chai.expect,
    request: {
      method: request.method,
      url,
      headers: headers(request.headers),
      body,
      addQueryParams(values) {
        if (typeof values === 'string') {
          for (const field of values.replace(/^\?/, '').split('&').filter(Boolean)) {
            const [key, ...rest] = field.split('=')
            const decode = s => decodeURIComponent(s.replace(/\+/g, ' '))
            url.query.add({key: decode(key), value: decode(rest.join('='))})
          }
        } else for (const p of [].concat(values)) url.query.add(p)
      },
      removeQueryParams(keys) {
        for (const k of [].concat(keys)) url.query.remove(k.key ?? k)
      }
    },
    sendRequest(config, callback) {
      if (callback != null && typeof callback !== 'function') throw new TypeError('Callback no válido.')
      const promise = (async () => {
        const value = JSON.parse(
          JSON.stringify(config, (_, v) => (typeof v === 'string' ? pm.variables.replaceIn(v) : v))
        )
        const {promise} = schedule('http', value)
        return asResponse(await promise)
      })()
      if (!callback) return track(promise)
      track(
        promise.then(
          res => callback(null, res),
          error => callback(error, undefined)
        ),
        currentTest ?? fail
      )
    },
    cookies: {
      get: name => cookies.get(String(name)),
      has: name => cookies.has(String(name)),
      toObject: () => Object.fromEntries(cookies)
    },
    test(name, fn) {
      const test = {name: String(name)}
      tests.push(test)
      const runTest = async () => {
        try {
          if (!fn.length) await fn()
          else
            await new Promise((resolve, reject) => {
              const previous = currentTest
              currentTest = reject
              try {
                const returned = fn(error => (error ? reject(error) : resolve()))
                if (returned?.then) returned.catch(reject)
              } finally {
                currentTest = previous
              }
            })
          test.ok = true
        } catch (e) {
          test.ok = false
          test.error = String(e)
        }
      }
      return track(runTest(), fail)
    }
  }
  pm.test.skip = name => tests.push({name: String(name), skipped: true})
  pm.test.index = () => tests.length
  const ordered = [maps.local, maps.data, maps.environment, maps.collection, maps.globals]
  pm.variables.get = key => ordered.find(m => m.has(key))?.get(key)
  pm.variables.has = key => ordered.some(m => m.has(key))
  pm.variables.toObject = () =>
    Object.fromEntries(
      ordered
        .slice()
        .reverse()
        .flatMap(m => [...m])
    )
  pm.variables.replaceIn = text =>
    String(text).replace(
      /{{\s*([^{}]+?)\s*}}/g,
      (m, k) => generate(k) ?? (pm.variables.has(k) ? pm.variables.get(k) : m)
    )
  function asResponse(response) {
    const {status: code, reason: status, ms, size, text} = response
    const responseHeaders = headers(response.headers)
    const have = {
      status: value => chai.expect(typeof value === 'number' ? code : status).to.equal(value),
      header(key, value) {
        chai.expect(responseHeaders.has(key), key).to.equal(true)
        if (value !== undefined) chai.expect(responseHeaders.get(key)).to.equal(value)
      },
      body(value) {
        if (value === undefined) chai.expect(text).not.to.be.empty
        else chai.expect(text).to.equal(value)
      },
      jsonBody(path, value) {
        const data = JSON.parse(text)
        if (path !== undefined) chai.expect(data).to.have.nested.property(path)
        if (arguments.length > 1) chai.expect(data).to.have.deep.nested.property(path, value)
      }
    }
    have.statusCode = have.status
    const be = {}
    for (const [name, valid] of Object.entries({
      ok: code === 200,
      success: code >= 200 && code < 300,
      accepted: code === 202,
      created: code === 201,
      noContent: code === 204,
      badRequest: code === 400,
      unauthorized: code === 401,
      forbidden: code === 403,
      notFound: code === 404,
      redirection: code >= 300 && code < 400,
      error: code >= 400 && code < 600,
      clientError: code >= 400 && code < 500,
      serverError: code >= 500,
      json: responseHeaders.get('Content-Type')?.includes('json')
    })) {
      Object.defineProperty(be, name, {
        get() {
          chai.expect(!!valid, name).to.equal(true)
          return true
        }
      })
    }
    return {
      code,
      status,
      responseTime: ms,
      responseSize: size,
      headers: responseHeaders,
      json: () => JSON.parse(text),
      text: () => text,
      to: {have, be}
    }
  }
  if (response) pm.response = asResponse(response)
  const postman = {
    setNextRequest: execution.setNextRequest,
    setEnvironmentVariable: pm.environment.set,
    getEnvironmentVariable: pm.environment.get,
    unsetEnvironmentVariable: pm.environment.unset,
    clearEnvironmentVariables: () => pm.environment.clear(),
    setGlobalVariable: pm.globals.set,
    getGlobalVariable: pm.globals.get,
    unsetGlobalVariable: pm.globals.unset,
    clearGlobalVariables: () => pm.globals.clear()
  }
  // En Postman, lo que un script asigna sin var, let ni const sigue disponible en los siguientes, también en los
  // de después de responder. Esa fase usa otro intérprete, así que los datos y las funciones viajan como código.
  const builtIn = new Set(Object.getOwnPropertyNames(globalThis))
  const evaluate = source => new Function('return (' + source + '\n)')()
  function toSource(value, parents = []) {
    if (typeof value === 'function') {
      const source = Function.prototype.toString.call(value)
      const method = '({' + source + '\n})[' + JSON.stringify(value.name) + ']'
      for (const text of [source, method]) {
        try {
          new Function('return (' + text + '\n)')
          return text
        } catch {} // Las funciones nativas no tienen código y los métodos abreviados necesitan su objeto.
      }
      return
    }
    if (value === null || ['string', 'boolean'].includes(typeof value)) return JSON.stringify(value)
    if (typeof value === 'number') return Object.is(value, -0) ? '-0' : String(value)
    if (typeof value !== 'object' || parents.includes(value)) return
    if (value instanceof Date) return 'new Date(' + value.getTime() + ')'
    if (value instanceof RegExp) return String(value)
    const inside = item => toSource(item, [...parents, value])
    if (Array.isArray(value)) return '[' + value.map(item => inside(item) ?? 'undefined').join(',') + ']'
    if (![Object.prototype, null].includes(Object.getPrototypeOf(value))) return
    const rows = Object.keys(value).map(key => [key, inside(value[key])])
    return (
      '{' +
      rows
        .filter(([, source]) => source)
        .map(([key, source]) => '[' + JSON.stringify(key) + ']:' + source)
        .join(',') +
      '}'
    )
  }
  function sharedGlobals() {
    const rows = []
    let size = 0
    for (const name of Object.getOwnPropertyNames(globalThis)) {
      if (builtIn.has(name)) continue
      try {
        const source = toSource(globalThis[name])
        if (!source || size + source.length > 256 * 1024) continue
        size += source.length
        rows.push([name, source])
      } catch {} // Lo que no se puede copiar no pasa a la otra fase.
    }
    return rows
  }
  let result
  async function runPhase() {
    for (const [name, source] of input.shared ?? []) globalThis[name] = evaluate(source)
    const AsyncFunction = (async () => {}).constructor
    for (const script of scripts) {
      try {
        const legacyTests = Object.create(null)
        const run = new AsyncFunction(
          'pm',
          'console',
          'responseBody',
          'responseCode',
          'setTimeout',
          'clearTimeout',
          'postman',
          'responseTime',
          'tests',
          script.code
        )
        await run(
          pm,
          console,
          response?.text,
          {code: response?.status, name: response?.reason},
          setTimer,
          clearTimer,
          postman,
          response?.ms,
          legacyTests
        )
        // Un callback puede lanzar otra petición o registrar una nueva prueba.
        while (pending.size && !failure) await Promise.race(pending)
        if (failure) throw failure
        for (const [name, value] of Object.entries(legacyTests)) {
          tests.push({name, ok: !!value, ...(!value ? {error: 'La expresión devolvió un valor falso.'} : {})})
        }
      } catch (e) {
        if (skipped) break
        // QuickJS corta el script con «InternalError: interrupted» al agotar el tiempo de CPU.
        const message = String(e) === 'InternalError: interrupted' ? 'Se agotó el tiempo del script.' : String(e)
        return {error: script.label + ' · ' + message}
      }
      if (skipped) break
    }
    return {
      tests,
      logs,
      changes,
      headers: request.headers,
      body: body.raw,
      query: JSON.stringify(query) === initialQuery ? undefined : query.map(p => ({...p, raw: rawPair(p)})),
      pathVars,
      encoded: request.encoded,
      graphql: request.graphql,
      skipped,
      nextRequest,
      shared: phase === 'prerequest' ? sharedGlobals() : undefined
    }
  }
  runPhase().then(
    value => {
      result = value
    },
    e => {
      result = {error: String(e)}
    }
  )
  return function exchange(message) {
    if (!message) return JSON.stringify({result, actions: actions.splice(0)})
    const {id, value, error} = JSON.parse(message)
    const job = callbacks.get(id)
    callbacks.delete(id)
    if (!job) return
    if (error) job.reject(new Error(error))
    else job.resolve(value)
  }
}

// Chai 6 usa eventos al registrar aserciones. Estas dos clases solo existen
// en el módulo de Chai en QuickJS, sin importar el DOM ni funciones de Node.
const chaiEvents = `
class Event {
  constructor(type) { this.type = type }
}
class EventTarget {
  #listeners = new Map()
  addEventListener(type, fn) {
    if (!this.#listeners.has(type)) this.#listeners.set(type, new Set())
    this.#listeners.get(type).add(fn)
  }
  removeEventListener(type, fn) {
    this.#listeners.get(type)?.delete(fn)
  }
  dispatchEvent(event) {
    const listeners = this.#listeners.get(event.type)
    if (listeners) for (const fn of [...listeners]) fn.call(this, event)
    return true
  }
}
`

// CryptoJS solo recibe números al azar del sistema. PBKDF2 conserva los valores por defecto de la versión 3
// que incluye Postman, para que las mismas llamadas den las mismas claves.
async function loadCryptoJS(vm) {
  const source = await readFile(new URL(import.meta.resolve('crypto-js/crypto-js.js')), 'utf8')
  const load = vm.unwrapResult(
    vm.evalCode(
      '(function(random){const root={};(function(window){' +
        source +
        '\n}).call(root,{crypto:{getRandomValues(list){for(let i=0;i<list.length;i++)list[i]=random();return list}}});' +
        'Object.assign(root.CryptoJS.algo.PBKDF2.cfg,{hasher:root.CryptoJS.algo.SHA1,iterations:1});' +
        'globalThis.CryptoJS=root.CryptoJS})',
      'crypto-js.js'
    )
  )
  const random = vm.newFunction('random', () => vm.newNumber(randomInt(2 ** 32)))
  vm.unwrapResult(vm.callFunction(load, vm.undefined, random)).dispose()
  random.dispose()
  load.dispose()
}

const {input, network, cookies, redirects} = workerData
setNetwork(() => network)
// Las cookies que reciben los scripts vuelven al proceso principal, que es quien las guarda.
const received = []
const jar = cookies && cookieJar(cookies)
if (jar) {
  const {set} = jar
  jar.set = (text, address) => {
    received.push([String(address), text])
    return set(text, address)
  }
}
const QuickJS = await getQuickJS()
const vm = QuickJS.newContext()
vm.runtime.setMemoryLimit(48 * 1024 * 1024)
vm.runtime.setMaxStackSize(512 * 1024)
// Solo se descuenta ejecución de JavaScript del presupuesto de CPU. Las esperas
// de red y los temporizadores siguen sujetos al plazo total de scripts.js.
let deadline = Date.now() + 1200
vm.runtime.setInterruptHandler(() => Date.now() >= deadline)
const controller = new AbortController()
const pending = new Map()
const timers = new Map()
let requests = 0,
  scheduled = 0,
  bytes = 0

function dispatch(action) {
  const {kind, id, value} = action
  if (kind === 'cancel') {
    if (timers.has(id)) {
      clearTimeout(timers.get(id))
      timers.delete(id)
      pending.delete(id)
    }
    return
  }
  if (!Number.isSafeInteger(id) || pending.has(id)) throw new Error('Acción de script inválida.')
  if (kind === 'timer') {
    if (++scheduled > 64) throw new Error('Máximo de 64 temporizadores por fase.')
    pending.set(
      id,
      new Promise(resolve => {
        const timer = setTimeout(() => resolve({id, value: true}), Math.min(120000, Math.max(0, Number(value) || 0)))
        timers.set(id, timer)
      })
    )
    return
  }
  if (kind !== 'http') throw new Error('Operación de script desconocida.')
  if (++requests > 16) throw new Error('Máximo de 16 llamadas a pm.sendRequest por fase.')
  const call = scriptRequest(value, {timeout: input.timeout, signal: controller.signal, jar, redirects}).then(
    response => {
      bytes += response.size
      if (bytes > 8 * 1024 * 1024) return {id, error: 'Las respuestas del script superan 8 MiB en total.'}
      return {id, value: response}
    },
    e => ({id, error: String(e.message || e)})
  )
  pending.set(id, call)
}

function drainJobs() {
  while (vm.runtime.hasPendingJob()) {
    if (Date.now() >= deadline) throw new Error('Se agotó el tiempo del script.')
    const result = vm.runtime.executePendingJobs(128)
    if (result.error) {
      const message = vm.dump(result.error)?.message
      result.error.dispose()
      throw new Error(message || 'Falló la tarea asíncrona.')
    }
  }
}

async function drive(exchange) {
  while (true) {
    drainJobs()
    const next = vm.unwrapResult(vm.callFunction(exchange, vm.undefined))
    const json = vm.getString(next)
    next.dispose()
    if (json.length > 4 * 1024 * 1024) throw new Error('Mensaje de script demasiado grande.')
    const {result, actions} = JSON.parse(json)
    if (result) {
      if (json.length > 2 * 1024 * 1024) throw new Error('Resultado de script demasiado grande.')
      return result
    }
    for (const action of actions) dispatch(action)
    if (!pending.size) throw new Error('Promesa sin resolver. Comprueba si falta llamar a done().')
    const start = Date.now()
    const event = await Promise.race(pending.values())
    deadline += Date.now() - start
    pending.delete(event.id)
    timers.delete(event.id)
    const message = vm.newString(JSON.stringify(event))
    try {
      vm.unwrapResult(vm.callFunction(exchange, vm.undefined, message)).dispose()
    } finally {
      message.dispose()
    }
  }
}

let exchange
try {
  const source = await readFile(new URL(import.meta.resolve('chai')), 'utf8')
  const chai = vm.unwrapResult(vm.evalCode(chaiEvents + source, 'chai.mjs', {type: 'module'}))
  try {
    vm.setProp(vm.global, 'chai', chai)
  } finally {
    chai.dispose()
  }
  if (JSON.stringify([input.scripts, input.shared]).includes('CryptoJS')) await loadCryptoJS(vm)
  exchange = vm.unwrapResult(
    vm.evalCode(
      '(' +
        sandbox.toString() +
        ')(JSON.parse(' +
        JSON.stringify(JSON.stringify(input)) +
        '),' +
        dynamicValue.toString() +
        ')'
    )
  )
  parentPort.postMessage({...(await drive(exchange)), received})
} catch (e) {
  parentPort.postMessage({error: Date.now() >= deadline ? 'Se agotó el tiempo del script.' : e.message, received})
} finally {
  controller.abort()
  for (const timer of timers.values()) clearTimeout(timer)
  exchange?.dispose()
  vm.dispose()
}
