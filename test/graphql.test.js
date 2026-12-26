import {test} from 'node:test'
import assert from 'node:assert/strict'
import {buildOperation, defaultPaths, introspectionQuery, readSchema, typeText} from '../public/graphql.js'

const named = (name, kind = 'SCALAR') => ({kind, name, ofType: null})
const object = name => named(name, 'OBJECT')
const required = ofType => ({kind: 'NON_NULL', name: null, ofType})
const list = ofType => ({kind: 'LIST', name: null, ofType})
const field = (name, type, args = [], isDeprecated = false) => ({name, type, args, isDeprecated})
const arg = (name, type, defaultValue = null) => ({name, type, defaultValue})
const scalars = ['ID', 'String', 'Int', 'Boolean', 'Fecha'].map(name => ({kind: 'SCALAR', name}))
const doc = {
  data: {
    __schema: {
      queryType: {name: 'Raiz'},
      mutationType: {name: 'Cambios'},
      types: [
        ...scalars,
        {
          kind: 'OBJECT',
          name: 'Raiz',
          fields: [
            field('version', named('String')),
            field('autores', object('Conexion'), [
              arg('primeros', named('Int')),
              arg('orden', required(named('Orden', 'ENUM')), 'ASC')
            ]),
            field('buscar', list(named('Resultado', 'UNION')), [arg('texto', required(named('String')))]),
            field('nodo', named('Nodo', 'INTERFACE'), [arg('id', required(named('ID')))])
          ]
        },
        {
          kind: 'OBJECT',
          name: 'Cambios',
          fields: [
            field('crear', object('Autor'), [
              arg('datos', required(list(required(named('Datos', 'INPUT_OBJECT'))))),
              arg('uno', required(named('Datos', 'INPUT_OBJECT')))
            ])
          ]
        },
        {
          kind: 'OBJECT',
          name: 'Conexion',
          fields: [field('pagina', object('Pagina')), field('edges', list(object('Arista')))]
        },
        {kind: 'OBJECT', name: 'Pagina', fields: [field('fin', named('Boolean'))]},
        {kind: 'OBJECT', name: 'Arista', fields: [field('node', object('Autor'))]},
        {
          kind: 'OBJECT',
          name: 'Autor',
          fields: [
            field('id', required(named('ID'))),
            field('alias', named('String'), [], true),
            field('nacido', named('Fecha'), [arg('id', required(named('String')))]),
            field('amigo', object('Autor'), [arg('id', required(named('ID')))])
          ]
        },
        {
          kind: 'INTERFACE',
          name: 'Nodo',
          fields: [field('id', required(named('ID')))],
          possibleTypes: [{name: 'Autor'}]
        },
        {kind: 'UNION', name: 'Resultado', possibleTypes: [{name: 'Autor'}, {name: 'Pagina'}]},
        {kind: 'ENUM', name: 'Orden', enumValues: [{name: 'ASC'}]},
        {
          kind: 'INPUT_OBJECT',
          name: 'Datos',
          inputFields: [
            arg('orden', required(named('Orden', 'ENUM'))),
            arg('activo', required(named('Boolean'))),
            arg('nota', named('String')),
            arg('padre', named('Datos', 'INPUT_OBJECT'))
          ]
        }
      ]
    }
  }
}
const schema = readSchema(doc)
const pick = (kind, name) => schema.roots.find(root => root.kind === kind).fields.find(f => f.name === name)
const build = (kind, name, paths, args) =>
  buildOperation(schema, kind, pick(kind, name), {args: new Set(args), paths: new Set(paths)})

test('lee las operaciones y explica por qué falta el esquema', () => {
  assert.deepEqual(
    schema.roots.map(root => [root.kind, root.fields.length]),
    [
      ['query', 4],
      ['mutation', 1]
    ]
  )
  assert.equal(typeText(pick('mutation', 'crear').args[0].type), '[Datos!]!')
  assert.throws(() => readSchema({errors: [{message: 'introspection is off'}]}), /desactivada\. introspection is off$/)
  for (const bad of [null, {}, {data: null}, 'x']) assert.throws(() => readSchema(bad), /no devolvió su esquema/)
  // El compilador de GraphQL cuenta las llaves igual que nosotros.
  assert.equal(introspectionQuery.split('{').length, introspectionQuery.split('}').length)
})

test('marca los campos simples y llega a ellos en las listas paginadas', () => {
  assert.deepEqual(defaultPaths(schema, 'Autor'), ['id'])
  assert.deepEqual(defaultPaths(schema, 'Conexion'), ['edges/node/id'])
  assert.deepEqual(defaultPaths(schema, 'String'), [])
})

test('arma la operación con variables, argumentos anidados y tipos posibles', () => {
  assert.deepEqual(build('query', 'version'), {
    operationName: 'Version',
    query: 'query Version {\n  version\n}',
    variables: ''
  })
  assert.equal(
    build('query', 'autores', ['edges/node/id'], ['primeros']).query,
    'query Autores($primeros: Int) {\n  autores(primeros: $primeros) {\n    edges {\n      node {\n        id\n      }\n    }\n  }\n}'
  )
  const nested = build('query', 'nodo', ['id', '...Autor/nacido', '...Autor/amigo/id'])
  assert.equal(
    nested.query,
    'query Nodo($id: ID!, $id2: String!, $id3: ID!) {\n  nodo(id: $id) {\n    id\n    ... on Autor {\n      nacido(id: $id2)\n      amigo(id: $id3) {\n        id\n      }\n    }\n  }\n}'
  )
  assert.deepEqual(JSON.parse(nested.variables), {id: '', id2: '', id3: ''})
  assert.match(build('query', 'buscar').query, /buscar\(texto: \$texto\) \{\n {4}__typename\n/)
  const input = build('mutation', 'crear', ['id'])
  assert.match(input.query, /^mutation Crear\(\$datos: \[Datos!\]!, \$uno: Datos!\)/)
  assert.deepEqual(JSON.parse(input.variables), {datos: [], uno: {orden: 'ASC', activo: false}})
})
