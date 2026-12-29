// Librerías que Postman ofrece en sus scripts. Su código se ejecuta en QuickJS, igual que el script. El anfitrión
// solo entrega el texto de los archivos de estos paquetes y números al azar.
// `overrides` en package.json fija las dependencias de cheerio en versiones sin alertas de seguridad. Si se cambian,
// test/scripts.test.js comprueba que sigan siendo compatibles.
import {randomInt} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname, join, relative, sep} from 'node:path'
import {t} from './public/i18n.js'

const local = createRequire(import.meta.url)
const root = dirname(dirname(local.resolve('lodash/package.json')))
const entries = {
  ajv: 'ajv',
  buffer: 'buffer/',
  cheerio: 'cheerio/lib/esm/slim.js',
  'crypto-js': 'crypto-js/crypto-js.js',
  'csv-parse': 'csv-parse/dist/cjs/sync.cjs',
  events: 'events/',
  lodash: 'lodash/lodash.js',
  moment: 'moment/moment.js',
  tv4: 'tv4/tv4.js',
  uuid: 'uuid/dist/cjs-browser/index.js',
  xml2js: 'xml2js'
}
const read = file => readFileSync(join(root, file), 'utf8')

// Ruta dentro de node_modules. Un archivo de fuera no se puede leer.
function inside(file) {
  const path = relative(root, file)
  if (!path || path.startsWith('..') || /^([a-z]:|[\\/])/i.test(path)) throw new Error('Archivo no permitido.')
  return path.split(sep).join('/')
}

function resolve(id, parent) {
  if (parent) return inside(createRequire(join(root, parent)).resolve(id))
  const entry = entries[id]
  return /\.c?js$/.test(entry) ? entry : inside(local.resolve(entry))
}

// Punto de entrada de los paquetes que solo existen como módulos ES, que createRequire no resuelve.
function resolveModule(id, parent) {
  if (id.startsWith('.')) return inside(join(root, dirname(parent), id))
  const [name, ...rest] = id.split('/')
  const key = ['.', ...rest].join('/')
  for (let dir = dirname(parent); ; dir = dirname(dir)) {
    const folder = dir === '.' ? name : dir + '/node_modules/' + name
    let manifest
    try {
      manifest = JSON.parse(read(folder + '/package.json'))
    } catch {
      if (dir === '.') throw new Error('Falta el módulo ' + id)
      continue
    }
    const entry = manifest.exports?.[key]
    const file = entry?.import?.default ?? entry?.import ?? entry?.default ?? manifest.module ?? manifest.main
    return inside(join(root, folder, file))
  }
}

