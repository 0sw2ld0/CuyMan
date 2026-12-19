import js from '@eslint/js'
import globals from 'globals'

// Solo reglas de corrección. El formato lo decide Prettier.
export default [
  {ignores: ['node_modules/', '.build/', 'dist/', 'coverage/']},
  js.configs.recommended,
  {
    linterOptions: {reportUnusedDisableDirectives: 'error'},
    languageOptions: {ecmaVersion: 'latest', sourceType: 'module', globals: globals.node},
    rules: {
      'no-unused-vars': ['error', {args: 'none', caughtErrors: 'none', ignoreRestSiblings: true}],
      // try {…} catch {} vacío es el patrón para «intenta leer y, si no, conserva el valor anterior».
      'no-empty': ['error', {allowEmptyCatch: true}],
      eqeqeq: ['error', 'smart'],
      'no-var': 'error',
      'prefer-const': ['error', {destructuring: 'all', ignoreReadBeforeAssign: true}]
    }
  },
  // public/ se ejecuta en el navegador y algunos módulos también se importan desde Node.
  {files: ['public/**/*.js', 'docs/**/*.js'], languageOptions: {globals: {...globals.browser}}},
  {files: ['vscode/**/*.cjs'], languageOptions: {sourceType: 'commonjs'}}
]
