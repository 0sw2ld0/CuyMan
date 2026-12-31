import {test, expect} from './fixtures.js'
import {readFileSync} from 'node:fs'
import http from 'node:http'
import {setTimeout as wait} from 'node:timers/promises'

const modal = page => page.locator('#modal')
const nodes = page => page.locator('#wfCanvas .wfNode')

async function openFlows(page) {
  await page.goto('/')
  await page.locator('#showFlows').click()
  await expect(page.locator('#wfCanvas')).toBeVisible()
}

async function newFlow(page) {
  await openFlows(page)
  await page.getByRole('button', {name: 'Nuevo', exact: true}).click()
  await expect(nodes(page)).toHaveCount(1)
}

test('el ejemplo inicial se guarda, ejecuta HTTP y Bash y deja historial', async ({page}) => {
  await openFlows(page)
  await expect(page.locator('#wfName')).toHaveValue('Monitor de API')
  await expect(nodes(page)).toHaveCount(3)

  // Si la prueba se repite, el servidor ya tiene ejecuciones anteriores de este flujo.
  const runs = Number((await page.locator('#wfCount').textContent()).split(' ')[0])
  await page.locator('#wfRun').click()
  await expect(modal(page)).toContainText('Bash se ejecutará con tu usuario')
  await expect(modal(page)).toContainText('printf "HTTP %s\\n" "$CUYMAN_PREVIOUS_STATUS"')
  await modal(page).getByRole('button', {name: 'Guardar y ejecutar'}).click()

  const step = name => page.locator('#wfEvents button').filter({hasText: name})
  await expect(page.locator('#wfCount')).toHaveText(runs ? runs + 1 + ' ejecuciones' : '1 ejecución')
  await expect(step('Consultar API').filter({hasText: 'Correcto'})).toHaveCount(runs + 1)
  await expect(step('Registrar respuesta').filter({hasText: 'Correcto'})).toHaveCount(runs + 1)
  await expect(step('Registrar incidencia')).toHaveCount(0)
  await expect(page.locator('#wfDirty')).toBeHidden()
})

test('añadir un paso se puede deshacer y rehacer, y queda como borrador', async ({page}) => {
  await newFlow(page)
  await page.locator('#wfHttp').click()
  await expect(nodes(page)).toHaveCount(2)
  await expect(page.locator('#wfDirty')).toBeVisible()

  await page.locator('#wfUndo').click()
  await expect(nodes(page)).toHaveCount(1)
  await page.locator('#wfRedo').click()
  await expect(nodes(page)).toHaveCount(2)

  // El borrador se recupera tras recargar la página.
  await page.reload()
  await page.locator('#showFlows').click()
  await expect(page.locator('#wfDirty')).toBeVisible()
  await expect(page.locator('#wfDirty')).toHaveText('Borrador')
})

