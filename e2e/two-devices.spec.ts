import { expect, test, type Page } from '@playwright/test'
import { toneWav } from './tone'

interface Scheduled { type: 'scheduled'; play: { status: string; trackId: string | null; startAtServerTime: number | null } }

/** Collects the playback schedules the server sends this page. */
function watchSchedules(page: Page): Scheduled[] {
  const seen: Scheduled[] = []
  page.on('websocket', (ws) => {
    ws.on('framereceived', ({ payload }) => {
      try {
        const msg = JSON.parse(String(payload))
        if (msg.type === 'scheduled') seen.push(msg)
      } catch {
        // Not JSON: ignore.
      }
    })
  })
  return seen
}

async function enableSound(page: Page) {
  await page.getByRole('button', { name: 'Turn on sound' }).click()
  await expect(page.getByRole('button', { name: 'Turn on sound' })).toBeHidden()
}

test('two devices in one room get the same scheduled start', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage()
  const b = await (await browser.newContext()).newPage()
  const schedulesA = watchSchedules(a)
  const schedulesB = watchSchedules(b)

  await a.goto('/r/new')
  await enableSound(a)
  await expect(a).toHaveURL(/\/r\/[A-Z2-9]{6}$/)
  const code = new URL(a.url()).pathname.split('/').pop()!

  await b.goto(`/r/${code}`)
  await enableSound(b)
  await expect(b.getByText('2 here')).toBeVisible()

  await a.locator('input[type=file]').first().setInputFiles({ name: 'tone.wav', mimeType: 'audio/wav', buffer: toneWav() })
  await expect(b.getByRole('button', { name: 'Play tone' })).toBeVisible()

  await a.getByRole('button', { name: 'Play for everyone' }).click()

  await expect.poll(() => schedulesA.find((s) => s.play.status === 'playing')).toBeTruthy()
  await expect.poll(() => schedulesB.find((s) => s.play.status === 'playing')).toBeTruthy()
  const startA = schedulesA.find((s) => s.play.status === 'playing')!.play.startAtServerTime
  const startB = schedulesB.find((s) => s.play.status === 'playing')!.play.startAtServerTime
  expect(startA).not.toBeNull()
  expect(startA).toBe(startB)

  await expect(a.getByRole('button', { name: 'Pause for everyone' })).toBeVisible()
  await expect(b.getByRole('button', { name: 'Pause for everyone' })).toBeVisible()
  await expect(b.getByText(/in sync|weak sync/i)).toBeVisible()
})
