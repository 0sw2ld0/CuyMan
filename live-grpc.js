// gRPC sobre HTTP/2: lee los servicios de archivos .proto o de la reflexión del servidor, y hace llamadas de los
// cuatro tipos. https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md
import {createHash} from 'node:crypto'
import http2 from 'node:http2'
import {promisify} from 'node:util'
import {gunzip} from 'node:zlib'
import protobuf from 'protobufjs'
import descriptor from 'protobufjs/ext/descriptor.js'
import protojson from 'protobufjs/ext/protojson.js'
import {maxMessage} from './live-ws.js'
import {openStream} from './network.js'
import {t} from './public/i18n.js'

const unzip = promisify(gunzip)
const statuses =
  'OK CANCELLED UNKNOWN INVALID_ARGUMENT DEADLINE_EXCEEDED NOT_FOUND ALREADY_EXISTS PERMISSION_DENIED RESOURCE_EXHAUSTED FAILED_PRECONDITION ABORTED OUT_OF_RANGE UNIMPLEMENTED INTERNAL UNAVAILABLE DATA_LOSS UNAUTHENTICATED'.split(
    ' '
  )
export const statusName = code => (statuses[code] ? code + ' ' + statuses[code] : String(code))

// Solo lo que CuyMan usa del servicio de reflexión. Las versiones v1 y v1alpha son iguales.
const reflection = protobuf.parse(`syntax = "proto3";
message Request { oneof ask { string file_by_filename = 3; string file_containing_symbol = 4; string list_services = 7; } }
message Files { repeated bytes file_descriptor_proto = 1; }
message Service { string name = 1; }
message Services { repeated Service service = 1; }
message Failure { int32 error_code = 1; string error_message = 2; }
message Response { oneof answer { Files file_descriptor_response = 4; Services list_services_response = 6; Failure error_response = 7; } }`).root

const frame = bytes => {
  const head = Buffer.alloc(5)
  head.writeUInt32BE(bytes.length, 1)
  return Buffer.concat([head, bytes])
}
function decodeMessage(text) {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}
const pairs = headers =>
  Object.entries(headers).flatMap(([key, value]) =>
    key.startsWith(':') ? [] : [value].flat().map(item => [key, String(item)])
  )

async function openSession(target, signal) {
  const stream = await openStream(target, signal, {alpn: ['h2']})
  if (target.protocol === 'https:' && stream.alpnProtocol !== 'h2') {
    stream.destroy()
    throw Error(t('El servidor no ofrece HTTP/2, que gRPC necesita.'))
  }
  const session = http2.connect(target.origin, {createConnection: () => stream})
  session.on('error', () => {}) // Cada llamada recibe su propio error.
  return session
}

// Una llamada: `onMessage` recibe los bytes de cada mensaje y `done` el estado final.
function startCall(session, target, path, fields, {onHeaders, onMessage, seconds}) {
  const headers = Object.fromEntries(Object.entries(fields).filter(([name]) => !/^(content-|te$)/.test(name)))
  const stream = session.request({
    ':method': 'POST',
    ':path': target.pathname.replace(/\/$/, '') + '/' + path,
    'content-type': 'application/grpc',
    te: 'trailers',
    'grpc-accept-encoding': 'identity,gzip',
    'user-agent': 'CuyMan',
    ...(seconds ? {'grpc-timeout': seconds + 'S'} : {}),
    ...headers
  })
  const done = new Promise(resolve => {
    let rest = Buffer.alloc(0)
    let queue = Promise.resolve()
    let final, error, timer
    const status = found => {
      if (found['grpc-status'] === undefined) return
      final = {code: Number(found['grpc-status']), message: decodeMessage(String(found['grpc-message'] ?? ''))}
    }
    if (seconds)
      timer = setTimeout(
        () => {
          final ??= {code: 4, message: t('Tiempo de espera agotado ({seconds} s).', {seconds})}
          stream.close(http2.constants.NGHTTP2_CANCEL)
        },
        seconds * 1000 + 500
      )
    stream.on('response', found => {
      onHeaders?.(pairs(found))
      if (found[':status'] !== 200)
        final = {code: 2, message: t('El servidor respondió HTTP {status}.', {status: found[':status']})}
      status(found)
    })
    stream.on('trailers', found => {
      status(found)
      onHeaders?.(pairs(found), true)
    })
    stream.on('error', problem => {
      error = problem
    })
    async function read(bytes, zipped) {
      const body = zipped ? await unzip(bytes, {maxOutputLength: maxMessage}) : bytes
      await onMessage(body)
    }
    stream.on('data', chunk => {
      rest = rest.length ? Buffer.concat([rest, chunk]) : chunk
      while (rest.length >= 5) {
        const length = rest.readUInt32BE(1)
        if (length > maxMessage) {
          final = {code: 8, message: t('El mensaje supera {n} MiB.', {n: maxMessage / 1024 / 1024})}
          return stream.close(http2.constants.NGHTTP2_CANCEL)
        }
        if (rest.length < 5 + length) break
        const [bytes, zipped] = [rest.subarray(5, 5 + length), rest[0] === 1]
        rest = rest.subarray(5 + length)
        queue = queue
          .then(() => read(bytes, zipped))
          .catch(problem => {
            final = {code: 13, message: problem.message}
            stream.close(http2.constants.NGHTTP2_CANCEL)
          })
      }
      // Los mensajes se entregan en orden, y mientras tanto no se lee más.
      stream.pause()
      queue.then(() => stream.resume())
    })
    stream.on('close', async () => {
      clearTimeout(timer)
      await queue
      resolve(final ?? {code: 14, message: error?.message ?? t('El servidor cerró la llamada sin dar un estado.')})
    })
  })
  return {
    write: bytes =>
      new Promise((resolve, reject) => {
        if (stream.writableEnded || stream.destroyed) return reject(Error(t('La llamada ya no admite más mensajes.')))
        stream.write(frame(bytes), error => (error ? reject(error) : resolve()))
      }),
    end: () => stream.end(),
    cancel: () => stream.close(http2.constants.NGHTTP2_CANCEL),
    done
  }
}

