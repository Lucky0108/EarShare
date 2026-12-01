import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ImportService } from '../src/imports/service'
import { ImportError } from '../src/imports/errors'
import type { MediaLink } from '@earshare/core'
import type { AudioFetcher, FetchedAudio, Probe } from '../src/imports/fetcher'
import { RoomManager } from '../src/rooms/manager'
import { LocalStorage } from '../src/storage/local'

const LINK = 'https://youtu.be/dQw4w9WgXcQ'

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

/** A fetcher whose every call waits until the test settles it. */
class FakeFetcher implements AudioFetcher {
  probes: Array<{ link: MediaLink; signal: AbortSignal; d: ReturnType<typeof deferred<Probe>> }> = []
  downloads: Array<{ destDir: string; signal: AbortSignal; d: ReturnType<typeof deferred<void>> }> = []
  probe(link: MediaLink, signal: AbortSignal) {
    const d = deferred<Probe>()
    signal.addEventListener('abort', () => d.reject(new ImportError('failed', 'aborted')))
    this.probes.push({ link, signal, d })
    return d.promise
  }
  async download(_link: MediaLink, destDir: string, signal: AbortSignal): Promise<FetchedAudio> {
    const d = deferred<void>()
    signal.addEventListener('abort', () => d.reject(new ImportError('failed', 'aborted')))
    this.downloads.push({ destDir, signal, d })
    await d.promise
    const path = join(destDir, 'audio.m4a')
    await writeFile(path, Buffer.alloc(500))
    return { path, contentType: 'audio/mp4', sizeBytes: 500 }
  }
}

const tick = () => new Promise((r) => setImmediate(r))
/** Waits (up to 3 s of real time) for real file-system work to let a condition become true. */
async function until(cond: () => boolean) {
  const deadline = Date.now() + 3000
  while (!cond() && Date.now() < deadline) await tick()
  if (!cond()) throw new Error('condition never became true')
}

