// Prueba base para la interfaz: activa el detector de html.js y falla si la página registra errores,
// por ejemplo marcado que se mostró como texto o una excepción de JavaScript.
import {test as base, expect} from '@playwright/test'

export const test = base.extend({
  page: async ({page}, use) => {
    const problems = []
    await page.addInitScript(() => {
      globalThis.cuymanHtmlDebug = true
    })
    page.on('console', message => {
      if (message.type() === 'error') problems.push(message.text())
    })
    page.on('pageerror', error => problems.push(error.message))
    await use(page)
    expect(problems, 'Errores en la consola del navegador').toEqual([])
  }
})

export {expect}
