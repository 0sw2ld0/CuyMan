import {setTimeout as wait} from 'node:timers/promises'
import {send} from './http.js'
import {t} from './public/i18n.js'

// El proceso de macOS entrega los valores solo por el canal privado de entrada.
// Cada identificador se consume una vez y se valida contra el destino final.
export function vaultChannel() {
  const pending = new Map()
  function receive(line) {
    const item = JSON.parse(line)
    pending.set(item.ticket, item)
    setTimeout(() => pending.delete(item.ticket), 15000).unref()
  }
  async function authorizedSend(payload, signal, options) {
    const {vault, ...input} = payload
    if (typeof vault.ticket !== 'string' || !(vault.auth || ['basic', 'bearer'].includes(vault.type)))
      throw Error(t('Referencia del Llavero no válida.'))
    for (let i = 0; i < 30 && !pending.has(vault.ticket); i++) await wait(10, undefined, {signal})
    const item = pending.get(vault.ticket)
    pending.delete(vault.ticket)
    if (!item || item.name !== vault.name || new URL(input.url).origin !== item.origin)
      throw Error(t('El permiso del Llavero no corresponde al destino o ha caducado.'))
    const encoded =
      vault.type === 'basic' ? Buffer.from(vault.user + ':' + item.secret).toString('base64') : item.secret
    if (vault.auth) input.auth = {...vault.auth, secret: item.secret}
    else {
      if (input.headers.some(([k]) => k.toLowerCase() === 'authorization')) throw Error(t('Authorization ya existe.'))
      input.headers = [...input.headers, ['Authorization', (vault.type === 'basic' ? 'Basic ' : 'Bearer ') + encoded]]
    }
    const response = await send(input, signal, undefined, options).catch(error => {
      // El error de certificado no contiene la credencial y permite ofrecer una solución.
      throw error.certificate ? error : Error(t('Falló la solicitud con Llavero. Revisa el destino y la credencial.'))
    })
    // Ocultar valores literales que un servicio de eco pudiera devolver.
    const mask = s => s.replaceAll(encoded, '***').replaceAll(item.secret, '***')
    response.headers = response.headers.map(([k, v]) => [k, mask(v)])
    response.reason = mask(response.reason)
    const bytes = Buffer.from(response.data, 'base64')
    if (bytes.includes(encoded) || bytes.includes(item.secret)) {
      response.data = Buffer.from(mask(bytes.toString('utf8'))).toString('base64')
    }
    return response
  }
  return {receive, authorizedSend}
}
