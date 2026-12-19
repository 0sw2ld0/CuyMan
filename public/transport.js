import {t} from './i18n.js'

const MiB = 1024 * 1024

// El prefijo JSON lleva la configuración. Se preservan los bytes multipart del navegador.
export function multipart(parts) {
  const form = new FormData()
  let size = 0
  for (const p of parts) {
    if (p.type === 'text') {
      form.append(p.key, p.value)
      continue
    }
    for (const file of p.files) {
      size += file.size
      if (size > 25 * MiB) throw new Error(t('Los archivos superan 25 MiB en total.'))
      form.append(p.key, p.contentType ? file.slice(0, file.size, p.contentType) : file, file.name)
    }
  }
  return new Response(form)
}

export async function encodeRequest(payload) {
  const {parts, ...config} = payload
  if (!parts) return {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(config)}
  const response = multipart(parts)
  const metadata = new TextEncoder().encode(
    JSON.stringify({
      ...config,
      headers: [...config.headers, ['Content-Type', response.headers.get('content-type')]]
    })
  )
  return {
    headers: {'Content-Type': 'application/octet-stream', 'X-CuyMan-Metadata': String(metadata.length)},
    body: new Blob([metadata, await response.blob()])
  }
}
