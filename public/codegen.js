// Código equivalente a una solicitud ya preparada: cURL, JavaScript, Python y Java.
import {appendQuery, authName, tokenPlace} from './auth.js'
import {curl} from './model.js'
import {t} from './i18n.js'

// Los literales de JSON valen también como cadenas en los tres lenguajes.
const quote = value => JSON.stringify(value)
const indent = (text, spaces) => text.replaceAll('\n', '\n' + ' '.repeat(spaces))
const formType = 'application/x-www-form-urlencoded'

// JavaScript cambiaría algunos números, como 1.0 o los enteros enormes, y la clave __proto__.
function lossless(text) {
  if (text.includes('__proto__')) return false
  const numbers = text.replace(/"(?:\\.|[^"\\])*"/g, '""').match(/-?\d[\d.eE+-]*/g) ?? []
  return numbers.every(n => String(Number(n)) === n)
}

// Autorizaciones que ningún lenguaje de la lista calcula por su cuenta.
const unsigned = ['oauth1', 'hawk', 'edgegrid']
const missing = ({type}) => t('Falta la autorización {name}: CuyMan la calcula al enviar.', {name: authName(type)})

// Lo que comparten los tres lenguajes. `token` es la credencial que CuyMan calcula al enviar.
function read(input) {
  if (input.vault) throw Error(t('Las credenciales del Llavero no se exportan a código.'))
  const {method, url, headers, body, parts, file, auth = {}, redirects, timeout} = input
  const out = {method, url, headers: [...headers], parts, file, redirects, timeout, notes: []}
  const token = tokenPlace(auth)
  if (token) {
    if (token.place === 'query') {
      out.url = appendQuery(url.split('#')[0], token.key, '')
      out.tokenInUrl = true
    } else out.tokenHeader = token.prefix ? token.prefix + ' ' : ''
    out.notes.push(t('Define la variable de entorno TOKEN: CuyMan calcula ese token al enviar.'))
  }
  if (auth.type === 'digest') out.digest = [auth.user, auth.secret]
  if (auth.type === 'awsv4') out.notes.push(t('Falta la firma AWS Signature v4: CuyMan la calcula al enviar.'))
  if ([...unsigned, 'ntlm'].includes(auth.type)) out.notes.push(missing(auth))
  if (!body) return out
  const type = headers.find(([k]) => k.toLowerCase() === 'content-type')?.[1] ?? ''
  if (/json/i.test(type)) {
    try {
      const value = JSON.parse(body)
      if (value !== null && typeof value === 'object') {
        out.exact = lossless(body)
        out.json = out.exact && !body.includes('\n') ? JSON.stringify(value, null, 2) : body.trim()
      }
    } catch {}
  }
  if (type.toLowerCase() === formType) out.form = [...new URLSearchParams(body)]
  out.body = body
  return out
}
// La biblioteca pone sola esta cabecera cuando el valor es el habitual.
const without = (headers, value) =>
  headers.filter(([k, v]) => k.toLowerCase() !== 'content-type' || v.toLowerCase() !== value)
const repeated = rows => new Set(rows.map(([k]) => k.toLowerCase())).size < rows.length
const typeOf = (part, file) => part.contentType || file.type || 'application/octet-stream'
const comments = (notes, mark) => notes.map(note => mark + ' ' + note + '\n').join('')

function javascript(input) {
  const {method, url, headers, json, exact, form, body, parts, file, redirects, notes, ...r} = read(input)
  if (r.digest) notes.push(t('Falta la autorización Digest: fetch no la calcula.'))
  const token = 'process.env.TOKEN'
  const rows = headers.map(([k, v]) => [quote(k), quote(v)])
  if (r.tokenHeader !== undefined)
    rows.push(['"Authorization"', r.tokenHeader ? quote(r.tokenHeader) + ' + ' + token : token])
  const options = []
  if (method !== 'GET') options.push('method: ' + quote(method))
  if (rows.length)
    options.push(
      repeated(headers)
        ? 'headers: [\n    ' + rows.map(row => '[' + row.join(', ') + ']').join(',\n    ') + '\n  ]'
        : 'headers: {\n    ' + rows.map(row => row.join(': ')).join(',\n    ') + '\n  }'
    )
  let before = ''
  if (parts) {
    before = 'const form = new FormData();\n'
    for (const part of parts)
      if (part.type === 'text') before += `form.append(${quote(part.key)}, ${quote(part.value)});\n`
      else
        for (const f of part.files)
          before += `form.append(${quote(part.key)}, await openAsBlob(${quote(f.name)}, {type: ${quote(typeOf(part, f))}}), ${quote(f.name)});\n`
    before += '\n'
    options.push('body: form')
  } else if (file) options.push(`body: await openAsBlob(${quote(file.name)})`)
  else if (json && exact) options.push('body: JSON.stringify(' + indent(json, 2) + ')')
  else if (form)
    options.push(
      repeated(form)
        ? 'body: new URLSearchParams([\n    ' +
            form.map(([k, v]) => `[${quote(k)}, ${quote(v)}]`).join(',\n    ') +
            '\n  ])'
        : 'body: new URLSearchParams({\n    ' +
            form.map(([k, v]) => quote(k) + ': ' + quote(v)).join(',\n    ') +
            '\n  })'
    )
  else if (body) options.push('body: ' + quote(body))
  if (!redirects) options.push('redirect: "manual"')
  const files = file || parts?.some(p => p.type === 'file')
  return (
    comments(notes, '//') +
    (files ? 'import { openAsBlob } from "node:fs";\n\n' : '') +
    before +
    `const response = await fetch(${quote(url)}${r.tokenInUrl ? ` + encodeURIComponent(${token})` : ''}` +
    (options.length ? ', {\n  ' + options.join(',\n  ') + '\n}' : '') +
    ');\n\nconsole.log(response.status, await response.text());\n'
  )
}

