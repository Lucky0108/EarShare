import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useServerStatus } from '@/lib/server-status'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('useServerStatus', () => {
  test('is up as soon as health answers', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"ok":true}')) as unknown as typeof fetch
    const { result } = renderHook(() => useServerStatus('http://s', fetchImpl))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current.status).toBe('up')
  })

  test('shows waking after 1.5 s without an answer, then up once it answers', async () => {
    let resolve!: (r: Response) => void
    const fetchImpl = vi.fn(() => new Promise<Response>((r) => (resolve = r))) as unknown as typeof fetch
    const { result } = renderHook(() => useServerStatus('http://s', fetchImpl))
    expect(result.current.status).toBe('checking')
    await act(() => vi.advanceTimersByTimeAsync(1500))
    expect(result.current.status).toBe('waking')
    await act(async () => { resolve(new Response('{"ok":true}')) })
    expect(result.current.status).toBe('up')
  })

  test('keeps polling every 3 s while the server is down', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('down') }) as unknown as typeof fetch
    const { result } = renderHook(() => useServerStatus('http://s', fetchImpl))
    await act(() => vi.advanceTimersByTimeAsync(3000))
    expect(result.current.status).toBe('waking')
    expect((fetchImpl as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBeGreaterThanOrEqual(2)
  })

  test('reports whether link imports are available', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"ok":true,"imports":true}')) as unknown as typeof fetch
    const { result } = renderHook(() => useServerStatus('http://s', fetchImpl))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current).toEqual({ status: 'up', imports: true })
  })

  test('imports default to off when health does not mention them', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"ok":true}')) as unknown as typeof fetch
    const { result } = renderHook(() => useServerStatus('http://s', fetchImpl))
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current).toEqual({ status: 'up', imports: false })
  })
})
