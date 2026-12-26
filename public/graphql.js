// Esquema de GraphQL: consulta de introspección, lectura de tipos y creación de operaciones.
import {t} from './i18n.js'

const nested = depth => 'kind name' + (depth ? ` ofType { ${nested(depth - 1)} }` : '')
export const introspectionQuery = `query IntrospectionQuery {
  __schema {
    queryType { name }
    mutationType { name }
    subscriptionType { name }
    types {
      kind
      name
      description
      fields(includeDeprecated: true) {
        name
        description
        isDeprecated
        args { ...Input }
        type { ...Reference }
      }
      inputFields { ...Input }
      enumValues { name }
      possibleTypes { name }
    }
  }
}
fragment Input on __InputValue { name description defaultValue type { ...Reference } }
fragment Reference on __Type { ${nested(7)} }`

const list = value => (Array.isArray(value) ? value : [])
export function readSchema(doc) {
  const source = doc?.data?.__schema ?? doc?.__schema
  if (!Array.isArray(source?.types)) {
    const detail = list(doc?.errors)
      .map(e => e?.message)
      .find(v => typeof v === 'string')
    throw Error(
      t('El servidor no devolvió su esquema. Puede tener la introspección desactivada. {detail}', {
        detail: detail?.slice(0, 300) ?? ''
      }).trim()
    )
  }
  const types = new Map(source.types.map(type => [type.name, type]))
  const roots = ['query', 'mutation', 'subscription']
    .map(kind => ({kind, fields: list(types.get(source[kind + 'Type']?.name)?.fields)}))
    .filter(root => root.fields.length)
  return {types, roots}
}

export const typeText = ref =>
  ref.kind === 'NON_NULL' ? typeText(ref.ofType) + '!' : ref.kind === 'LIST' ? `[${typeText(ref.ofType)}]` : ref.name
const namedType = ref => (ref.ofType ? namedType(ref.ofType) : ref.name)
export const isRequired = arg => arg.type.kind === 'NON_NULL' && arg.defaultValue == null
const isLeaf = type => !type || ['SCALAR', 'ENUM'].includes(type.kind)

// Qué se puede pedir dentro de un campo: sus campos y, en interfaces y uniones, cada tipo posible.
export function childrenOf(schema, typeName) {
  const type = schema.types.get(typeName)
  if (isLeaf(type)) return []
  const fields = list(type.fields).map(field => {
    const target = namedType(field.type)
    return {key: field.name, field, type: target, leaf: isLeaf(schema.types.get(target))}
  })
  const variants = ['INTERFACE', 'UNION'].includes(type.kind) ? list(type.possibleTypes) : []
  return [...fields, ...variants.map(({name}) => ({key: '...' + name, type: name, leaf: false}))]
}
export const resultType = field => namedType(field.type)

const simple = child => !child.field?.isDeprecated && !child.field?.args.some(isRequired)
// Campos marcados al elegir una operación: los simples del resultado o, si no tiene, los del primer nivel
// que los tenga, como edges → node en las listas paginadas.
export function defaultPaths(schema, typeName, prefix = '', seen = []) {
  if (seen.includes(typeName) || seen.length > 3) return []
  const children = childrenOf(schema, typeName).filter(simple)
  const leaves = children.filter(child => child.leaf)
  if (leaves.length) return leaves.slice(0, 12).map(child => prefix + child.key)
  const order = child => ['nodes', 'edges', 'node', 'items', 'data'].indexOf(child.key) >>> 0
  for (const child of children.toSorted((a, b) => order(a) - order(b))) {
    const paths = defaultPaths(schema, child.type, prefix + child.key + '/', [...seen, typeName])
    if (paths.length) return paths
  }
  return []
}

// Valor de ejemplo de una variable. En los objetos solo incluye lo obligatorio.
function sample(schema, ref, depth = 0) {
  if (ref.kind === 'NON_NULL') return sample(schema, ref.ofType, depth)
  if (ref.kind === 'LIST') return []
  const type = schema.types.get(ref.name)
  if (type?.kind === 'ENUM') return type.enumValues?.[0]?.name ?? ''
  if (type?.kind === 'INPUT_OBJECT')
    return depth > 4
      ? {}
      : Object.fromEntries(
          list(type.inputFields)
            .filter(isRequired)
            .map(field => [field.name, sample(schema, field.type, depth + 1)])
        )
  return {Int: 0, Float: 0, Boolean: false}[ref.name] ?? ''
}

// `args` son los argumentos opcionales elegidos y `paths` los campos marcados, como «autor/nombre».
export function buildOperation(schema, kind, field, {args = new Set(), paths = new Set()} = {}) {
  const variables = {}
  const declared = []
  function call(target, optional) {
    const used = target.args.filter(arg => isRequired(arg) || optional?.has(arg.name))
    if (!used.length) return target.name
    const rows = used.map(arg => {
      let name = arg.name
      for (let n = 2; name in variables; n++) name = arg.name + n
      variables[name] = sample(schema, arg.type)
      declared.push(`$${name}: ${typeText(arg.type)}`)
      return `${arg.name}: $${name}`
    })
    return `${target.name}(${rows.join(', ')})`
  }
  const wanted = [...paths]
  function body(typeName, prefix, pad) {
    const rows = []
    for (const child of childrenOf(schema, typeName)) {
      const path = prefix + child.key
      if (!paths.has(path) && !wanted.some(other => other.startsWith(path + '/'))) continue
      const name = child.field ? call(child.field) : `... on ${child.type}`
      rows.push(pad + name + (child.leaf ? '' : block(child.type, path + '/', pad)))
    }
    return rows.length ? rows : [pad + '__typename']
  }
  const block = (typeName, prefix, pad) => ` {\n${body(typeName, prefix, pad + '  ').join('\n')}\n${pad}}`
  const head = call(field, args)
  const target = resultType(field)
  const selection = isLeaf(schema.types.get(target)) ? '' : block(target, '', '  ')
  const operationName = field.name[0].toUpperCase() + field.name.slice(1)
  return {
    operationName,
    query: `${kind} ${operationName}${declared.length ? `(${declared.join(', ')})` : ''} {\n  ${head}${selection}\n}`,
    variables: declared.length ? JSON.stringify(variables, null, 2) : ''
  }
}
