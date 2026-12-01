import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MAX_IMPORT_SECONDS, MAX_UPLOAD_BYTES, parseMediaLink, type ImportEntry, type MediaLink, type Track } from '@earshare/core'
import type { RoomManager } from '../rooms/manager'
import { trackKey, type Storage } from '../storage'
import { ImportError, importErrorMessage } from './errors'
import type { AudioFetcher } from './fetcher'
import { resolveShortLink } from './shortlink'

export const ROOM_IMPORT_LIMIT = 3
export const MEMBER_IMPORT_LIMIT = 2
export const PROBE_TIMEOUT_MS = 30_000
export const DOWNLOAD_TIMEOUT_MS = 3 * 60_000
export const FAILED_IMPORT_TTL_MS = 60_000

export const ROOM_LIMIT_MESSAGE = `This room already has ${ROOM_IMPORT_LIMIT} songs being fetched. Wait for one to finish.`
export const MEMBER_LIMIT_MESSAGE = `You already have ${MEMBER_IMPORT_LIMIT} songs being fetched. Wait for one to finish.`

interface Options {
  now?: () => number
  probeTimeoutMs?: number
  downloadTimeoutMs?: number
  failedTtlMs?: number
  tmpRoot?: string
  log?: (msg: string) => void
  /** Expands short share links; injectable for tests. */
  resolveLink?: (link: MediaLink, signal: AbortSignal) => Promise<MediaLink>
}

interface Job {
  code: string
  link: MediaLink
  entry: ImportEntry
  controller: AbortController
}

const rssMb = () => Math.round(process.memoryUsage().rss / 1024 / 1024)

/** Turns pasted links into queued tracks, one fetch at a time for the whole server. */
export class ImportService {
  private waiting: Job[] = []
  private running: Job | null = null
  private failedTimers = new Map<string, NodeJS.Timeout>()
  private idleWaiters: Array<() => void> = []
  private readonly now: () => number
  private readonly probeTimeoutMs: number
  private readonly downloadTimeoutMs: number
  private readonly failedTtlMs: number
  private readonly tmpRoot: string
  private readonly log: (msg: string) => void
  private readonly resolveLink: (link: MediaLink, signal: AbortSignal) => Promise<MediaLink>

  constructor(
    private readonly manager: RoomManager,
    private readonly storage: Storage,
    private readonly fetcher: AudioFetcher,
    opts: Options = {},
  ) {
    this.now = opts.now ?? Date.now
    this.probeTimeoutMs = opts.probeTimeoutMs ?? PROBE_TIMEOUT_MS
    this.downloadTimeoutMs = opts.downloadTimeoutMs ?? DOWNLOAD_TIMEOUT_MS
    this.failedTtlMs = opts.failedTtlMs ?? FAILED_IMPORT_TTL_MS
    this.tmpRoot = opts.tmpRoot ?? tmpdir()
    this.log = opts.log ?? ((msg) => console.log(msg))
    this.resolveLink = opts.resolveLink ?? ((link, signal) => resolveShortLink(link, signal))
    manager.onExpire((code) => this.cancelRoom(code))
  }

  /** Queues a link. Returns null when accepted, or the reason it was refused. */
  start(code: string, memberId: string, url: string): string | null {
    const state = this.manager.get(code)
    if (!state) return importErrorMessage('failed')
    const link = parseMediaLink(url)
    if (!link) return importErrorMessage('bad_link')
    const pending = state.imports.filter((i) => i.status !== 'failed')
    if (pending.filter((i) => i.addedBy === memberId).length >= MEMBER_IMPORT_LIMIT) return MEMBER_LIMIT_MESSAGE
    if (pending.length >= ROOM_IMPORT_LIMIT) return ROOM_LIMIT_MESSAGE

    const entry: ImportEntry = {
      id: randomUUID(), source: link.source, mediaId: link.id, title: null, addedBy: memberId, status: 'waiting', error: null, startedAt: this.now(),
    }
    this.manager.apply(code, { type: 'importAdded', entry })
    this.waiting.push({ code, link, entry, controller: new AbortController() })
    this.pump()
    return null
  }

  /** Clears a failed entry; allowed for whoever added it and for the host. */
  dismiss(code: string, memberId: string, id: string): void {
    const state = this.manager.get(code)
    const entry = state?.imports.find((i) => i.id === id)
    if (!state || !entry || entry.status !== 'failed') return
    if (entry.addedBy !== memberId && state.hostId !== memberId) return
    this.removeEntry(code, id)
  }

