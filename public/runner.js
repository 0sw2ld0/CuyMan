import { pair, scriptGroups } from './model.js'

export function activeScripts(request, collection) {
  return scriptGroups(request, collection)
    .flatMap(group => group.events.map(event => ({...event, label:group.label})))
    .filter(event => !event.disabled && event.code.trim())
}

export function scriptInput({ r, scopes, scripts, timeout, prepared, result }) {
  const list = headers => headers.map(([key,value]) => ({key,value}))
  const request = {
    id:r.id, name:r.name, method:r.method, url:prepared?.url ?? r.url,
    mode:r.format === 'form-data' ? 'formdata' : 'raw',
    body:prepared?.body ?? (['Texto','JSON'].includes(r.format) ? r.body : ''),
    headers:prepared ? list(prepared.headers) : r.headers.filter(h=>h.enabled)
  }
  const response = result && { status:result.status, reason:result.reason, text:result.text,
    ms:result.ms, size:result.size, headers:list(result.headers) }
  return {scripts, phase:result ? 'test' : 'prerequest', request, response, scopes, timeout}
}

export function assign(rows, key, value) {
  const index = rows.findIndex(h => h.key === key)
  if (value === null) {
    if (index >= 0) rows.splice(index,1)
  } else if (index >= 0) Object.assign(rows[index], pair(key,value))
  else rows.push(pair(key,value))
}

export function applyScript(out, r, scopes, prepared, persistChange) {
  if (out.error) throw new Error(String(out.error))
  if (!prepared) {
    r.headers = out.headers.map(h => pair(String(h.key),String(h.value)))
    if (['Texto','JSON'].includes(r.format)) r.body = String(out.body)
  }
  for (const [scope,key,value] of out.changes) {
    if (!Object.hasOwn(scopes,scope) || typeof key !== 'string' || !(value === null || typeof value === 'string')) continue
    assign(scopes[scope],key,value)
    persistChange?.(scope,key,value)
  }
}
