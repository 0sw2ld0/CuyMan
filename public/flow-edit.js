import {t} from './i18n.js'

// Agrupar pulsaciones consecutivas del mismo campo. Una operación del canvas ocupa un solo turno.
export function journal(initial, selection) {
  const entries = [{text: JSON.stringify(initial), selection}]
  let index = 0,
    group,
    last = 0
  return {
    get undo() {
      return index > 0
    },
    get redo() {
      return index + 1 < entries.length
    },
    record(flow, selection, key) {
      const text = JSON.stringify(flow)
      if (entries[index].text === text) return
      const now = Date.now()
      if (!key || key !== group || now - last > 900 || !index) index++
      entries.length = index
      entries.push({text, selection})
      let size = 0
      for (let i = index; i >= 0; i--) {
        size += entries[i].text.length
        if (i < index && (size > 8 * 1024 * 1024 || index - i >= 60)) {
          entries.splice(0, i + 1)
          index -= i + 1
          break
        }
      }
      last = now
      group = key
    },
    separate() {
      group = null
    },
    move(step) {
      const entry = entries[index + step]
      if (!entry) return
      index += step
      group = null
      return {flow: JSON.parse(entry.text), selection: entry.selection}
    }
  }
}

export function draftStore(prefix, notify) {
  const key = 'cuyman.drafts.' + prefix + '.v1.'
  let warned = false
  function warn() {
    if (!warned) notify(t('No se pudo guardar el borrador local. Revisa el espacio disponible.'))
    warned = true
  }
  return {
    put(id, data) {
      try {
        localStorage.setItem(key + id, JSON.stringify({...data, at: Date.now()}))
        warned = false
        return true
      } catch {
        warn()
        return false
      }
    },
    remove(id) {
      try {
        localStorage.removeItem(key + id)
      } catch {
        warn()
      }
    },
    list() {
      const data = []
      try {
        for (const k of Object.keys(localStorage))
          if (k.startsWith(key)) {
            try {
              data.push(JSON.parse(localStorage.getItem(k)))
            } catch {
              warn()
            }
          }
      } catch {
        warn()
      }
      return data.sort((a, b) => b.at - a.at)
    }
  }
}
