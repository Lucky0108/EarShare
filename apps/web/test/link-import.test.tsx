import { afterEach, describe, expect, test } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ImportEntry } from '@earshare/core'
import { LinkImport } from '@/components/room/LinkImport'
import { ImportRows } from '@/components/room/ImportRows'
import { mountRoom, roomState } from './room-helpers'

let teardown: () => void = () => {}
afterEach(() => { cleanup(); teardown() })

const LINK = 'https://youtu.be/dQw4w9WgXcQ'
const field = () => screen.getByPlaceholderText('Paste a YouTube or SoundCloud link') as HTMLInputElement

describe('LinkImport', () => {
  test('is hidden when the server has imports off', () => {
    const r = mountRoom(roomState(), { importsEnabled: false })
    teardown = r.cleanup
    render(r.wrap(<LinkImport />))
    expect(screen.queryByPlaceholderText(/paste a youtube/i)).toBeNull()
  })

  test('is hidden for a guest in host-only mode', () => {
    const r = mountRoom(roomState({ mode: 'host' }), { importsEnabled: true })
    teardown = r.cleanup
    render(r.wrap(<LinkImport />))
    expect(screen.queryByPlaceholderText(/paste a youtube/i)).toBeNull()
  })

  test('a bad link shows a reason and sends nothing', () => {
    const r = mountRoom(roomState(), { importsEnabled: true })
    teardown = r.cleanup
    render(r.wrap(<LinkImport />))
    fireEvent.change(field(), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByRole('alert').textContent).toBe("That doesn't look like a YouTube or SoundCloud link.")
    expect(r.sent().filter((m) => m.type === 'import')).toEqual([])
  })

  test('a valid link is sent and the field clears; Enter also submits', () => {
    const r = mountRoom(roomState(), { importsEnabled: true })
    teardown = r.cleanup
    render(r.wrap(<LinkImport />))
    fireEvent.change(field(), { target: { value: LINK } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(r.sent().at(-1)).toEqual({ type: 'import', url: LINK })
    expect(field().value).toBe('')
    fireEvent.change(field(), { target: { value: LINK } })
    fireEvent.submit(field().form!)
    expect(r.sent().filter((m) => m.type === 'import')).toHaveLength(2)
  })

  test('a SoundCloud short link is accepted', () => {
    const r = mountRoom(roomState(), { importsEnabled: true })
    teardown = r.cleanup
    render(r.wrap(<LinkImport />))
    fireEvent.change(field(), { target: { value: 'https://on.soundcloud.com/AbC12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(r.sent().at(-1)).toEqual({ type: 'import', url: 'https://on.soundcloud.com/AbC12' })
  })

  test('shows a refusal from the server', () => {
    const r = mountRoom(roomState(), { importsEnabled: true })
    teardown = r.cleanup
    render(r.wrap(<LinkImport />))
    act(() => r.ws.receive({ type: 'error', code: 'IMPORT_REJECTED', message: 'You already have 2 songs being fetched. Wait for one to finish.' }))
    expect(screen.getByRole('alert').textContent).toBe('You already have 2 songs being fetched. Wait for one to finish.')
  })
})

describe('ImportRows', () => {
  const entry = (over: Partial<ImportEntry>): ImportEntry => ({
    id: 'i1', source: 'youtube', mediaId: 'dQw4w9WgXcQ', title: null, addedBy: 'me', status: 'waiting', error: null, startedAt: 1, ...over,
  })

  test('shows waiting and fetching rows with who added them', () => {
    const r = mountRoom(roomState({ imports: [
      entry({ id: 'a', status: 'waiting' }),
      entry({ id: 'b', status: 'fetching' }),
      entry({ id: 'c', status: 'fetching', title: 'Test Song', addedBy: 'host' }),
    ] }))
    teardown = r.cleanup
    render(r.wrap(<ImportRows />))
    expect(screen.getByText('Waiting…')).toBeTruthy()
    expect(screen.getAllByText('Fetching…')).toHaveLength(2)
    expect(screen.getByText('Test Song')).toBeTruthy()
    expect(screen.getByText(/Host Person/)).toBeTruthy()
  })

  test('a failed row shows the reason and the adder can dismiss it', () => {
    const r = mountRoom(roomState({ imports: [entry({ status: 'failed', error: "That song isn't available." })] }))
    teardown = r.cleanup
    render(r.wrap(<ImportRows />))
    expect(screen.getByRole('alert').textContent).toBe("That song isn't available.")
    fireEvent.click(screen.getByRole('button', { name: /dismiss/i }))
    expect(r.sent().at(-1)).toEqual({ type: 'importDismiss', id: 'i1' })
  })

  test('someone else cannot dismiss a failed row', () => {
    const r = mountRoom(roomState({ imports: [entry({ status: 'failed', error: 'x', addedBy: 'host' })] }))
    teardown = r.cleanup
    render(r.wrap(<ImportRows />))
    expect(screen.queryByRole('button', { name: /dismiss/i })).toBeNull()
  })
})

describe('Queue with imports', () => {
  test('shows the paste field and fetching rows, without the empty message', async () => {
    const { Queue } = await import('@/components/room/Queue')
    const r = mountRoom(roomState({ queue: [], imports: [{ id: 'i1', source: 'youtube', mediaId: 'dQw4w9WgXcQ', title: null, addedBy: 'me', status: 'fetching', error: null, startedAt: 1 }] }), { importsEnabled: true })
    teardown = r.cleanup
    render(r.wrap(<Queue />))
    expect(field()).toBeTruthy()
    expect(screen.getByText('Fetching…')).toBeTruthy()
    expect(screen.queryByText(/no songs yet/i)).toBeNull()
  })
})
