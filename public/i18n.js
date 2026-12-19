// Idiomas de la interfaz. El texto en español del código es la clave: t('Guardar') devuelve «Save» en inglés
// y el mismo texto en español. Los valores variables van entre llaves: t('{n} pasos', {n: 3}).
// Un texto sin traducción se muestra en español, así que nunca queda una clave vacía en pantalla.
// El servidor importa este mismo módulo para sus mensajes de error y avisos.
import {en as app} from './en-app.js'
import {en as flows} from './en-flows.js'
import {en as tools} from './en-tools.js'
import {en as server} from './en-server.js'

export const LANGUAGES = ['es', 'en']
const dictionaries = {en: {...app, ...flows, ...tools, ...server}}
// Mensajes con partes variables que llegan ya armados, por ejemplo del servidor: se traducen por patrón.
const patterns = {en: compile(dictionaries.en)}

let current = 'es'

export const language = () => current

export function setLanguage(value) {
  current = LANGUAGES.includes(value) ? value : 'es'
  return current
}

// «auto» sigue al idioma del sistema: español si empieza por «es» y, si no, inglés.
export function resolveLanguage(choice, system = []) {
  if (LANGUAGES.includes(choice)) return choice
  const first = [system].flat().find(Boolean) || 'es'
  return String(first).toLowerCase().startsWith('es') ? 'es' : 'en'
}

const fill = (text, vars) =>
  vars ? text.replace(/\{(\w+)\}/g, (match, key) => (key in vars ? String(vars[key]) : match)) : text

export function t(text, vars) {
  const translated = current === 'es' ? text : (dictionaries[current]?.[text] ?? text)
  return fill(translated, vars)
}

// Traduce un mensaje ya armado (con los valores dentro) buscando la plantilla que encaja.
export function translateMessage(message) {
  if (current === 'es' || typeof message !== 'string') return message
  const exact = dictionaries[current]?.[message]
  if (exact !== undefined) return exact
  for (const [regex, keys, target] of patterns[current]) {
    const found = regex.exec(message)
    if (found) return fill(target, Object.fromEntries(keys.map((key, i) => [key, found[i + 1]])))
  }
  return message
}

// Preferencia guardada en el navegador: «auto», «es» o «en». En el navegador el idioma se fija aquí mismo,
// antes de que otros módulos armen textos al importarse. En Node se queda en español hasta setLanguage().
const STORE = 'cuyman.language'
export const languageChoice = () => {
  const saved = globalThis.localStorage?.getItem(STORE)
  return LANGUAGES.includes(saved) ? saved : 'auto'
}
export const saveLanguageChoice = choice =>
  globalThis.localStorage?.setItem(STORE, LANGUAGES.includes(choice) ? choice : 'auto')
if (globalThis.localStorage && globalThis.navigator) {
  setLanguage(resolveLanguage(languageChoice(), globalThis.navigator.languages ?? globalThis.navigator.language))
  if (globalThis.document) globalThis.document.documentElement.lang = current
}

// Traduce el marcado fijo de index.html: textos y atributos que coinciden con una clave. Solo para marcado
// escrito en el propio código; los datos del usuario nunca pasan por aquí.
const ATTRIBUTES = ['title', 'aria-label', 'placeholder', 'alt']
export function translateStatic(root) {
  if (current === 'es') return
  const walker = root.ownerDocument.createTreeWalker(root, 4)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue.trim()
    if (text) node.nodeValue = node.nodeValue.replace(text, t(text))
  }
  for (const element of root.querySelectorAll(ATTRIBUTES.map(a => `[${a}]`).join(','))) {
    for (const name of ATTRIBUTES)
      if (element.hasAttribute(name)) element.setAttribute(name, t(element.getAttribute(name)))
  }
}

function compile(dictionary) {
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return (
    Object.entries(dictionary)
      .filter(([source]) => /\{\w+\}/.test(source))
      .map(([source, target]) => {
        const keys = []
        const body = source
          .split(/(\{\w+\})/)
          .map(part => {
            const key = /^\{(\w+)\}$/.exec(part)
            if (!key) return escape(part)
            keys.push(key[1])
            return '([\\s\\S]*?)'
          })
          .join('')
        return [new RegExp('^' + body + '$'), keys, target, source.replace(/\{\w+\}/g, '').length]
      })
      // Primero las plantillas con más texto fijo: «{n} pasos» no debe atrapar un mensaje más concreto.
      .sort((a, b) => b[3] - a[3])
  )
}