// Conserva los números tal como están escritos y normaliza las cadenas.
const pythonLiteral = json =>
  json.replace(
    /"(?:\\.|[^"\\])*"|\btrue\b|\bfalse\b|\bnull\b/g,
    word => ({true: 'True', false: 'False', null: 'None'})[word] ?? quote(JSON.parse(word))
  )
function python(input) {
  const {method, url, json, form, body, parts, file, redirects, notes, ...r} = read(input)
  let {headers} = r
  const imports = ['import requests']
  const token = 'os.environ["TOKEN"]'
  if (r.tokenInUrl || r.tokenHeader !== undefined) imports.unshift('import os')
  if (r.tokenInUrl) imports.splice(1, 0, 'from urllib.parse import quote')
  if (r.digest) imports.push('from requests.auth import HTTPDigestAuth')
  const pairs = (rows, open, close) =>
    open + '\n' + rows.map(row => ' '.repeat(8) + row + ',\n').join('') + ' '.repeat(4) + close
  let content
  if (parts)
    content =
      'files=' +
      pairs(
        parts.flatMap(part =>
          part.type === 'text'
            ? [`(${quote(part.key)}, (None, ${quote(part.value)}))`]
            : part.files.map(
                f => `(${quote(part.key)}, (${quote(f.name)}, open(${quote(f.name)}, "rb"), ${quote(typeOf(part, f))}))`
              )
        ),
        '[',
        ']'
      )
  else if (file) content = `data=open(${quote(file.name)}, "rb")`
  else if (json) {
    headers = without(headers, 'application/json')
    content = 'json=' + indent(pythonLiteral(json), 4)
  } else if (form) {
    headers = without(headers, formType)
    content =
      'data=' +
      (repeated(form)
        ? pairs(
            form.map(([k, v]) => `(${quote(k)}, ${quote(v)})`),
            '[',
            ']'
          )
        : pairs(
            form.map(([k, v]) => quote(k) + ': ' + quote(v)),
            '{',
            '}'
          ))
  } else if (body) content = 'data=' + quote(body) + (/^[\x00-\x7f]*$/.test(body) ? '' : '.encode()') // eslint-disable-line no-control-regex -- Solo ASCII.
  // Un diccionario no admite cabeceras repetidas: HTTP permite unirlas con comas.
  const merged = new Map()
  for (const [k, v] of headers) {
    const name = [...merged.keys()].find(key => key.toLowerCase() === k.toLowerCase())
    merged.set(name ?? k, name ? merged.get(name) + ', ' + v : v)
  }
  const rows = [...merged].map(([k, v]) => quote(k) + ': ' + quote(v))
  if (r.tokenHeader !== undefined)
    rows.push('"Authorization": ' + (r.tokenHeader ? quote(r.tokenHeader) + ' + ' + token : token))
  const args = [quote(url) + (r.tokenInUrl ? ` + quote(${token}, safe="")` : '')]
  if (rows.length) args.push('headers=' + pairs(rows, '{', '}'))
  if (content) args.push(content)
  if (r.digest) args.push(`auth=HTTPDigestAuth(${r.digest.map(quote).join(', ')})`)
  if (redirects === (method === 'HEAD')) args.push('allow_redirects=' + (redirects ? 'True' : 'False'))
  args.push('timeout=' + (r.timeout ?? 30))
  return (
    comments(notes, '#') +
    imports.join('\n') +
    `\n\nresponse = requests.${method.toLowerCase()}(\n` +
    args.map(arg => '    ' + arg + ',\n').join('') +
    ')\nprint(response.status_code, response.text)\n'
  )
}