describe('ImportService', () => {
  let root: string
  let tmpRoot: string
  let storage: LocalStorage
  let manager: RoomManager
  let fetcher: FakeFetcher
  let service: ImportService

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'earshare-store-'))
    tmpRoot = await mkdtemp(join(tmpdir(), 'earshare-tmp-'))
    storage = new LocalStorage(root, 'http://localhost:8080')
    manager = new RoomManager(storage)
    fetcher = new FakeFetcher()
    service = new ImportService(manager, storage, fetcher, { tmpRoot, log: () => {} })
  })
  afterEach(async () => {
    vi.useRealTimers()
    manager.dispose()
    await rm(root, { recursive: true, force: true })
    await rm(tmpRoot, { recursive: true, force: true })
  })

  function room() {
    const { member, state } = manager.create('dev-host', 'Host')
    return { code: state.code, host: member.id }
  }
  const join2 = (code: string, dev: string) => manager.connect(code, dev, dev)!.member.id
  const imports = (code: string) => manager.get(code)!.imports

  test('a link goes waiting → fetching → a queued track', async () => {
    const { code, host } = room()
    expect(service.start(code, host, LINK)).toBeNull()
    expect(imports(code)).toMatchObject([{ status: expect.stringMatching(/waiting|fetching/), addedBy: host, source: 'youtube', mediaId: 'dQw4w9WgXcQ' }])
    await until(() => fetcher.probes.length === 1)
    expect(imports(code)[0]).toMatchObject({ status: 'fetching', title: null })
    fetcher.probes[0]!.d.resolve({ title: 'Test Song', durationSec: 61 })
    await until(() => fetcher.downloads.length === 1)
    expect(imports(code)[0]).toMatchObject({ status: 'fetching', title: 'Test Song' })
    fetcher.downloads[0]!.d.resolve()
    await service.idle()
    expect(imports(code)).toEqual([])
    const [track] = manager.get(code)!.queue
    expect(track).toMatchObject({ title: 'Test Song', durationSec: 61, addedBy: host, sizeBytes: 500 })
    expect(track!.url).toContain(`/files/rooms/${code}/${track!.id}`)
    expect(await storage.stat(`rooms/${code}/${track!.id}`)).toEqual({ sizeBytes: 500 })
  })

  test('a SoundCloud short link is resolved before fetching', async () => {
    const resolved: MediaLink = { source: 'soundcloud', id: 'odesza/a-moment-apart', url: 'https://soundcloud.com/odesza/a-moment-apart', short: false }
    const seen: string[] = []
    const s = new ImportService(manager, storage, fetcher, {
      tmpRoot, log: () => {}, resolveLink: async (link) => { seen.push(link.url); return resolved },
    })
    const { code, host } = room()
    expect(s.start(code, host, 'https://on.soundcloud.com/AbC12')).toBeNull()
    expect(imports(code)[0]).toMatchObject({ source: 'soundcloud', mediaId: 'AbC12' })
    await until(() => fetcher.probes.length === 1)
    expect(seen).toEqual(['https://on.soundcloud.com/AbC12'])
    expect(fetcher.probes[0]!.link).toEqual(resolved)
  })

  test('a bad link is refused without adding anything', () => {
    const { code, host } = room()
    expect(service.start(code, host, 'hello')).toBe("That doesn't look like a YouTube or SoundCloud link.")
    expect(imports(code)).toEqual([])
  })

  test('only one fetch runs at a time across rooms', async () => {
    const a = room()
    const b = room()
    service.start(a.code, a.host, LINK)
    service.start(b.code, b.host, LINK)
    await until(() => fetcher.probes.length === 1)
    await tick()
    expect(fetcher.probes).toHaveLength(1)
    expect(imports(b.code)[0]!.status).toBe('waiting')
    fetcher.probes[0]!.d.reject(new ImportError('unavailable'))
    await until(() => fetcher.probes.length === 2)
  })

  test('room and member limits, not counting failed entries', async () => {
    const { code, host } = room()
    const guest = join2(code, 'dev-g')
    expect(service.start(code, host, LINK)).toBeNull()
    expect(service.start(code, host, LINK)).toBeNull()
    expect(service.start(code, host, LINK)).toBe('You already have 2 songs being fetched. Wait for one to finish.')
    expect(service.start(code, guest, LINK)).toBeNull()
    expect(service.start(code, guest, LINK)).toBe('This room already has 3 songs being fetched. Wait for one to finish.')
    await until(() => fetcher.probes.length === 1)
    fetcher.probes[0]!.d.reject(new ImportError('unavailable'))
    await until(() => imports(code)[0]!.status === 'failed')
    expect(service.start(code, guest, LINK)).toBeNull()
  })

  test('a failure shows its reason and clears itself after a minute', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { code, host } = room()
    service.start(code, host, LINK)
    await until(() => fetcher.probes.length === 1)
    fetcher.probes[0]!.d.reject(new ImportError('blocked'))
    await until(() => imports(code)[0]?.status === 'failed')
    expect(imports(code)[0]!.error).toBe('YouTube is blocking the server right now. Try again later.')
    vi.advanceTimersByTime(60_000)
    expect(imports(code)).toEqual([])
  })

  test('a too-long video fails without downloading', async () => {
    const { code, host } = room()
    service.start(code, host, LINK)
    await until(() => fetcher.probes.length === 1)
    fetcher.probes[0]!.d.resolve({ title: 'Mix', durationSec: 1500 })
    await service.idle()
    expect(imports(code)[0]).toMatchObject({ status: 'failed', error: "That's too long. Songs can be up to 20 minutes." })
    expect(fetcher.downloads).toHaveLength(0)
  })

  test('only the adder or the host can dismiss, and only failed entries', async () => {
    const { code, host } = room()
    const guest = join2(code, 'dev-g')
    const other = join2(code, 'dev-o')
    service.start(code, guest, LINK)
    await until(() => fetcher.probes.length === 1)
    const id = imports(code)[0]!.id
    service.dismiss(code, guest, id)
    expect(imports(code)).toHaveLength(1) // still fetching
    fetcher.probes[0]!.d.reject(new ImportError('unavailable'))
    await until(() => imports(code)[0]?.status === 'failed')
    service.dismiss(code, other, id)
    expect(imports(code)).toHaveLength(1)
    service.dismiss(code, host, id)
    expect(imports(code)).toEqual([])
  })

  test('a room that expires mid-fetch leaves no files and drops its waiting jobs', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { code, host } = room()
    service.start(code, host, LINK)
    service.start(code, host, LINK)
    await until(() => fetcher.probes.length === 1)
    fetcher.probes[0]!.d.resolve({ title: 'Song', durationSec: 60 })
    await until(() => fetcher.downloads.length === 1)
    manager.disconnect(code, host)
    vi.advanceTimersByTime(15_000 + 10 * 60_000 + 1)
    expect(manager.get(code)).toBeUndefined()
    await service.idle()
    expect(fetcher.probes).toHaveLength(1)
    expect(await readdir(join(root, 'rooms')).catch(() => [])).toEqual([])
    expect(await readdir(tmpRoot)).toEqual([])
  })

  test('a probe that never answers times out and the next job starts', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { code, host } = room()
    service.start(code, host, LINK)
    service.start(code, host, LINK)
    await until(() => fetcher.probes.length === 1)
    vi.advanceTimersByTime(30_000)
    expect(fetcher.probes[0]!.signal.aborted).toBe(true)
    await until(() => fetcher.probes.length === 2)
    expect(imports(code)[0]).toMatchObject({ status: 'failed', error: "Couldn't fetch that song. Try again." })
  })

  test('a fetcher that ignores cancellation still cannot hold up the queue', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let probes = 0
    const stubborn: AudioFetcher = {
      probe: () => { probes++; return new Promise<Probe>(() => {}) },
      download: () => new Promise<FetchedAudio>(() => {}),
    }
    const s = new ImportService(manager, storage, stubborn, { tmpRoot, log: () => {} })
    const { code, host } = room()
    s.start(code, host, LINK)
    s.start(code, host, LINK)
    await until(() => probes === 1)
    vi.advanceTimersByTime(30_000)
    await until(() => probes === 2)
    expect(imports(code)[0]).toMatchObject({ status: 'failed', error: "Couldn't fetch that song. Try again." })
  })

  test('temp folders are removed after success and after failure', async () => {
    const { code, host } = room()
    service.start(code, host, LINK)
    await until(() => fetcher.probes.length === 1)
    fetcher.probes[0]!.d.resolve({ title: 'Song', durationSec: 60 })
    await until(() => fetcher.downloads.length === 1)
    fetcher.downloads[0]!.d.resolve()
    await service.idle()
    service.start(code, host, LINK)
    await until(() => fetcher.probes.length === 2)
    fetcher.probes[1]!.d.reject(new Error('boom'))
    await service.idle()
    expect(await readdir(tmpRoot)).toEqual([])
    expect(imports(code)[0]!.error).toBe("Couldn't fetch that song. Try again.")
  })
})
