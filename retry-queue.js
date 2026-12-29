import {createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID} from 'node:crypto'
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {joinResult} from './flow-control.js'
import {defaultLoopLimit, editedInputs, sensitive} from './public/flow-vars.js'
import {t} from './public/i18n.js'

export function redact(value) {
  if (Array.isArray(value)) return value.map(redact)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, sensitive.test(k) ? '***' : redact(v)]))
}

// Las claves enmascaradas nunca viajan al editor. Restaurarlas desde el original.
function restoreSecrets(original, edited) {
  if (!original || typeof original !== 'object') return edited
  for (const [key, value] of Object.entries(original)) {
    const exists = edited && typeof edited === 'object' && Object.hasOwn(edited, key)
    if (sensitive.test(key)) {
      if (!exists || edited[key] !== '***') throw new Error(t('Conserva los campos ocultos con ***.'))
      edited[key] = value
    } else restoreSecrets(value, exists ? edited[key] : undefined)
  }
  return edited
}

function failureInfo(detail) {
  const {status, ms, attempt, started, details} = detail
  const {request, response, error, threshold, stderr, command, cwd} = details
  const reason = [response?.body?.message, response?.body?.error, response?.body?.detail].find(
    v => typeof v === 'string' && v.trim()
  )
  const message =
    error ||
    response?.error ||
    (detail.slow ? t('Se superó el umbral de {ms} ms', {ms: threshold}) : reason || response?.reason) ||
    (stderr ? JSON.stringify(stderr).slice(0, 300) : t('El paso devolvió un error.'))
  const compact = value => {
    if (value === undefined) return
    const text = JSON.stringify(value)
    return text.length > 8192 ? text.slice(0, 8192) + '… ' + t('(vista parcial)') : value
  }
  return {
    status,
    ms,
    attempt,
    started,
    message: String(message).slice(0, 500),
    request: compact(request ?? (command ? {command, cwd} : undefined)),
    response: compact(response ?? (command ? {stderr, stdout: details.stdout} : undefined))
  }
}

function selectRows(original, node, selection) {
  if (selection === undefined) selection = original.rows.map(({position}) => ({position}))
  if (!Array.isArray(selection) || !selection.length) throw new Error(t('Selecciona al menos un elemento.'))
  const chosen = new Map(selection.map(edit => [edit?.position, edit]))
  const rows = [],
    untouched = []
  for (const row of original.rows) {
    if (!chosen.has(row.position)) {
      untouched.push(row)
      continue
    }
    const edit = chosen.get(row.position)
    if (Object.hasOwn(edit, 'item')) {
      if (!Object.hasOwn(row, 'item')) throw new Error(t('Falta el JSON original de este elemento.'))
      try {
        const item = restoreSecrets(row.item, structuredClone(edit.item))
        const vars = editedInputs(node, row.vars, item)
        rows.push({...row, item, vars, incomplete: false})
      } catch (e) {
        throw new Error(t('Elemento {position}', {position: row.position}) + ' · ' + e.message, {cause: e})
      }
    } else {
      if (row.incomplete)
        throw new Error(t('Corrige el JSON del elemento {position} antes de enviarlo.', {position: row.position}))
      rows.push({...row})
    }
  }
  if (rows.length !== selection.length)
    throw new Error(t('La selección contiene posiciones duplicadas o no disponibles.'))
  if (rows.length > (node.forEach.limit ?? defaultLoopLimit))
    throw new Error(t('La selección supera el máximo de elementos del paso.'))
  return {rows, untouched}
}

// No repetir datos de una ejecución antigua contra un destino modificado.
function fingerprint(n) {
  const {id, type, method, url, headers, body, command, cwd, bindings, forEach, request} = n
  return createHash('sha256')
    .update(
      JSON.stringify({
        id,
        type,
        method,
        url,
        headers,
        body,
        command,
        cwd,
        bindings,
        from: forEach?.from,
        path: forEach?.path,
        request
      })
    )
    .digest('hex')
}

