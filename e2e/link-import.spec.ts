import { expect, test, type Page } from '@playwright/test'

async function enableSound(page: Page) {
  await page.getByRole('button', { name: 'Turn on sound' }).click()
  await expect(page.getByRole('button', { name: 'Turn on sound' })).toBeHidden()
}

test('a pasted link becomes a song both devices can play', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage()
  const b = await (await browser.newContext()).newPage()

  await a.goto('/r/new')
  await enableSound(a)
  await expect(a).toHaveURL(/\/r\/[A-Z2-9]{6}$/)
  const code = new URL(a.url()).pathname.split('/').pop()!
  await b.goto(`/r/${code}`)
  await enableSound(b)
  await expect(b.getByText('2 here')).toBeVisible()

  await a.getByPlaceholder('Paste a YouTube or YouTube Music link').first().fill('https://youtu.be/dQw4w9WgXcQ')
  await a.getByRole('button', { name: 'Add', exact: true }).first().click()

  await expect(a.getByRole('button', { name: 'Play Test Song' })).toBeVisible()
  await expect(b.getByRole('button', { name: 'Play Test Song' })).toBeVisible()

  await a.getByRole('button', { name: 'Play for everyone' }).click()
  await expect(a.getByRole('button', { name: 'Pause for everyone' })).toBeVisible()
  await expect(b.getByRole('button', { name: 'Pause for everyone' })).toBeVisible()
})
