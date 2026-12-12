import { expect, test } from '@playwright/test'

// Las pruebas usan exclusivamente el simulador, incluso si la API está encendida.
test.beforeEach(async ({ context }) => {
  await context.route('**/api/**', (route) => route.abort())
})

test('la portada cuenta el caso completo sin solicitar datos del servidor', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/')) requests.push(req.url())
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Alguien sigue esperando')
  await page.getByRole('link', { name: 'Cómo ayuda Alba' }).click()
  await page.getByRole('button', { name: 'Siguiente paso' }).click()
  await expect(page.getByText('Marta queda disponible para el cupo')).toBeVisible()
  await page.getByRole('button', { name: 'Aprobar la nueva citación' }).click()
  await expect(page.getByText('Cupo de las 08:00 confirmado')).toBeVisible()
  expect(requests).toHaveLength(0)
  await page.getByRole('link', { name: 'Abrir tablero' }).click()
  await expect(page.getByRole('heading', { name: 'Agenda de pabellones' })).toBeVisible()
  await page.getByRole('link', { name: 'Alba Salud, volver a la portada' }).click()
  await expect(page.locator('#problema')).toBeVisible()
})

test('la selección de la agenda abre la ficha correcta y permite iniciar una simulación', async ({ page }) => {
  await page.goto('/#/tablero')
  await expect(page.getByText('Simulación', { exact: true })).toBeVisible()
  const search = page.getByLabel('Buscar en la agenda')
  await search.fill('sin resultados')
  await page.getByRole('button', { name: 'Limpiar filtros' }).click()
  await search.fill('Carolina')
  await page
    .getByRole('button', { name: /Carolina Muñoz/ })
    .first()
    .click()
  await expect(page.getByRole('heading', { name: /Carolina Muñoz/ })).toBeVisible()
  await page.getByRole('button', { name: 'Llamar ahora' }).click()
  await expect(page.getByRole('tab', { name: 'Transcripción' })).toBeVisible()
  await page.getByRole('button', { name: 'Ampliar transcripción' }).click({ timeout: 10000 })
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('las vistas de coordinación se pueden recorrer sin desbordar la página', async ({ page }) => {
  await page.goto('/#/tablero')
  for (const [name, route] of [
    ['Tabla', 'tabla'],
    ['Preparados', 'preparados'],
    ['Jornada', 'jornada'],
    ['Tablero', 'tablero'],
  ]) {
    await page.getByRole('navigation').getByRole('button', { name }).click()
    await expect(page.locator('main')).toHaveAttribute('data-vista', route === 'tabla' ? 'tabla_completa' : route)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  }
  await page.getByRole('button', { name: 'Nueva cirugía' }).click()
  await page.getByRole('button', { name: 'Agregar cirugía' }).click()
  await expect(page.getByLabel('Hora', { exact: true })).toHaveAttribute('aria-invalid', 'true')
})

test('semana, filtros y cierre conservan el contexto de coordinación', async ({ page }) => {
  await page.goto('/#/tablero')
  const days = page.getByRole('group', { name: 'Agenda semanal' }).getByRole('button')
  await expect(days).toHaveCount(7)
  const first = await page.getByLabel('Ir a una fecha').inputValue()
  await days.nth(6).click()
  await expect(days.nth(6)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Ir a una fecha')).not.toHaveValue(first)
  await page.getByRole('button', { name: 'Preparados', exact: true }).click()
  await page.getByRole('button', { name: /^Reserva / }).click()
  await expect(page.getByRole('button', { name: /^Reserva / })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Jornada', exact: true }).click()
  await page.getByLabel('Solo pendientes').check()
  await expect(page.getByRole('progressbar')).toBeVisible()
})