function branchFingerprint(flow) {
  const nodes = flow.nodes.map(({x, y, name, concurrency, ...step}) => {
    if (step.type === 'parallel') {
      delete step.retries
      delete step.retryDelayMs
      delete step.retryOverrides
    }
    return step
  })
  return createHash('sha256')
    .update(JSON.stringify({entry: flow.entry, nodes}))
    .digest('hex')
}

export function retryQueue(dir, port, warn) {
  const groups = new Map()
  const file = join(dir, 'retry-' + port + '.key')
  const maxBytes = 24 * 1024 * 1024
  let key
  function localKey() {
    if (!key) {
      mkdirSync(dir, {recursive: true, mode: 0o700})
      if (!existsSync(file)) writeFileSync(file, randomBytes(32), {mode: 0o600, flag: 'wx'})
      key = readFileSync(file)
    }
    return key
  }
  // Los valores resueltos no se incluyen en el historial ni en la API de consulta.
  function seal(text) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', localKey(), iv)
    const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
  }
  function open(encoded) {
    const data = Buffer.from(encoded, 'base64')
    const cipher = createDecipheriv('aes-256-gcm', localKey(), data.subarray(0, 12))
    cipher.setAuthTag(data.subarray(12, 28))
    return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString())
  }
  function add(group, encoded) {
    if (!group.rows.length) return
    let text = JSON.stringify(group)
    // Priorizar los datos de reenvío si las respuestas agotan el espacio.
    if (!encoded && Buffer.byteLength(text) > maxBytes) {
      for (const row of group.rows)
        if (row.failure) {
          delete row.failure.request
          delete row.failure.response
        }
      text = JSON.stringify(group)
      if (Buffer.byteLength(text) > maxBytes) {
        for (const row of group.rows) delete row.failure
        text = JSON.stringify(group)
      }
      warn(t('Se omitieron detalles del fallo para conservar las entradas del lote.'))
    }
    const size = Buffer.byteLength(text)
    if (size > maxBytes) return warn(t('El lote de fallidos supera 24 MiB y no se puede guardar.'))
    if (!group.volatile && !encoded) {
      try {
        encoded = seal(text)
      } catch {
        group.volatile = true
        warn(t('No se pudo guardar el lote de fallidos. Disponible solo en memoria.'))
      }
    }
    groups.set(group.id, {group, encoded, size})
    let bytes = 0,
      count = 0
    for (const [id, item] of [...groups].reverse()) {
      bytes += item.size
      if (++count > 50 || bytes > maxBytes) groups.delete(id)
    }
  }
  // Un único registro cifrado por ejecución. Los bloques comparten las mismas
  // entradas y resultados, sin exponerlos en el estado que consulta el canvas.
  const branches = new Map()
  function keepBranches(group, encoded) {
    const text = JSON.stringify(group),
      size = Buffer.byteLength(text)
    if (size > maxBytes) {
      warn(t('Las entradas del paralelo superan 24 MiB. No se guardó el reintento.'))
      return
    }
    if (!group.volatile && !encoded) {
      try {
        encoded = seal(text)
      } catch {
        group.volatile = true
        warn(t('Las ramas fallidas están disponibles solo en memoria.'))
      }
    }
    branches.set(group.id, {group, encoded, size})
    let bytes = 0,
      count = 0
    for (const [id, item] of [...branches].reverse()) {
      bytes += item.size
      if (++count > 50 || bytes > maxBytes) branches.delete(id)
    }
  }
  function beginBranches(flow, run, request) {
    if (!request && !flow.nodes.some(n => n.type === 'parallel')) return
    const original = request && branches.get(request.group)?.group
    const signature = branchFingerprint(flow)
    const blocks = new Map(structuredClone(original?.blocks))
    const results = new Map(original?.results)
    let retry
    if (request) {
      if (!original || original.flow !== flow.id || !blocks.has(request.node))
        throw Error(t('Estas ramas ya no están pendientes.'))
      if (signature !== original.signature)
        throw Error(t('El flujo cambió. Restaura los pasos y las variables originales antes de reintentar.'))
      const {outcomes, previous} = blocks.get(request.node)
      const keys = request.selection ?? Object.keys(outcomes).filter(key => !outcomes[key].ok)
      if (
        !Array.isArray(keys) ||
        !keys.length ||
        keys.length > Object.keys(outcomes).length ||
        new Set(keys).size !== keys.length ||
        keys.some(key => typeof key !== 'string' || !Object.hasOwn(outcomes, key) || outcomes[key].ok !== false)
      ) {
        throw Error(t('Selecciona solo ramas fallidas de esta ejecución, sin repetirlas.'))
      }
      retry = {node: request.node, keys, previous, run: original.run}
    }
    const byId = new Map(flow.nodes.map(n => [n.id, n]))
    const required = new Set()
    for (const n of flow.nodes) {
      if (n.forEach) required.add(n.forEach.from)
      for (const b of Object.values(n.bindings ?? {})) if (b?.from) required.add(b.from)
    }
    return {
      blocks,
      results,
      retry,
      finish() {
        if (original) branches.delete(original.id)
        // Propagar un resultado interno solo cuando la rama terminó en esa
        // unión y no hubo otro fallo previo. Nunca disparar servicios al hacerlo.
        const seen = new Set()
        function update(id) {
          if (seen.has(id)) return
          seen.add(id)
          const block = blocks.get(id)
          const join = byId.get(byId.get(id).join)
          for (const [key, child] of Object.entries(block.terminals)) {
            if (blocks.has(child)) {
              update(child)
              const state = results.get(byId.get(child).join)
              block.outcomes[key] = {ok: state.status === 200, status: state.status}
            }
          }
          const {ok, body} = joinResult(join, block.outcomes)
          results.set(join.id, {status: ok ? 200 : 500, output: JSON.stringify(body)})
        }
        for (const id of blocks.keys()) update(id)
        if (![...blocks.values()].some(b => Object.values(b.outcomes).some(r => !r.ok))) return
        keepBranches({
          id: randomUUID(),
          flow: flow.id,
          signature,
          run,
          time: Date.now(),
          volatile: flow.nodes.some(n => n.recordBody === false),
          blocks: [...blocks],
          results: [...results].filter(([id]) => required.has(id))
        })
      }
    }
  }
  const without = removed => new Set([removed].flat())
  return {
    beginBranches,
    flows: () => [...branches.values(), ...groups.values()].map(g => g.group.flow),
    branchSummaries: () =>
      [...branches.values()].reverse().flatMap(({group: g}) =>
        g.blocks.flatMap(([node, block]) => {
          const failed = Object.entries(block.outcomes).filter(([, r]) => !r.ok)
          if (!failed.length) return []
          return [
            {
              id: g.id,
              flow: g.flow,
              node,
              run: g.run,
              time: g.time,
              volatile: g.volatile,
              failed: failed.map(([key, r]) => ({key, status: r.status})),
              total: Object.keys(block.outcomes).length
            }
          ]
        })
      ),
    serializeBranches: removed =>
      [...branches.values()]
        .filter(g => !without(removed).has(g.group.flow))
        .map(g => g.encoded)
        .filter(Boolean),
    restore(records, branchRecords) {
      for (const encoded of branchRecords ?? []) {
        try {
          keepBranches(open(encoded), encoded)
        } catch {
          warn(t('No se pudo recuperar un paralelo pendiente. Revisa la clave local de CuyMan.'))
        }
      }
      for (const encoded of records ?? []) {
        try {
          add(open(encoded), encoded)
        } catch {
          warn(t('No se pudo recuperar un lote de fallidos. Revisa la clave local de CuyMan.'))
        }
      }
    },
    serialize: removed =>
      [...groups.values()]
        .filter(g => !without(removed).has(g.group.flow))
        .map(g => g.encoded)
        .filter(Boolean),
    summaries: () =>
      [...groups.values()].reverse().map(({group: g}) => ({
        id: g.id,
        flow: g.flow,
        run: g.run,
        node: g.node,
        name: g.name,
        time: g.time,
        total: g.total,
        count: g.rows.length,
        positions: g.rows.slice(0, 12).map(r => r.position),
        volatile: g.volatile
      })),
    inspect(flowId, groupId, position, positions) {
      const group = groups.get(groupId)?.group
      if (!group || group.flow !== flowId) throw new Error(t('Este lote de fallidos ya no está disponible.'))
      if (positions !== undefined) {
        if (!Array.isArray(positions) || !positions.length) throw new Error(t('Selecciona elementos pendientes.'))
        const selected = new Set(positions)
        const rows = group.rows.filter(r => selected.has(r.position))
        if (rows.length !== positions.length)
          throw new Error(t('La selección contiene posiciones duplicadas o no disponibles.'))
        if (rows.some(r => !Object.hasOwn(r, 'item')))
          throw new Error(t('Este lote anterior no conserva los JSON para editarlos.'))
        return {items: rows.map(r => ({position: r.position, item: redact(r.item)}))}
      }
      if (position === undefined)
        return {
          items: group.rows.map(r => ({
            position: r.position,
            status: r.failure?.status,
            ms: r.failure?.ms,
            incomplete: r.incomplete
          }))
        }
      const row = group.rows.find(r => r.position === position)
      if (!row) throw new Error(t('El elemento ya no está pendiente.'))
      return {position, item: redact(row.item), editable: Object.hasOwn(row, 'item'), failure: row.failure}
    },
    removeFlow(id) {
      for (const [key, {group}] of branches) if (group.flow === id) branches.delete(key)
      for (const [key, {group}] of groups) if (group.flow === id) groups.delete(key)
    },
    begin(flow, run, groupId, selection) {
      const original = groups.get(groupId)?.group
      let replay,
        untouched = []
      if (groupId !== undefined) {
        if (!original || original.flow !== flow.id) throw new Error(t('Este lote de fallidos ya no está disponible.'))
        const node = flow.nodes.find(n => n.id === original.node)
        if (!node?.forEach || fingerprint(node) !== original.signature)
          throw new Error(
            t('El destino o sus variables cambiaron. Restaura la configuración original antes de repetir.')
          )
        const selected = selectRows(original, node, selection)
        replay = {...original, rows: selected.rows}
        untouched = selected.untouched
        if (Buffer.byteLength(JSON.stringify({...original, rows: [...untouched, ...replay.rows]})) > maxBytes) {
          throw new Error(t('Los elementos editados superan el límite de 24 MiB.'))
        }
        groups.delete(groupId)
        if (untouched.length) add({...original, rows: untouched})
      }
      const pending = new Map(),
        recovered = new Set()
      let bytes = 0
      return {
        replay,
        onItem(node, row, previous, total, detail) {
          if (!detail.ok) row.failure = failureInfo(detail)
          if (replay) {
            if (detail.ok) recovered.add(row.position)
            return
          }
          if (detail.ok || !row.vars) return
          if (!pending.has(node.id)) {
            pending.set(node.id, {
              id: randomUUID(),
              flow: flow.id,
              node: node.id,
              name: node.name,
              run,
              time: Date.now(),
              signature: fingerprint(node),
              total,
              volatile: flow.nodes.some(n => n.recordBody === false),
              previous: node.type === 'bash' ? previous : undefined,
              rows: []
            })
          }
          const group = pending.get(node.id)
          bytes += Buffer.byteLength(JSON.stringify({...row, failure: undefined}))
          if (bytes <= maxBytes) group.rows.push(row)
          else {
            group.overflow = true
            warn(t('No se pudo conservar el lote de fallidos completo. Supera 24 MiB.'))
          }
        },
        finish() {
          if (replay) {
            // Un identificador nuevo impide repetir una selección que ya cambió.
            const rows = [...untouched, ...replay.rows.filter(r => !recovered.has(r.position))]
            rows.sort((a, b) => a.position - b.position)
            groups.delete(groupId)
            add({...replay, id: randomUUID(), rows})
          }
          for (const group of pending.values()) {
            if (group.overflow) continue
            group.rows.sort((a, b) => a.position - b.position)
            add(group)
          }
        }
      }
    }
  }
}
