import {test, expect} from '@playwright/test'

const modal = page => page.locator('#modal')
const node = (page, name) =>
  page.locator('#wfCanvas .wfNode').filter({has: page.locator('strong.clip', {hasText: new RegExp(`^${name}$`)})})

async function openGuide(page, title) {
  await page.goto('/')
  await page.locator('#showFlows').click()
  await page.locator('#wfGuides').click()
  await modal(page).locator('[data-guide]').filter({hasText: title}).click()
  await expect(page.locator('#wfName')).toHaveValue(title)
}

async function startLoad(page, {users, iterations}) {
  await page.locator('#wfLoad').click()
  await modal(page).getByLabel('Usuarios simultáneos').fill(String(users))
  await modal(page).getByLabel('Vueltas por usuario').fill(String(iterations))
  await modal(page).getByLabel('Pausa por usuario (ms)').fill('100')
  await modal(page)
    .getByLabel(/Tengo permiso para probar/)
    .check()
  await modal(page).getByRole('button', {name: 'Iniciar carga'}).click()
}

test('la carga de un flujo pinta en el canvas los tiempos, errores y colores de cada servicio', async ({page}) => {
  await openGuide(page, 'Combinar paralelo, 401 y condición')
  await startLoad(page, {users: 2, iterations: 3})

  await modal(page).getByRole('button', {name: 'Ver en el canvas'}).click()
  await expect(modal(page)).toBeHidden()
  const dock = page.locator('#wfLoadDock')
  await expect(dock).toBeVisible()
  await expect(dock).toContainText('Finalizada')
  await expect(dock).toContainText('6 / 6')

  // Servicio correcto: verde, con p95, cero errores y sus intentos.
  const confirm = node(page, 'Confirmar')
  await expect(confirm).toHaveAttribute('data-load', 'good')
  await expect(confirm.locator('.wfLoad')).toContainText('p95')
  await expect(confirm.locator('.wfLoad')).toContainText('0 err')
  await expect(confirm.locator('.wfLoad')).toContainText('6×')

  // Los 401 que el flujo recupera renovando la sesión solo avisan.
  const secured = node(page, 'Servicio privado')
  await expect(secured).toHaveAttribute('data-load', 'warn')
  await expect(secured.locator('.wfLoad')).toContainText('rec.')

  // La rama que no se ejecuta no recibe color, y los pasos de control tampoco.
  await expect(node(page, 'Revisar')).not.toHaveAttribute('data-load', /good|warn|bad/)
  await expect(node(page, 'Unir resultados')).not.toHaveAttribute('data-load', /.*/)

  // Los resultados no cambian el flujo.
  await expect(page.locator('#wfUndo')).toBeDisabled()

  await dock.getByRole('button', {name: 'Ver detalle'}).click()
  await expect(modal(page)).toContainText('Servicios del flujo')
  await expect(modal(page).locator('.loadServices')).toContainText('Servicio privado')
  await modal(page).getByRole('button', {name: 'Cerrar'}).click()

  await page.getByRole('button', {name: 'Quitar resultados del canvas'}).click()
  await expect(dock).toBeHidden()
  await expect(page.locator('#wfCanvas [data-load]')).toHaveCount(0)
})

test('un servicio que falla sin recuperarse se pinta en rojo', async ({page}) => {
  await page.goto('/')
  await page.locator('#showFlows').click()
  await page.getByRole('button', {name: 'Nuevo', exact: true}).click()
  await page.locator('#wfEdit').getByLabel('Comando Bash').fill('exit 3')
  await page.locator('#wfLoad').click()
  await modal(page).getByLabel('Usuarios simultáneos').fill('1')
  await modal(page).getByLabel('Vueltas por usuario').fill('2')
  await modal(page).getByLabel('Pausa por usuario (ms)').fill('100')
  await expect(modal(page)).toContainText('exit 3')
  await modal(page)
    .getByLabel(/Tengo permiso para probar/)
    .check()
  await expect(modal(page).getByRole('button', {name: 'Iniciar carga'})).toBeDisabled()
  await modal(page).getByLabel('Autorizo repetir estos comandos Bash con mi usuario.').check()
  await modal(page).getByRole('button', {name: 'Iniciar carga'}).click()
  await modal(page).getByRole('button', {name: 'Ver en el canvas'}).click()

  await expect(page.locator('#wfLoadDock')).toContainText('Finalizada')
  const task = node(page, 'Tarea Bash')
  await expect(task).toHaveAttribute('data-load', 'bad')
  // Cada estado lleva un símbolo además del color.
  await expect(task.locator('.wfLoad i')).toHaveText('✕')
  await expect(task.locator('.wfLoad')).toContainText('2 err · 100 %')
})