// java.net.URI rechaza caracteres que los navegadores aceptan.
function javaUrl(address) {
  const escape = text =>
    text.replace(/[|^\\`{}"<>]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'))
  const {origin, pathname, search} = new URL(address)
  return origin + escape(pathname).replaceAll('[', '%5B').replaceAll(']', '%5D') + escape(search)
}
// Un bloque de texto quita la sangría común y los espacios finales: solo se usa si no los hay.
function javaText(text) {
  const lines = text.split('\n')
  const plain =
    lines.length > 1 && lines.some(line => /^\S/.test(line)) && !/[ \t]\n|[ \t]$|[\x00-\x08\x0b-\x1f]/.test(text) // eslint-disable-line no-control-regex -- Busca caracteres de control.
  if (!plain) return quote(text)
  const escaped = text.replaceAll('\\', '\\\\').replaceAll('"""', '\\"\\"\\"').replace(/"$/, '\\"')
  return '"""\n' + ' '.repeat(12) + indent(escaped, 12).replace(/\n +(?=\n|$)/g, '\n') + '"""'
}
function java(input) {
  const {method, url, headers, json, body, parts, file, redirects, notes, ...r} = read(input)
  if (r.digest) notes.push(t('Falta la autorización Digest: HttpClient no la calcula.'))
  const imports = new Set(['java.net.URI', 'java.net.http.HttpClient', 'java.net.http.HttpRequest'])
  imports.add('java.net.http.HttpResponse')
  const token = 'System.getenv("TOKEN")'
  let address = quote(javaUrl(url))
  if (r.tokenInUrl) {
    imports.add('java.net.URLEncoder').add('java.nio.charset.StandardCharsets')
    address += ` + URLEncoder.encode(${token}, StandardCharsets.UTF_8)`
  }
  const setup = []
  const publishers = 'HttpRequest.BodyPublishers.'
  let publisher = publishers + 'noBody()'
  const calls = headers.map(([k, v]) => `.header(${quote(k)}, ${quote(v)})`)
  if (r.tokenHeader !== undefined)
    calls.push(`.header("Authorization", ${r.tokenHeader ? quote(r.tokenHeader) + ' + ' : ''}${token})`)
  if (parts) {
    for (const name of ['java.nio.charset.StandardCharsets', 'java.util.ArrayList']) imports.add(name)
    const safe = text => text.replaceAll('"', '%22').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
    const add = text => setup.push(`form.add(("--" + boundary + ${quote(text)}).getBytes(StandardCharsets.UTF_8));`)
    setup.push('String boundary = "----CuyMan" + System.nanoTime();', 'var form = new ArrayList<byte[]>();')
    for (const part of parts) {
      const start = `\r\nContent-Disposition: form-data; name="${safe(part.key)}"`
      if (part.type === 'text') add(start + '\r\n\r\n' + part.value + '\r\n')
      else
        for (const f of part.files) {
          imports.add('java.nio.file.Files').add('java.nio.file.Path')
          add(`${start}; filename="${safe(f.name)}"\r\nContent-Type: ${typeOf(part, f)}\r\n\r\n`)
          setup.push(`form.add(Files.readAllBytes(Path.of(${quote(f.name)})));`, 'form.add("\\r\\n".getBytes());')
        }
    }
    add('--\r\n')
    calls.push('.header("Content-Type", "multipart/form-data; boundary=" + boundary)')
    publisher = publishers + 'ofByteArrays(form)'
  } else if (file) {
    imports.add('java.nio.file.Path')
    publisher = publishers + `ofFile(Path.of(${quote(file.name)}))`
  } else if (body) {
    setup.push(`String body = ${javaText(json ?? body)};`)
    publisher = publishers + 'ofString(body)'
  }
  const sends = parts || file || body
  if (method !== 'GET')
    calls.push(
      ['POST', 'PUT'].includes(method) ? `.${method}(${publisher})` : `.method(${quote(method)}, ${publisher})`
    )
  else if (sends) calls.push(`.method("GET", ${publisher})`)
  const client = redirects
    ? 'HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NORMAL).build()'
    : 'HttpClient.newHttpClient()'
  const gap = '\n' + ' '.repeat(8)
  return (
    comments(notes, '//') +
    [...imports]
      .sort()
      .map(name => `import ${name};\n`)
      .join('') +
    '\npublic class Main {\n    public static void main(String[] args) throws Exception {' +
    gap +
    [
      ...setup,
      ...(setup.length ? [''] : []),
      `HttpClient client = ${client};`,
      `HttpRequest request = HttpRequest.newBuilder(URI.create(${address}))` +
        [...calls, '.build();'].map(call => gap + '    ' + call).join(''),
      // eslint-disable-next-line cuyman/html-template -- Es código Java, no HTML.
      'HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());',
      'System.out.println(response.statusCode() + " " + response.body());'
    ].join(gap) +
    '\n    }\n}\n'
  ).replace(/ +\n/g, '\n')
}

const shell = input => (unsigned.includes(input.auth?.type) ? comments([missing(input.auth)], '#') : '') + curl(input)

export const codeLanguages = [
  {id: 'curl', name: 'cURL', write: shell},
  {id: 'js', name: 'JavaScript · fetch', write: javascript},
  {id: 'python', name: 'Python · requests', write: python},
  {id: 'java', name: 'Java · HttpClient', write: java}
]
export const generateCode = (id, input) => codeLanguages.find(language => language.id === id).write(input)