test('duplicar un flujo programado crea una copia sin horario y no cambia el original', async ({page}) => {
  await newFlow(page)
  await page.locator('#wfName').fill('Cierre')
  await page.locator('#wfHttp').click()
  await expect(nodes(page)).toHaveCount(2)
  await page.locator('#wfCron').click()
  await modal(page).getByLabel('Activar horario').check()
  await modal(page).getByRole('button', {name: 'Aplicar'}).click()
  await page.locator('#wfSave').click()
  await modal(page).getByRole('button', {name: 'Guardar y activar'}).click()
  await expect(page.locator('#wfDirty')).toBeHidden()
  // Un cambio sin guardar también se copia.
  await page.locator('#wfEdit [data-prop=name]').fill('Paso cambiado')

  await page.getByRole('button', {name: 'Duplicar flujo'}).click()
  await expect(page.locator('#wfName')).toHaveValue('Cierre (copia)')
  await expect(page.locator('#wfName')).toBeFocused()
  await expect(page.locator('#toast')).toContainText('Su horario está desactivado')
  await expect(nodes(page)).toHaveCount(2)
  await expect(nodes(page).last()).toContainText('Paso cambiado')
  await expect(page.locator('#wfLines > path')).toHaveCount(1)
  await expect(page.locator('#wfInfo')).toContainText('Ejecución manual')
  await expect(page.locator('#wfDirty')).toHaveText('Borrador')
  if (process.env.CUYMAN_SHOTS) await page.screenshot({path: process.env.CUYMAN_SHOTS + '/clon.png'})

  // Repetido, el nombre no choca. Al borrar un paso de la copia, el original conserva los suyos.
  await page.getByRole('button', {name: 'Duplicar flujo'}).click()
  await expect(page.locator('#wfName')).toHaveValue('Cierre (copia) (2)')
  await nodes(page).last().locator('.wfHandle').click()
  await page.keyboard.press('Delete')
  await expect(nodes(page)).toHaveCount(1)
  await page.locator('#wfSave').click()
  await expect(page.locator('#wfDirty')).toBeHidden()
  await page.locator('#wfPick').selectOption({label: '• Cierre'})
  await expect(nodes(page)).toHaveCount(2)
  await expect(page.locator('#wfInfo')).toContainText('Cron')

  // El servidor es común a las demás pruebas: no debe quedar un horario activo.
  await page.locator('#wfDelete').click()
  await modal(page).locator('.actions .primary').click()
  await expect(page.locator('#wfName')).not.toHaveValue('Cierre')
})

test('Suprimir quita el paso o la conexión que se elige en el canvas', async ({page}) => {
  await newFlow(page)
  for (const n of [2, 3]) {
    await page.locator('#wfHttp').click()
    await expect(nodes(page)).toHaveCount(n)
  }
  const toast = page.locator('#toast')
  const select = i => nodes(page).nth(i).locator('.wfHandle').click()

  // En un campo la tecla borra texto. Al pulsar una tarjeta, el teclado pasa al canvas.
  await page.locator('#wfName').fill('Pedidos')
  await page.keyboard.press('Backspace')
  await expect(page.locator('#wfName')).toHaveValue('Pedido')
  await expect(nodes(page)).toHaveCount(3)
  await select(2)
  await page.keyboard.press('Delete')
  await expect(nodes(page)).toHaveCount(2)
  await expect(page.locator('#wfName')).toHaveValue('Pedido')
  await expect(toast).toContainText('Puedes deshacer el cambio')
  // Queda elegido el paso anterior, no el primero del flujo.
  await expect(nodes(page).nth(1)).toHaveClass(/selected/)

  await page.keyboard.press('ControlOrMeta+z')
  await expect(nodes(page)).toHaveCount(3)

  // Con una salida elegida solo desaparece su conexión.
  await page.keyboard.press('1')
  const port = nodes(page).first().locator('[data-route=success]')
  await expect(port).not.toContainText('Fin')
  await port.click()
  await page.keyboard.press('Backspace')
  await expect(port).toContainText('Fin')
  await expect(nodes(page)).toHaveCount(3)

  // Desde el panel no se quita nada, y siempre queda un paso.
  await page.locator('#wfRemove').focus()
  await page.keyboard.press('Delete')
  await expect(nodes(page)).toHaveCount(3)
  for (const n of [2, 1, 1]) {
    await page.locator('#wfFit').click()
    await select(0)
    await page.keyboard.press('Delete')
    await expect(nodes(page)).toHaveCount(n)
  }
  await expect(toast).toHaveText('El flujo necesita al menos un paso.')
})

