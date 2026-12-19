// Regla de ESLint para la interfaz: el HTML se escribe con html`…` (public/html.js), que escapa los
// valores. Así no se puede olvidar un escape al mostrar nombres, URL o respuestas.
const TAG = /<\/?[a-z!][\w-]*(?=[\s/>]|$)/i
const safeTags = new Set(['html'])
const sinks = new Set(['innerHTML', 'outerHTML'])

function unsafeMarkup(node) {
  if (!node) return false
  if (node.type === 'TemplateLiteral') return true
  if (node.type === 'Literal') return typeof node.value === 'string' && node.value !== ''
  if (node.type === 'BinaryExpression') return true
  if (node.type === 'ConditionalExpression') return unsafeMarkup(node.consequent) || unsafeMarkup(node.alternate)
  if (node.type === 'LogicalExpression') return unsafeMarkup(node.left) || unsafeMarkup(node.right)
  return false
}

export default {
  rules: {
    'html-template': {
      meta: {
        type: 'problem',
        messages: {
          template: 'Escribe el HTML con html`…` para que los valores se escapen solos.',
          sink: 'Asigna a {{name}} una plantilla html`…`, no texto armado a mano.'
        }
      },
      create(context) {
        return {
          TemplateLiteral(node) {
            if (node.parent.type === 'TaggedTemplateExpression' && safeTags.has(node.parent.tag.name)) return
            if (node.quasis.some(q => TAG.test(q.value.raw))) context.report({node, messageId: 'template'})
          },
          Literal(node) {
            if (typeof node.value === 'string' && TAG.test(node.value) && node.parent.type !== 'ImportDeclaration')
              context.report({node, messageId: 'template'})
          },
          AssignmentExpression(node) {
            const name = node.left.type === 'MemberExpression' && !node.left.computed && node.left.property.name
            if (sinks.has(name) && unsafeMarkup(node.right)) context.report({node, messageId: 'sink', data: {name}})
          },
          CallExpression(node) {
            const callee = node.callee
            if (
              callee.type === 'MemberExpression' &&
              callee.property.name === 'insertAdjacentHTML' &&
              unsafeMarkup(node.arguments[1])
            )
              context.report({node, messageId: 'sink', data: {name: 'insertAdjacentHTML'}})
          }
        }
      }
    }
  }
}