// Se convierte en código para QuickJS, así que no usa nada de fuera.
function bootstrap(source, moduleOf, random, unavailable) {
  const cache = new Map()
  const crypto = {
    getRandomValues(list) {
      for (let i = 0; i < list.length; i++) list[i] = random()
      return list
    }
  }
  const define = (name, get) =>
    Object.defineProperty(globalThis, name, {
      configurable: true,
      get,
      set(value) {
        Object.defineProperty(globalThis, name, {value, writable: true, configurable: true})
      }
    })
  const console = {log() {}, warn() {}, error() {}}
  class WritableStream {}
  // Lo que las librerías piden a Node y solo usan en funciones que aquí no se llaman.
  const node = {
    buffer: () => library('buffer'),
    events: () => library('events'),
    stream: () => {
      class Stream extends library('events') {}
      return Object.assign(Stream, {Stream, Readable: Stream, Writable: Stream, Duplex: Stream, Transform: Stream})
    },
    string_decoder: () => ({StringDecoder: class {}}),
    timers: () => ({setImmediate: fn => void Promise.resolve().then(fn)})
  }
  function load(id, parent) {
    const [path, code] = JSON.parse(source(id, parent))
    if (cache.has(path)) return cache.get(path).exports
    const module = {exports: {}}
    cache.set(path, module)
    try {
      if (path.endsWith('.json')) module.exports = JSON.parse(code)
      else {
        const need = name => {
          const core = name.replace(/^node:/, '')
          return Object.hasOwn(node, core) && path.split('/')[0] !== core ? node[core]() : load(name, path)
        }
        const scope = {
          exports: module.exports,
          module,
          require: need,
          window: {crypto},
          crypto,
          console,
          WritableStream
        }
        const run = new Function(...Object.keys(scope), code)
        run.apply(module.exports, Object.values(scope))
      }
    } catch (e) {
      cache.delete(path)
      throw e
    }
    return module.exports
  }
  const adjust = {
    // PBKDF2 conserva los valores por defecto de CryptoJS 3, la versión de Postman, para dar las mismas claves.
    'crypto-js'(CryptoJS) {
      Object.assign(CryptoJS.algo.PBKDF2.cfg, {hasher: CryptoJS.algo.SHA1, iterations: 1})
      return CryptoJS
    },
    'csv-parse': ({parse}) => Object.assign((...args) => parse(...args), {parse}),
    // Postman ofrece lodash 3 en «_». Se añaden los nombres que ya no existen en la 4.
    lodash(_) {
      const old = {
        all: 'every',
        any: 'some',
        callback: 'iteratee',
        collect: 'map',
        compose: 'flowRight',
        contains: 'includes',
        detect: 'find',
        findWhere: 'find',
        foldl: 'reduce',
        foldr: 'reduceRight',
        include: 'includes',
        indexBy: 'keyBy',
        inject: 'reduce',
        methods: 'functions',
        object: 'zipObject',
        padLeft: 'padStart',
        padRight: 'padEnd',
        pairs: 'toPairs',
        pluck: 'map',
        select: 'filter',
        trimLeft: 'trimStart',
        trimRight: 'trimEnd',
        unique: 'uniq',
        where: 'filter'
      }
      const missing = Object.entries(old).filter(([name]) => !_[name])
      _.mixin(Object.fromEntries(missing.map(([name, current]) => [name, _[current]])))
      return _
    }
  }
  const ready = new Map()
  let loading
  function library(name) {
    if (!ready.has(name)) {
      loading = name
      const value = name === 'cheerio' ? {load: moduleOf(name).load} : load(name, '')
      loading = undefined
      ready.set(name, Object.hasOwn(adjust, name) ? adjust[name](value) : value)
    }
    return ready.get(name)
  }
  const bytes = (value, from, to) => library('buffer').Buffer.from(String(value), from).toString(to)
  const own = {
    atob: () => value => bytes(value, 'base64', 'latin1'),
    btoa: () => value => {
      if (/[^\0-\xff]/.test(value)) throw new Error('btoa · El texto tiene caracteres fuera de Latin1.')
      return bytes(value, 'latin1', 'base64')
    },
    chai: () => globalThis.chai
  }
  const names = {
    ajv: 'ajv',
    buffer: 'buffer',
    cheerio: 'cheerio',
    'crypto-js': 'crypto-js',
    'csv-parse/lib/sync': 'csv-parse',
    'csv-parse/sync': 'csv-parse',
    events: 'events',
    lodash: 'lodash',
    moment: 'moment',
    tv4: 'tv4',
    uuid: 'uuid',
    xml2js: 'xml2js'
  }
  const required = new Map()
  function require(name) {
    name = String(name)
    if (!required.has(name)) {
      if (Object.hasOwn(own, name)) required.set(name, own[name]())
      else if (Object.hasOwn(names, name)) required.set(name, library(names[name]))
      else {
        const list = [...Object.keys(own), ...Object.keys(names)].sort().join(', ')
        throw new Error(unavailable.replace('{name}', () => name).replace('{list}', list))
      }
    }
    return required.get(name)
  }
  function xml2Json(text) {
    let json = {}
    const options = {explicitArray: false, async: false, trim: true, mergeAttrs: false}
    library('xml2js').parseString(text, options, (error, result) => {
      json = result
    })
    return json
  }
  // Mientras se carga, lodash mira si ya hay otro «_».
  define('_', () => (loading === 'lodash' ? undefined : require('lodash')))
  define('CryptoJS', () => require('crypto-js'))
  define('Buffer', () => require('buffer').Buffer)
  for (const name of ['atob', 'btoa', 'cheerio', 'tv4']) define(name, () => require(name))
  define('xml2Json', () => xml2Json)
  define('require', () => require)
  // Nombre de una librería ya cargada, para volver a pedirla en la fase siguiente.
  return value => [...required].find(([, library]) => library === value)?.[0]
}

// Deja en el intérprete require y las variables globales de Postman. Cada librería se carga al usarla.
export function installLibraries(vm) {
  // Un import() del script no puede cargar módulos. Solo se aceptan mientras se prepara una librería.
  let preparing = false
  vm.runtime.setModuleLoader(
    name => {
      if (!preparing) throw new Error('import() no está disponible en los scripts.')
      const code = read(name)
      // cheerio espera isTag en domutils, que lo quitó en la versión 4. Las anteriores tienen alertas de seguridad.
      if (name === 'domutils/dist/index.js') return code + "\nexport {isTag} from 'domhandler'"
      // boolbase, del que depende cheerio, no tiene versión como módulo ES.
      return /^module\.exports/m.test(code) ? `const module = {}; ${code}; export default module.exports` : code
    },
    (parent, id) => {
      if (!preparing) throw new Error('import() no está disponible en los scripts.')
      return resolveModule(id, parent)
    }
  )
  const source = vm.newFunction('source', (id, parent) => {
    const path = resolve(vm.getString(id), vm.getString(parent))
    return vm.newString(JSON.stringify([path, read(path)]))
  })
  const moduleOf = vm.newFunction('moduleOf', name => {
    const path = entries[vm.getString(name)]
    preparing = true
    try {
      return vm.unwrapResult(vm.evalCode(read(path), path, {type: 'module'}))
    } finally {
      preparing = false
    }
  })
  const random = vm.newFunction('random', () => vm.newNumber(randomInt(2 ** 32)))
  const message = vm.newString(t('require("{name}") no está disponible en los scripts. Puedes usar {list}.'))
  const start = vm.unwrapResult(vm.evalCode('(' + bootstrap.toString() + ')'))
  try {
    return vm.unwrapResult(vm.callFunction(start, vm.undefined, source, moduleOf, random, message))
  } finally {
    for (const handle of [source, moduleOf, random, message, start]) handle.dispose()
  }
}
