import {test, expect} from './fixtures.js'

// Datos que intentarían inyectar HTML si algún texto llegara sin escapar a innerHTML.
const EVIL = `<img src=x onerror="window.__xss=1">"&'`
const SCRIPT = '<script>window.__xss=2</script>'

async function expectNoInjection(page) {
  expect(await page.evaluate(() => globalThis.__xss)).toBeUndefined()
  await expect(page.locator('img[src="x"]')).toHaveCount(0)
  await expect(page.locator('#flows script, #work script, #modal script')).toHaveCount(0)
}

test('nombres, URL y respuestas con HTML se muestran como texto en las solicitudes', async ({page}) => {
  await page.goto('/')
  await page.locator('aside').getByRole('button', {name: 'Nueva solicitud'}).click()
  await page.locator('#url').fill('{{baseUrl}}/eco?nombre=' + encodeURIComponent(EVIL))
  await page.locator('#editor [data-act=save]').click()
  const dialog = page.locator('#modal')
  await dialog.getByLabel('Nombre').fill(EVIL)
  await dialog.locator('#group').selectOption('')
  await dialog.locator('#newGroup').fill(SCRIPT)
  await dialog.getByRole('button', {name: 'Guardar', exact: true}).click()
  await expect(dialog).toBeHidden()

  // El árbol y la pestaña muestran el texto tal cual.
  await expect(page.locator('#tree').getByText(SCRIPT, {exact: true})).toBeVisible()
  await expect(page.locator('#tree').getByTitle(EVIL, {exact: true})).toBeVisible()
  await expect(page.locator('#openTabs')).toContainText(EVIL)

  // La respuesta del eco devuelve el valor y el visor JSON lo muestra como texto.
  await page.locator('#send').click()
  await expect(page.locator('#response .status')).toHaveText('200 OK')
  await expect(page.locator('#result')).toContainText('<img src=x onerror=')
  await expectNoInjection(page)

  // El buscador resalta coincidencias sin interpretar el texto.
  await page.locator('#filter').fill('img')
  await expect(page.locator('#tree').getByTitle(EVIL, {exact: true})).toBeVisible()
  await expectNoInjection(page)
})

test('un flujo compartido con HTML en nombres y comandos se revisa e importa como texto', async ({page}) => {
  const flow = {
    format: 'cuyman.flow',
    version: 1,
    flow: {
      name: EVIL,
      entry: 'a',
      timeout: 15,
      nodes: [
        {
          id: 'a',
          type: 'http',
          x: 0,
          y: 0,
          name: SCRIPT,
          success: 'b',
          error: '',
          method: 'GET',
          url: 'http://127.0.0.1:4191/api/eco?q=<marquee>',
          headers: '{}',
          body: '',
          threshold: 1000
        },
        {
          id: 'b',
          type: 'bash',
          x: 340,
          y: 0,
          name: EVIL,
          success: '',
          error: '',
          command: `printf '%s' "${SCRIPT}"`,
          cwd: ''
        }
      ]
    }
  }
  await page.goto('/')
  await page.locator('#showFlows').click()
  await page.getByRole('button', {name: 'Importar', exact: true}).click()
  const dialog = page.locator('#modal')
  await dialog.getByRole('button', {name: 'Flujo de CuyMan'}).click()
  await dialog.getByLabel('JSON del flujo').fill(JSON.stringify(flow))
  await dialog.getByRole('button', {name: 'Revisar flujo'}).click()

  // La revisión enseña el nombre y el comando Bash literalmente antes de importar.
  await expect(dialog.locator('.flowSummary strong')).toHaveText(EVIL)
  await expect(dialog.locator('.sharedCommands')).toContainText(SCRIPT)
  await expectNoInjection(page)

  await dialog.getByRole('button', {name: 'Abrir como borrador'}).click()
  await expect(page.locator('#wfName')).toHaveValue(EVIL)
  const nodes = page.locator('#wfCanvas .wfNode strong.clip')
  await expect(nodes).toHaveText([SCRIPT, EVIL])
  await expect(page.locator('#wfPick')).toContainText(EVIL)

  // El panel del paso y el diálogo de compartir también lo tratan como texto.
  await page.locator('#wfCanvas .wfNode').filter({hasText: 'Bash'}).locator('strong.clip').click()
  await expect(page.locator('#wfEdit').getByLabel('Comando Bash')).toHaveValue(`printf '%s' "${SCRIPT}"`)
  await page.locator('#wfShare').click()
  await expect(page.locator('#modal .flowSummary strong')).toHaveText(EVIL)
  await expectNoInjection(page)
})