  /** Resolves once nothing is waiting or running. */
  idle(): Promise<void> {
    if (!this.running && !this.waiting.length) return Promise.resolve()
    return new Promise((resolve) => this.idleWaiters.push(resolve))
  }

  private pump() {
    if (this.running) return
    const job = this.waiting.shift()
    if (!job) {
      for (const resolve of this.idleWaiters.splice(0)) resolve()
      return
    }
    this.running = job
    void this.process(job).finally(() => {
      this.running = null
      this.pump()
    })
  }

  private cancelRoom(code: string) {
    this.waiting = this.waiting.filter((j) => j.code !== code)
    if (this.running?.code === code) this.running.controller.abort()
    for (const [id, timer] of this.failedTimers) {
      if (id.startsWith(`${code}:`)) {
        clearTimeout(timer)
        this.failedTimers.delete(id)
      }
    }
    if (!this.running) this.pump()
  }

  /** True while the room still exists and still shows this entry (a room code can be reused later). */
  private alive(job: Job): boolean {
    return !!this.manager.get(job.code)?.imports.some((i) => i.id === job.entry.id)
  }

  private update(job: Job, patch: Partial<Pick<ImportEntry, 'status' | 'title' | 'error'>>) {
    if (this.alive(job)) this.manager.apply(job.code, { type: 'importUpdated', id: job.entry.id, patch })
  }

  private removeEntry(code: string, id: string) {
    const key = `${code}:${id}`
    clearTimeout(this.failedTimers.get(key))
    this.failedTimers.delete(key)
    if (this.manager.get(code)?.imports.some((i) => i.id === id)) this.manager.apply(code, { type: 'importRemoved', id })
  }

  /** Aborts the job after `ms`, and gives up waiting even if the fetcher ignores the abort. */
  private withTimeout<T>(job: Job, ms: number, work: () => Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        job.controller.abort()
        reject(new ImportError('failed', `timed out after ${ms} ms`))
      }, ms)
    })
    return Promise.race([work(), timeout]).finally(() => clearTimeout(timer))
  }

  private async process(job: Job) {
    const { code, entry } = job
    if (!this.alive(job)) return
    this.update(job, { status: 'fetching' })
    this.log(`import ${job.link.url} started (rss ${rssMb()} MB)`)
    let dir: string | undefined
    try {
      const link = await this.withTimeout(job, this.probeTimeoutMs, () => this.resolveLink(job.link, job.controller.signal))
      const probe = await this.withTimeout(job, this.probeTimeoutMs, () => this.fetcher.probe(link, job.controller.signal))
      if (probe.durationSec > MAX_IMPORT_SECONDS) throw new ImportError('too_long', `duration ${probe.durationSec}s`)
      this.update(job, { title: probe.title })
      dir = await mkdtemp(join(this.tmpRoot, 'earshare-import-'))
      const destDir = dir
      const audio = await this.withTimeout(job, this.downloadTimeoutMs, () => this.fetcher.download(link, destDir, job.controller.signal))
      if (audio.sizeBytes > MAX_UPLOAD_BYTES) throw new ImportError('too_long', `${audio.sizeBytes} bytes`)
      if (!this.alive(job)) return

      const trackId = randomUUID()
      const key = trackKey(code, trackId)
      const { sizeBytes } = await this.storage.putFile(key, audio.path, audio.contentType)
      if (!this.alive(job)) {
        await this.storage.deletePrefix(key)
        return
      }
      const track: Track = {
        id: trackId, title: probe.title, url: await this.storage.publicUrl(key),
        durationSec: probe.durationSec || undefined, addedBy: entry.addedBy, sizeBytes,
      }
      this.manager.apply(code, { type: 'importRemoved', id: entry.id })
      this.manager.apply(code, { type: 'trackAdded', track })
      this.log(`import ${job.link.url} done, ${sizeBytes} bytes (rss ${rssMb()} MB)`)
    } catch (err) {
      const kind = err instanceof ImportError ? err.kind : 'failed'
      const detail = err instanceof ImportError ? err.detail : String(err)
      this.log(`import ${job.link.url} failed: ${kind} ${detail} (rss ${rssMb()} MB)`)
      if (!this.alive(job)) return
      this.update(job, { status: 'failed', error: importErrorMessage(kind, job.link.source) })
      const key = `${code}:${entry.id}`
      this.failedTimers.set(key, setTimeout(() => this.removeEntry(code, entry.id), this.failedTtlMs))
    } finally {
      if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {})
    }
  }
}
