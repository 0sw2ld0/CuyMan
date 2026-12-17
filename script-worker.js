import { parentPort, workerData } from 'node:worker_threads'
import { readFile } from 'node:fs/promises'
import { getQuickJS } from 'quickjs-emscripten'

// Esta función se convierte en código para el intérprete WebAssembly. Ningún
// objeto de Node, función del anfitrión ni descriptor de archivo cruza el límite.
function sandbox(input) {
  const { request, response, scopes, scripts, phase } = input
  const tests = [], logs = [], changes = []
  const print = (...args) => {
    if (logs.length < 100) logs.push(args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ').slice(0, 4000))
  }
  const console = { log: print, info: print, warn: print, error: print, debug: print }
  const maps = {}
  const makeScope = name => {
    const map = maps[name] = new Map((scopes[name] || []).filter(r => r.enabled).map(r => [r.key, r.value]))
    return {
      get: key => map.get(key), has: key => map.has(key),
      set(key, value) {
        key = String(key)
        map.set(key, value)
        changes.push([name, key, String(value)])
      },
      unset(key) { map.delete(key); changes.push([name, String(key), null]) },
      clear() { for (const key of map.keys()) this.unset(key) },
      toObject: () => Object.fromEntries(map),
      replaceIn: text => String(text).replace(/{{\s*([^{}]+?)\s*}}/g, (m,k) => map.has(k) ? map.get(k) : m)
    }
  }
  function headers(rows) {
    const same = (h,k) => h.key.toLowerCase() === k.toLowerCase()
    return {
      get: k => rows.find(h => same(h,k))?.value,
      has: k => rows.some(h => same(h,k)),
      add: h => rows.push({key: String(h.key), value: String(h.value)}),
      remove(k) { for (let i = rows.length-1; i >= 0; i--) if (same(rows[i],k)) rows.splice(i,1) },
      upsert(h) { this.remove(h.key); this.add(h) },
      all: () => rows.slice(), each: fn => rows.forEach(fn),
      toObject: () => Object.fromEntries(rows.map(h => [h.key,h.value]))
    }
  }
  const body = { mode: request.mode, raw: request.body, update(v) { this.raw = String(v) } }
  const pm = {
    info: { eventName: phase, requestName: request.name, requestId: request.id },
    globals: makeScope('globals'), collectionVariables: makeScope('collection'), environment: makeScope('environment'),
    variables: makeScope('local'), expect: chai.expect,
    request: { method: request.method, url: request.url, headers: headers(request.headers), body },
    test(name, fn) {
      try {
        if (fn.length || fn.constructor.name === 'AsyncFunction') throw new Error('Prueba asíncrona no admitida.')
        const value = fn()
        if (value?.then) throw new Error('Prueba asíncrona no admitida.')
        tests.push({ name: String(name), ok: true })
      } catch (e) { tests.push({ name: String(name), ok: false, error: String(e) }) }
    }
  }
  pm.test.skip = name => tests.push({name: String(name), skipped: true})
  pm.test.index = () => tests.length
  const ordered = [maps.local, maps.environment, maps.collection, maps.globals]
  pm.variables.get = key => ordered.find(m => m.has(key))?.get(key)
  pm.variables.has = key => ordered.some(m => m.has(key))
  pm.variables.toObject = () => Object.fromEntries(ordered.slice().reverse().flatMap(m => [...m]))
  pm.variables.replaceIn = text => String(text).replace(/{{\s*([^{}]+?)\s*}}/g, (m,k) =>
    k === '$timestamp' ? Math.floor(Date.now()/1000) : pm.variables.has(k) ? pm.variables.get(k) : m)
  if (response) {
    const { status: code, reason: status, ms, size, text } = response
    const responseHeaders = headers(response.headers)
    const have = {
      status: value => chai.expect(typeof value === 'number' ? code : status).to.equal(value),
      header(key, value) {
        chai.expect(responseHeaders.has(key), key).to.equal(true)
        if (value !== undefined) chai.expect(responseHeaders.get(key)).to.equal(value)
      },
      body(value) { if (value === undefined) chai.expect(text).not.to.be.empty; else chai.expect(text).to.equal(value) },
      jsonBody(path, value) {
        const data = JSON.parse(text)
        if (path !== undefined) chai.expect(data).to.have.nested.property(path)
        if (arguments.length > 1) chai.expect(data).to.have.deep.nested.property(path, value)
      }
    }
    have.statusCode = have.status
    const be = {}
    for (const [name, valid] of Object.entries({ ok: code === 200, success: code >= 200 && code < 300,
      clientError: code >= 400 && code < 500, serverError: code >= 500, json: responseHeaders.get('Content-Type')?.includes('json') })) {
      Object.defineProperty(be, name, { get() { chai.expect(!!valid, name).to.equal(true); return true } })
    }
    pm.response = { code, status, responseTime: ms, responseSize: size, headers: responseHeaders,
      json: () => JSON.parse(text), text: () => text, to: { have, be } }
  }
  let error
  for (const script of scripts) {
    try {
      // Function pertenece a QuickJS, dentro del runtime sin acceso al host.
      const run = new Function('pm','console','responseBody','responseCode', '"use strict";\n' + script.code)
      const value = run(pm, console, response?.text, { code: response?.status, name: response?.reason })
      if (value?.then) throw new Error('Solo se admiten scripts síncronos.')
    } catch (e) { error = script.label + ' · ' + String(e); break }
  }
  return JSON.stringify({ tests, logs, changes, error, headers: request.headers, body: body.raw })
}

const QuickJS = await getQuickJS()
const vm = QuickJS.newContext()
vm.runtime.setMemoryLimit(48 * 1024 * 1024)
vm.runtime.setMaxStackSize(512 * 1024)
const deadline = Date.now() + 1200
vm.runtime.setInterruptHandler(() => Date.now() > deadline)
function evaluate(source) {
  const result = vm.evalCode(source)
  if (result.error) {
    const error = vm.dump(result.error)
    result.error.dispose()
    throw new Error(error?.message || 'Error de JavaScript')
  }
  return result.value
}
try {
  evaluate(await readFile(new URL('./node_modules/chai/chai.js', import.meta.url), 'utf8')).dispose()
  const handle = evaluate('(' + sandbox.toString() + ')(JSON.parse(' + JSON.stringify(JSON.stringify(workerData)) + '))')
  const json = vm.getString(handle)
  handle.dispose()
  if (json.length > 2 * 1024 * 1024) throw new Error('Resultado de script demasiado grande.')
  parentPort.postMessage(JSON.parse(json))
} catch (e) {
  parentPort.postMessage({error: Date.now() >= deadline ? 'Se agotó el tiempo del script.' : e.message})
} finally { vm.dispose() }
