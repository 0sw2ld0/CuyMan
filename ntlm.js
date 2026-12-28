// NTLM v2 sobre HTTP (MS-NLMP y MS-NTHT). El servidor autentica la conexión, así que los dos mensajes van por la misma.
import {createHmac, randomBytes} from 'node:crypto'
import {t} from './public/i18n.js'

const utf16 = text => Buffer.from(text, 'utf16le')
const hmac = (key, ...parts) => parts.reduce((h, part) => h.update(part), createHmac('md5', key)).digest()
const rotate = (n, by) => (n << by) | (n >>> (32 - by))

// MD4 (RFC 1320). Node.js ya no lo incluye y la clave de NTLM lo necesita.
export function md4(data) {
  const padded = Buffer.alloc((((data.length + 8) >> 6) + 1) * 64)
  data.copy(padded)
  padded[data.length] = 0x80
  padded.writeBigUInt64LE(BigInt(data.length) * 8n, padded.length - 8)
  const rounds = [
    [(x, y, z) => (x & y) | (~x & z), 0, [3, 7, 11, 19], i => i],
    [(x, y, z) => (x & y) | (x & z) | (y & z), 0x5a827999, [3, 5, 9, 13], i => (i % 4) * 4 + (i >> 2)],
    [(x, y, z) => x ^ y ^ z, 0x6ed9eba1, [3, 9, 11, 15], i => [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15][i]]
  ]
  let state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]
  for (let block = 0; block < padded.length; block += 64) {
    let [a, b, c, d] = state
    for (const [mix, constant, shifts, position] of rounds)
      for (let i = 0; i < 16; i++) {
        const word = padded.readInt32LE(block + position(i) * 4)
        ;[a, b, c, d] = [d, rotate((a + mix(b, c, d) + word + constant) | 0, shifts[i % 4]), b, c]
      }
    state = [a, b, c, d].map((n, i) => (n + state[i]) | 0)
  }
  const out = Buffer.alloc(16)
  state.forEach((n, i) => out.writeInt32LE(n | 0, i * 4))
  return out
}

const signature = Buffer.from('NTLMSSP\0')
// Unicode, NTLM, firma, seguridad de sesión ampliada, datos del destino y cifrado de 128 y 56 bits.
const flags = {unicode: 0x1, target: 0x4, ntlm: 0x200, sign: 0x8000, extended: 0x80000, info: 0x800000}
const wanted = Object.values(flags).reduce((all, flag) => all | flag, 0xa0000000) >>> 0

export function negotiateMessage() {
  const message = Buffer.alloc(32)
  signature.copy(message)
  message.writeUInt32LE(1, 8)
  message.writeUInt32LE(wanted, 12)
  message.writeUInt32LE(32, 20)
  message.writeUInt32LE(32, 28)
  return message
}

const slice = (message, at) => {
  const [length, offset] = [message.readUInt16LE(at), message.readUInt32LE(at + 4)]
  if (offset + length > message.length) throw Error('NTLM')
  return message.subarray(offset, offset + length)
}
// Fecha del servidor, si la envía: evita fallos cuando los relojes no coinciden.
function timestamp(info) {
  for (let at = 0; at + 4 <= info.length;) {
    const [id, length] = [info.readUInt16LE(at), info.readUInt16LE(at + 2)]
    if (id === 0) return
    if (id === 7 && length === 8) return info.subarray(at + 4, at + 12)
    at += 4 + length
  }
}
const windowsTime = now => {
  const time = Buffer.alloc(8)
  time.writeBigUInt64LE((BigInt(now) + 11644473600000n) * 10000n)
  return time
}

export function ntlmResponses({user, domain, secret}, {challenge, info}, {nonce = randomBytes(8), time} = {}) {
  const received = timestamp(info)
  time ??= received ?? windowsTime(Date.now())
  const key = hmac(md4(utf16(secret)), utf16(user.toUpperCase() + domain))
  const blob = Buffer.concat([
    Buffer.from([1, 1, 0, 0, 0, 0, 0, 0]),
    time,
    nonce,
    Buffer.alloc(4),
    info,
    Buffer.alloc(4)
  ])
  return {
    nt: Buffer.concat([hmac(key, challenge, blob), blob]),
    // Con fecha del servidor, la respuesta antigua va vacía.
    lm: received ? Buffer.alloc(24) : Buffer.concat([hmac(key, challenge, nonce), nonce])
  }
}

export function authenticateMessage(auth, received, options) {
  let challenge, info
  try {
    if (!received.subarray(0, 8).equals(signature) || received.readUInt32LE(8) !== 2) throw Error('NTLM')
    challenge = received.subarray(24, 32)
    if (challenge.length < 8) throw Error('NTLM')
    info = received.length >= 48 ? slice(received, 40) : Buffer.alloc(0)
  } catch (cause) {
    throw new Error(t('El servidor envió un reto NTLM que no se puede leer.'), {cause})
  }
  // El usuario también se puede escribir como DOMINIO\usuario.
  const [, prefix, name] = /^([^\\]+)\\(.+)$/s.exec(auth.user) ?? []
  const [user, domain] = [name ?? auth.user, auth.domain || prefix || '']
  const {nt, lm} = ntlmResponses({user, domain, secret: auth.secret}, {challenge, info}, options)
  const parts = [lm, nt, utf16(domain), utf16(user), utf16(auth.workstation ?? ''), Buffer.alloc(0)]
  const head = Buffer.alloc(64)
  signature.copy(head)
  head.writeUInt32LE(3, 8)
  let offset = head.length
  parts.forEach((part, i) => {
    head.writeUInt16LE(part.length, 12 + i * 8)
    head.writeUInt16LE(part.length, 14 + i * 8)
    head.writeUInt32LE(offset, 16 + i * 8)
    offset += part.length
  })
  head.writeUInt32LE((received.readUInt32LE(20) & wanted) >>> 0 || wanted, 60)
  return Buffer.concat([head, ...parts])
}

const offers = headers =>
  headers.filter(([key]) => key.toLowerCase() === 'www-authenticate').flatMap(([, value]) => value.split(/\s*,\s*/))

// Termina la autorización a partir de un 401. `deliver` envía siempre por la misma conexión.
export async function ntlmExchange(request, auth, refused, deliver) {
  const offered = offers(refused.headers).map(text => text.toLowerCase())
  // Los servidores Windows aceptan los mismos mensajes con el nombre Negotiate.
  const scheme = ['NTLM', 'Negotiate'].find(name => offered.includes(name.toLowerCase()))
  if (!scheme) return refused
  const ask = (message, body) =>
    deliver({
      ...request,
      body,
      headers: [...request.headers, ['Authorization', scheme + ' ' + message.toString('base64')]]
    })
  // El cuerpo solo viaja con el último mensaje, cuando el servidor ya puede aceptarlo.
  const reply = await ask(negotiateMessage(), '')
  const [, challenge] =
    offers(reply.headers)
      .map(text => /^(?:NTLM|Negotiate)\s+(\S+)$/i.exec(text))
      .find(Boolean) ?? []
  if (reply.status !== 401 || !challenge) return reply
  return ask(authenticateMessage(auth, Buffer.from(challenge, 'base64')), request.body)
}
