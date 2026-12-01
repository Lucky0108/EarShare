import { describe, expect, test, vi } from 'vitest'
import { titleFromFileName, uploadTrack, UploadError } from '@/lib/upload'

const file = (name: string, type: string, size: number) => {
  const f = new File([new Uint8Array(1)], name, { type })
  Object.defineProperty(f, 'size', { value: size })
  return f
}

describe('titleFromFileName', () => {
  test('drops the extension and tidies separators', () => {
    expect(titleFromFileName('summer_demo-v3.mp3')).toBe('summer demo v3')
    expect(titleFromFileName('Track.Name.flac')).toBe('Track.Name')
  })
})

describe('uploadTrack', () => {
  test('rejects a 31 MB file before any network call', async () => {
    const fetchImpl = vi.fn()
    await expect(uploadTrack({ serverUrl: 'http://s', code: 'ABC234', deviceId: 'd', file: file('a.mp3', 'audio/mpeg', 31 * 1024 * 1024), fetchImpl }))
      .rejects.toThrow(/30 MB/)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  test('rejects a text file before any network call', async () => {
    const fetchImpl = vi.fn()
    await expect(uploadTrack({ serverUrl: 'http://s', code: 'ABC234', deviceId: 'd', file: file('notes.txt', 'text/plain', 10), fetchImpl }))
      .rejects.toBeInstanceOf(UploadError)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  test('infers an audio type from the extension when the browser gives none', async () => {
    const calls: Array<{ url: string; body: unknown }> = []
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null })
      if (url.endsWith('/uploads')) return new Response(JSON.stringify({ trackId: 't1', uploadUrl: 'http://bucket/x', method: 'PUT', headers: { 'content-type': 'audio/flac' } }))
      return new Response(JSON.stringify({ track: { id: 't1', title: 'song', url: 'u', addedBy: 'm', sizeBytes: 10 } }))
    }) as unknown as typeof fetch
    const put = vi.fn(async () => {})
    const track = await uploadTrack({ serverUrl: 'http://s', code: 'ABC234', deviceId: 'd', file: file('song.flac', '', 10), fetchImpl, put, durationOf: async () => 61 })
    expect(calls[0]!.body).toMatchObject({ contentType: 'audio/flac', sizeBytes: 10, fileName: 'song.flac' })
    expect(put).toHaveBeenCalledWith('http://bucket/x', expect.any(File), { 'content-type': 'audio/flac' }, undefined)
    expect(calls[1]!.url).toBe('http://s/rooms/ABC234/uploads/t1/complete')
    expect(calls[1]!.body).toEqual({ deviceId: 'd', title: 'song', durationSec: 61 })
    expect(track.id).toBe('t1')
  })

  test('surfaces the server rejection message', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ code: 'FORBIDDEN', message: 'Only the host can add songs right now' }), { status: 403 })) as unknown as typeof fetch
    await expect(uploadTrack({ serverUrl: 'http://s', code: 'ABC234', deviceId: 'd', file: file('a.mp3', 'audio/mpeg', 10), fetchImpl }))
      .rejects.toThrow('Only the host can add songs right now')
  })
})