// Pregunta al servidor por sus servicios y descarga sus definiciones.
async function reflect(session, target, fields, seconds) {
  const [Request, Response] = ['Request', 'Response'].map(name => reflection.lookupType(name))
  for (const version of ['v1', 'v1alpha']) {
    const waiting = []
    const call = startCall(
      session,
      target,
      `grpc.reflection.${version}.ServerReflection/ServerReflectionInfo`,
      fields,
      {
        seconds,
        onMessage: bytes => waiting.shift()?.resolve(Response.decode(bytes))
      }
    )
    let ended
    const finished = call.done.then(status => {
      ended = status
      for (const {reject} of waiting.splice(0)) reject(status)
    })
    const ask = question =>
      new Promise((resolve, reject) => {
        if (ended) return reject(ended)
        waiting.push({resolve, reject})
        call.write(Request.encode(question).finish()).catch(() => {})
      })
    try {
      const listed = await ask({listServices: '*'})
      const failure = listed.errorResponse
      if (failure) throw {code: 2, message: failure.errorMessage}
      const names = listed.listServicesResponse.service.map(service => service.name)
      const files = new Map()
      const add = answer => {
        for (const bytes of answer.fileDescriptorResponse?.fileDescriptorProto ?? []) {
          const file = descriptor.FileDescriptorProto.decode(bytes)
          files.set(file.name, file)
        }
      }
      for (const name of names) if (!name.startsWith('grpc.reflection.')) add(await ask({fileContainingSymbol: name}))
      const asked = new Set()
      for (
        let missing;
        (missing = [...files.values()].flatMap(f => f.dependency).find(n => !files.has(n) && !asked.has(n)));
      ) {
        asked.add(missing)
        add(await ask({fileByFilename: missing}))
      }
      call.end()
      return protobuf.Root.fromDescriptor({file: [...files.values()]}, {keepCase: true})
    } catch (status) {
      call.cancel()
      await finished
      if (status instanceof Error) throw status
      if (status.code === 12) continue // Prueba con la versión anterior.
      // eslint-disable-next-line preserve-caught-error -- es el estado de la llamada, no un error
      throw Error(
        t('No se pudieron leer los servicios. {status} {message}', {
          status: statusName(status.code),
          message: status.message
        })
      )
    }
  }
  throw Error(t('Este servidor no ofrece reflexión. Carga sus archivos .proto.'))
}

export function parseProtos(files) {
  const root = new protobuf.Root()
  const missing = new Set()
  const added = new Set()
  const known = name => files.some(file => file.name === name || name.endsWith('/' + file.name))
  for (const {name, text} of files) {
    let parsed
    try {
      parsed = protobuf.parse(text, root, {keepCase: true})
    } catch (error) {
      throw Error(t('{file}: {error}', {file: name, error: error.message}), {cause: error})
    }
    for (const path of parsed.imports ?? []) {
      const common = protobuf.common.get(path)
      if (common && !added.has(path)) root.addJSON(common.nested)
      if (common) added.add(path)
      else if (!known(path)) missing.add(path)
    }
  }
  try {
    root.resolveAll()
  } catch (error) {
    const list = [...missing].join(', ')
    throw Error(error.message + (list ? '. ' + t('Añade también {files}.', {files: list}) : ''), {cause: error})
  }
  return root
}

const samples = {
  string: '',
  bytes: '',
  bool: false,
  double: 0,
  float: 0,
  int64: '0',
  uint64: '0',
  sint64: '0',
  fixed64: '0',
  sfixed64: '0'
}
const known = {
  '.google.protobuf.Timestamp': '2026-01-01T00:00:00Z',
  '.google.protobuf.Duration': '1s',
  '.google.protobuf.FieldMask': '',
  '.google.protobuf.Struct': {},
  '.google.protobuf.Value': null,
  '.google.protobuf.ListValue': [],
  '.google.protobuf.Empty': {},
  '.google.protobuf.Any': {}
}
// Mensaje de ejemplo con todos los campos. De un oneof solo pone el primero.
export function sample(type, depth = 0) {
  if (type.fullName in known) return known[type.fullName]
  if (/^\.google\.protobuf\.\w+Value$/.test(type.fullName)) return samples[type.fields.value.type] ?? 0
  const out = {}
  for (const field of type.fieldsArray) {
    field.resolve()
    const {partOf, resolvedType} = field
    if (partOf && partOf.fieldsArray.length > 1 && partOf.fieldsArray[0] !== field) continue
    let value = samples[field.type] ?? 0
    if (resolvedType instanceof protobuf.Enum) value = Object.keys(resolvedType.values)[0]
    else if (resolvedType) {
      if (depth > 3) continue
      value = sample(resolvedType, depth + 1)
    }
    out[field.name] = field.map ? {} : field.repeated ? [value] : value
  }
  return out
}

