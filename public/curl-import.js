import {newAuth} from './auth.js'
import {binaryFile, request, methods, pair, part} from './model.js'
import {html} from './html.js'
import {t} from './i18n.js'

// Analiza palabras y comillas de cURL sin invocar un intérprete.
function words(input) {
  const args = []
  let quote = '',
    word = '',
    active = false
  const push = () => {
    if (active) args.push(word)
    active = false
    word = ''
  }
  const source = input.trim().replace(/\r\n/g, '\n')
  for (let i = 0; i < source.length; i++) {
    const c = source[i],
      next = source[i + 1]
    if (quote !== "'" && c === '\\') {
      if (next === undefined) throw new Error(t('Falta completar el comando.'))
      if (next === '\n') {
        i++
        continue
      }
      if (quote && !'"\\$`'.includes(next)) word += '\\'
      word += next
      i++
      active = true
      continue
    }
    if (quote !== "'" && (c === '`' || (c === '$' && next === '(')))
      throw new Error(t('No se admiten sustituciones de comandos.'))
    if (quote) {
      if (c === quote) quote = ''
      else word += c
    } else if (c === '"' || c === "'") {
      quote = c
      active = true
    } else if (/[\n;|<>]/.test(c) || (c === '&' && next === '&')) throw new Error(t('Pega solo un comando cURL.'))
    else if (/\s/.test(c)) push()
    else {
      word += c
      active = true
    }
  }
  if (quote) throw new Error(t('Revisa las comillas del comando.'))
  push()
  return args
}