test('importa un flujo compartido y lo abre como borrador sin ejecutarlo', async ({page}) => {
  const shared = readFileSync(new URL('../ejemplos/UUID.cuyman.flow.json', import.meta.url), 'utf8')
  const name = JSON.parse(shared).flow?.name ?? JSON.parse(shared).name
  await openFlows(page)
  await page.getByRole('button', {name: 'Importar', exact: true}).click()
  await modal(page).getByRole('button', {name: 'Flujo de CuyMan'}).click()
  await modal(page).getByLabel('JSON del flujo').fill(shared)
  await modal(page).getByRole('button', {name: 'Revisar flujo'}).click()
  await modal(page).getByRole('button', {name: 'Abrir como borrador'}).click()
  await expect(modal(page)).toBeHidden()

  await expect(page.locator('#wfName')).toHaveValue(name)
  await expect(page.locator('#wfDirty')).toBeVisible()
  await expect(page.locator('#wfCount')).toHaveText('0 ejecuciones')
  // La programación siempre llega desactivada.
  await expect(page.locator('#wfInfo')).toContainText('Ejecución manual')
})

test('un paso en marcha se distingue del que terminó y del que espera', async ({page}) => {
  const app = http.createServer(async (req, res) => {
    if (req.url === '/lento') await wait(1800)
    res.statusCode = req.url === '/falla' ? 500 : 200
    res.setHeader('Content-Type', 'application/json')
    res.end('{"ok":true}')
  })
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve))
  try {
    await newFlow(page)
    const base = 'http://127.0.0.1:' + app.address().port
    await page.locator('#wfEdit [data-prop=command]').fill('sleep 1.8')
    await page.locator('#wfHttp').click()
    await expect(nodes(page)).toHaveCount(2)
    await page.locator('#wfEdit [data-prop=url]').fill(base + '/falla')
    const [slow, fails] = [nodes(page).first(), nodes(page).last()]
    await expect(slow.locator('.wfPulse')).toBeHidden()

    await page.locator('#wfRun').click()
    await modal(page).getByRole('button', {name: 'Guardar y ejecutar'}).click()
    await expect(slow).toHaveClass(/wfRunning/)
    await expect(slow).toHaveAttribute('aria-busy', 'true')
    await expect(slow.locator('.wfPulse')).toBeVisible()
    await expect(slow.locator('.wfTiming')).toHaveText('1 s')
    await expect(fails).not.toHaveClass(/wfRunning/)
    if (process.env.CUYMAN_SHOTS) await page.screenshot({path: process.env.CUYMAN_SHOTS + '/marcha-1.png'})

    await expect(slow).toHaveAttribute('data-state', 'success')
    await expect(slow).not.toHaveClass(/wfRunning/)
    await expect(slow.locator('.wfTiming')).toHaveText(/ ms$/)
    await expect(fails).toHaveAttribute('data-state', 'error')
    await expect(fails).toHaveClass(/wfLanded/)
    // El borde repite el resultado, también en la tarjeta seleccionada.
    const border = (step, name) =>
      step.evaluate((el, name) => {
        const probe = globalThis.document.createElement('i')
        probe.style.color = `var(--${name})`
        el.append(probe)
        const wanted = globalThis.getComputedStyle(probe).color
        probe.remove()
        return globalThis.getComputedStyle(el).borderTopColor === wanted
      }, name)
    await expect(fails).toHaveClass(/selected/)
    expect(await border(slow, 'green')).toBe(true)
    expect(await border(fails, 'red')).toBe(true)
    await expect(page.locator('#wfRun')).toHaveText('Ejecutar')
    if (process.env.CUYMAN_SHOTS) await page.screenshot({path: process.env.CUYMAN_SHOTS + '/marcha-2.png'})

    // Probar un paso suelto también lo marca.
    await fails.locator('.wfHandle').click()
    await page.locator('#wfEdit [data-prop=url]').fill(base + '/lento')
    await page.locator('#wfTest').click()
    await expect(fails).toHaveClass(/wfRunning/)
    await expect(slow).not.toHaveClass(/wfRunning/)
    await page.locator('#wfTest').click()
    await expect(fails).not.toHaveClass(/wfRunning/)
  } finally {
    app.closeAllConnections()
    app.close()
  }
})