function listServices(root) {
  const services = []
  const visit = node => {
    if (node instanceof protobuf.Service) {
      const name = node.fullName.slice(1)
      const methods = node.methodsArray.map(method => {
        method.resolve()
        return {
          path: name + '/' + method.name,
          name: method.name,
          client: !!method.requestStream,
          server: !!method.responseStream,
          input: method.resolvedRequestType.name,
          output: method.resolvedResponseType.name,
          example: JSON.stringify(sample(method.resolvedRequestType), null, 2)
        }
      })
      services.push({name, methods})
    }
    for (const child of node.nestedArray ?? []) visit(child)
  }
  visit(root)
  return services.filter(service => !service.name.startsWith('grpc.reflection.'))
}

// Las definiciones se conservan mientras la app está abierta. `fresh` las vuelve a leer.
async function schemaFor({target, options, schemas, fresh}, reflectNow) {
  const files = Array.isArray(options.protos) ? options.protos : []
  const source = files.length ? JSON.stringify(files) : target.origin + target.pathname
  const key = createHash('sha256').update(source).digest('hex')
  if (fresh || !schemas.has(key)) {
    const root = files.length ? parseProtos(files) : await reflectNow()
    schemas.delete(key)
    schemas.set(key, root)
    if (schemas.size > 10) schemas.delete(schemas.keys().next().value)
  }
  return schemas.get(key)
}

export async function describeGrpc({target, fields, signal, seconds, options, schemas}) {
  let session
  try {
    const root = await schemaFor({target, options, schemas, fresh: true}, async () => {
      session = await openSession(target, signal)
      return reflect(session, target, fields, seconds)
    })
    const services = listServices(root)
    if (!services.length) throw Error(t('No hay servicios en esas definiciones.'))
    return {services}
  } finally {
    session?.destroy()
  }
}

export async function callGrpc({target, fields, signal, seconds, options, emit, schemas}) {
  const {method: path} = options
  if (!/^[\w.]+\/\w+$/.test(path ?? '')) throw Error(t('Elige el método que quieres llamar.'))
  let session
  const connect = async () => (session ??= await openSession(target, signal))
  let method
  try {
    const root = await schemaFor({target, options, schemas}, async () =>
      reflect(await connect(), target, fields, seconds)
    )
    const [service, name] = path.split('/')
    const found = root.lookup(service)
    method = found instanceof protobuf.Service ? found.methods[name] : undefined
    if (!method) throw Error(t('El servicio no tiene el método {path}.', {path}))
    method.resolve()
    await connect()
  } catch (error) {
    session?.destroy()
    throw error
  }
  const {resolvedRequestType: input, resolvedResponseType: output, requestStream, responseStream} = method
  function encode(data) {
    try {
      return input.encode(protojson.fromJsonString(input, data.toString())).finish()
    } catch (error) {
      if (!requestStream) session.destroy()
      const details = {type: input.name, error: error.message.replace(/^\./, '')}
      throw Error(t('El mensaje no encaja con {type}. {error}', details), {cause: error})
    }
  }
  // Si el cliente manda un solo mensaje, va con la llamada. Así un error en él no llega a abrirla.
  const only = requestStream ? undefined : encode(options.text || '{}')
  let headers = []
  const call = startCall(session, target, path, fields, {
    // Un flujo puede durar lo que haga falta; una llamada simple respeta el tiempo de espera.
    seconds: requestStream || responseStream ? undefined : seconds,
    onHeaders(found, trailers) {
      headers = [...headers, ...(trailers ? found.map(([key, value]) => ['trailer · ' + key, value]) : found)]
      emit.update({headers})
    },
    onMessage: bytes => emit.message(Buffer.from(protojson.toJsonString(output, output.decode(bytes))))
  })
  let canceled = false
  call.done.then(({code, message}) => {
    session.destroy()
    if (canceled) return emit.close({reason: t('Llamada cancelada')})
    emit.close({status: statusName(code), reason: code === 0 && message === 'OK' ? '' : message, failed: code !== 0})
  })
  emit.open({detail: path, client: !!requestStream})
  if (only) call.write(only).then(call.end, () => {})
  return {
    async send({data, binary}) {
      if (binary) throw Error(t('gRPC envía los mensajes en JSON.'))
      if (!requestStream) throw Error(t('La llamada ya no admite más mensajes.'))
      await call.write(encode(data))
    },
    end: () => call.end(),
    close() {
      canceled = true
      call.cancel()
    },
    stop: () => session.destroy()
  }
}