export function importCurl(text) {
  const args = words(text.replace(/^(?:\s*#.*\n)+/, '')) // El código de CuyMan puede empezar con un aviso.
  if (!/^(?:\/usr\/bin\/)?curl(?:\.exe)?$/i.test(args.shift())) throw new Error(t('El comando debe comenzar con curl.'))
  const r = request(t('Solicitud cURL'))
  const data = [],
    notes = new Set()
  let method,
    scheme,
    get = false
  const url = v => {
    if (r.url) throw new Error(t('Importa una sola URL por solicitud.'))
    if (!/^(https?:\/\/|{{[^}]+}})/i.test(v)) throw new Error(t('Usa una URL HTTP o HTTPS.'))
    r.url = v
  }
  while (args.length) {
    const arg = args.shift()
    if (!arg.startsWith('-')) {
      url(arg)
      continue
    }
    const match = arg.match(/^(--[\w-]+)=(.*)$/s) || arg.match(/^(-[XHduFbA])(.+)$/s)
    const flag = match?.[1] ?? arg
    if (
      ['--compressed', '-s', '-S', '-sS', '--silent', '--show-error', '-v', '--verbose', '--globoff', '-g'].includes(
        flag
      )
    )
      continue
    if (flag === '-I' || flag === '--head') {
      method = 'HEAD'
      continue
    }
    if (flag === '-G' || flag === '--get') {
      get = true
      continue
    }
    if (flag === '-L' || flag === '--location') {
      r.settings = {redirects: true}
      continue
    }
    if (flag === '-k' || flag === '--insecure') {
      notes.add(t('Se omite {flag}. Si el certificado falla, podrás permitir ese servidor.', {flag}))
      continue
    }
    if (['--digest', '--basic', '--ntlm'].includes(flag)) {
      scheme = {type: flag.slice(2)}
      continue
    }
    const v = match?.[2] ?? args.shift()
    if (v === undefined) throw new Error(t('Falta el valor de {flag}.', {flag}))
    if (flag === '--url') url(v)
    else if (['-X', '--request'].includes(flag)) method = v.toUpperCase()
    else if (['-H', '--header'].includes(flag)) {
      const i = v.indexOf(':'),
        key = v.slice(0, i).trim(),
        value = v.slice(i + 1).trim()
      if (i <= 0 || !/^[\w!#$%&'*+.^`|~-]+$/.test(key) || /[\r\n]/.test(value))
        throw new Error(t('Cabecera no válida.'))
      if (/^(host|connection|transfer-encoding|content-length|accept-encoding)$/i.test(key)) continue
      if (/^authorization$/i.test(key) && /^Bearer\s+/i.test(value))
        r.auth = {type: 'bearer', user: '', secret: value.replace(/^Bearer\s+/i, '')}
      else r.headers.push(pair(key, value))
    } else if (['-u', '--user'].includes(flag)) {
      const [user, ...pass] = v.split(':')
      r.auth = {type: 'basic', user, secret: pass.join(':')}
    } else if (flag === '--oauth2-bearer') r.auth = {type: 'bearer', user: '', secret: v}
    else if (flag === '--aws-sigv4') {
      const [, , region, service] = v.split(':')
      scheme = {type: 'awsv4', ...(region ? {region} : {}), ...(service ? {service} : {})}
    } else if (['-b', '--cookie', '-A', '--user-agent', '-e', '--referer'].includes(flag)) {
      const key = ['-b', '--cookie'].includes(flag)
        ? 'Cookie'
        : ['-e', '--referer'].includes(flag)
          ? 'Referer'
          : 'User-Agent'
      if (key === 'Cookie' && !v.includes('=')) throw new Error(t('No se leen archivos de cookies.'))
      r.headers.push(pair(key, v))
    } else if (
      ['-d', '--data', '--data-raw', '--data-ascii', '--data-binary', '--data-urlencode', '--json'].includes(flag)
    ) {
      if (flag === '--data-binary' && v.startsWith('@') && v.length > 1 && v !== '@-') {
        if (data.length || r.file) throw new Error(t('Elige un archivo o un cuerpo de datos.'))
        r.file = binaryFile(v.slice(1).split(/[\\/]/).pop())
        notes.add(t('Vuelve a seleccionar los archivos antes de enviar.'))
        continue
      }
      if (flag !== '--data-raw' && v.startsWith('@'))
        throw new Error(t('No se leen archivos locales. Pega el contenido o usa un formulario.'))
      if (flag === '--data-urlencode') {
        const i = v.indexOf('=')
        if (i < 0 && v.includes('@')) throw new Error(t('No se leen archivos locales.'))
        data.push(v.slice(0, i + 1) + encodeURIComponent(v.slice(i + 1)))
      } else data.push(v)
      if (flag === '--json') r.format = 'JSON'
    } else if (['-F', '--form', '--form-string'].includes(flag)) {
      const i = v.indexOf('=')
      if (i < 1) throw new Error(t('Usa campo=valor en el formulario.'))
      const key = v.slice(0, i),
        value = v.slice(i + 1)
      if (flag !== '--form-string' && /^[@<]/.test(value)) {
        r.parts.push(part(key, 'file'))
        notes.add(t('Vuelve a seleccionar los archivos antes de enviar.'))
      } else r.parts.push(part(key, 'text', value))
    } else throw new Error(t('Opción de cURL no admitida · {flag}', {flag}))
  }
  if (!r.url) throw new Error(t('Falta la URL.'))
  // El orden de -u y del esquema no importa en cURL.
  if (scheme && r.auth.type === 'basic') {
    r.auth = {...newAuth(scheme.type), ...scheme, user: r.auth.user, secret: r.auth.secret}
    const [, domain, user] = (scheme.type === 'ntlm' && /^([^\\]+)\\(.+)$/s.exec(r.auth.user)) || []
    if (domain) Object.assign(r.auth, {domain, user})
    if (scheme.type === 'awsv4')
      r.headers = r.headers.filter(({key, value}) => {
        if (key.toLowerCase() !== 'x-amz-security-token') return true
        r.auth.sessionToken = value
      })
  }
  if (r.file && (r.parts.length || data.length || get)) throw new Error(t('Elige un archivo o un cuerpo de datos.'))
  if (r.parts.length && (data.length || get)) throw new Error(t('Elige un formulario o un cuerpo de datos.'))
  r.method = method || (get ? 'GET' : r.parts.length || data.length || r.file ? 'POST' : 'GET')
  if (!methods.includes(r.method)) throw new Error(t('Método HTTP no admitido.'))
  if (get && data.length) r.url += (r.url.includes('?') ? '&' : '?') + data.join('&')
  if (r.parts.length) {
    r.format = 'form-data'
    r.headers = r.headers.filter(h => h.key.toLowerCase() !== 'content-type')
  } else if (r.file) {
    r.format = 'binary'
    // Es la cabecera que añade cURL si no se indica otra.
    if (!r.headers.some(h => h.key.toLowerCase() === 'content-type'))
      r.headers.push(pair('Content-Type', 'application/x-www-form-urlencoded'))
  } else if (!get && data.length) {
    const type = r.headers.find(h => h.key.toLowerCase() === 'content-type')?.value
    r.body = data.join('&')
    if (r.format === 'JSON' || /json/i.test(type ?? '')) {
      if (r.format === 'JSON' && !r.headers.some(h => h.key.toLowerCase() === 'accept'))
        r.headers.push(pair('Accept', 'application/json'))
      r.format = 'JSON'
    } else {
      r.format = 'Texto'
      if (!type) r.headers.push(pair('Content-Type', 'application/x-www-form-urlencoded'))
    }
  }
  if (['GET', 'HEAD'].includes(r.method) && r.format !== 'Ninguno')
    throw new Error(t('CuyMan no admite cuerpo en GET ni HEAD.'))
  return {r, notes: [...notes]}
}

export function curlDialog({dialog, accept, initial = '', flow = false}) {
  dialog(
    t('Importar cURL'),
    html`<label>${t('Comando cURL')}<textarea id="curlText" rows="7" spellcheck="false" placeholder="${t('curl https://api.ejemplo.com/usuarios')}"></textarea></label>
    <p id="curlResult" role="status"></p><p>${t('Revisa los datos sensibles. El comando se interpreta localmente.')} ${flow ? t('Se reemplazará la configuración HTTP del paso.') : t('Se abrirá una pestaña sin enviar la solicitud.')}</p>`,
    flow ? t('Aplicar al paso') : t('Abrir solicitud'),
    () => {
      const {r} = importCurl(input.value)
      accept(r)
    }
  )
  const input = document.querySelector('#curlText'),
    result = document.querySelector('#curlResult')
  input.oninput = () => {
    try {
      const {r, notes} = importCurl(input.value)
      if (flow && r.settings?.redirects) notes.push(t('Los flujos no siguen redirecciones.'))
      const headers = t(r.headers.length === 1 ? '{n} cabecera' : '{n} cabeceras', {n: r.headers.length})
      result.textContent = [r.method, t(r.format), headers, ...notes].join(' · ')
    } catch (e) {
      result.textContent = input.value ? e.message : ''
    }
  }
  input.value = initial
  input.oninput()
  input.focus()
}
