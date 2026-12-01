import { test, expect } from '@playwright/test'

test('standalone development mounts with StrictMode and retains working commands', async ({
  page,
}) => {
  test.skip(!process.env.SHIPMENT_DEV_URL, 'Set SHIPMENT_DEV_URL to the running development server')
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(process.env.SHIPMENT_DEV_URL)
  const form = page.locator('#root')
  await expect(form.locator('main')).toBeVisible()
  const initial = await form.innerText()
  await form.getByRole('button', { name: /Создать ТМ/ }).focus()
  await page.keyboard.press('n')
  await expect(form.locator('[data-main-command-input]')).toHaveValue('n')
  await page.keyboard.press('Enter')
  await expect.poll(() => form.innerText()).not.toBe(initial)
  expect(errors).toEqual([])
})
