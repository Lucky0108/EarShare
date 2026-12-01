import { spawn } from 'node:child_process'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { MAX_IMPORT_SECONDS, type MediaLink } from '@earshare/core'
import { ImportError, classifyYtDlpError } from './errors'

export interface Probe {
  title: string
  durationSec: number
}

export interface FetchedAudio {
  path: string
  contentType: 'audio/mp4'
  sizeBytes: number
}

/** Gets audio for a video id. The server only depends on this, so another source can replace yt-dlp later. */
export interface AudioFetcher {
  probe(link: MediaLink, signal: AbortSignal): Promise<Probe>
  download(link: MediaLink, destDir: string, signal: AbortSignal): Promise<FetchedAudio>
}

export interface YtDlpOptions {
  ytdlpPath: string
  ffmpegPath: string
  cookiesFile?: string
  proxy?: string
}

interface RunResult {
  code: number | null
  stdout: string
  stderr: string
}

/**
 * Runs a program without a shell, in its own process group. Aborting kills the whole group
 * (yt-dlp's one-file build runs a second process, and it starts node itself) and rejects at once,
 * without waiting for pipes that a stray process might still hold open.
 */
function run(cmd: string, args: string[], signal: AbortSignal): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new ImportError('failed', 'aborted before start'))
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      fn()
    }
    const killGroup = () => {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
    }
    const onAbort = () => {
      killGroup()
      child.stdout.destroy()
      child.stderr.destroy()
      finish(() => reject(new ImportError('failed', `${cmd} timed out or was cancelled`)))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-8000)))
    child.on('error', (err) => finish(() => reject(new ImportError('failed', `${cmd}: ${err.message}`))))
    child.on('close', (code) => finish(() => resolve({ code, stdout, stderr })))
  })
}

export const CHECK_TIMEOUT_MS = 10_000

/** True when the program starts and exits successfully within the time limit. */
export async function checkBinary(path: string, args: string[], timeoutMs = CHECK_TIMEOUT_MS): Promise<boolean> {
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), timeoutMs)
  try {
    return (await run(path, args, ac.signal)).code === 0
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export class YtDlpFetcher implements AudioFetcher {
  constructor(private readonly opts: YtDlpOptions) {}

  private baseArgs(): string[] {
    const args = ['--no-playlist', '--no-warnings', '--js-runtimes', 'node']
    if (this.opts.cookiesFile) args.push('--cookies', this.opts.cookiesFile)
    if (this.opts.proxy) args.push('--proxy', this.opts.proxy)
    return args
  }

  private async ytdlp(args: string[], signal: AbortSignal): Promise<string> {
    const res = await run(this.opts.ytdlpPath, args, signal)
    if (res.code !== 0) throw new ImportError(classifyYtDlpError(res.stderr), res.stderr.trim())
    return res.stdout
  }

  async probe(link: MediaLink, signal: AbortSignal): Promise<Probe> {
    const out = await this.ytdlp(['-J', ...this.baseArgs(), link.url], signal)
    let info: {
      _type?: unknown; title?: unknown; duration?: unknown; live_status?: unknown; is_live?: unknown
      formats?: Array<{ format_id?: unknown; format_note?: unknown }>
    }
    try {
      info = JSON.parse(out)
    } catch {
      throw new ImportError('failed', 'yt-dlp printed invalid JSON')
    }
    if (info._type === 'playlist') throw new ImportError('playlist')
    // SoundCloud Go+ songs only offer a 30-second preview to people who aren't subscribed.
    const formats = Array.isArray(info.formats) ? info.formats : []
    if (formats.length && formats.every((f) => /preview/i.test(`${f.format_id ?? ''} ${f.format_note ?? ''}`))) throw new ImportError('preview')
    if (info.is_live === true || info.live_status === 'is_live' || info.live_status === 'is_upcoming') throw new ImportError('live')
    const durationSec = typeof info.duration === 'number' ? info.duration : 0
    if (durationSec > MAX_IMPORT_SECONDS) throw new ImportError('too_long', `duration ${durationSec}s`)
    const title = typeof info.title === 'string' && info.title.trim() ? info.title.trim().slice(0, 200) : 'Untitled'
    return { title, durationSec }
  }

  async download(link: MediaLink, destDir: string, signal: AbortSignal): Promise<FetchedAudio> {
    const log = await this.ytdlp([
      // Never pick a 30-second preview, even when the full streams are protected and skipped.
      '-f', 'bestaudio[ext=m4a][format_id!*=preview]/bestaudio[format_id!*=preview]', '--max-filesize', '30M', '--no-part',
      // yt-dlp turns ffmpeg off when given a bare name it can't find on disk, so pass real paths only.
      ...(/[/\\]/.test(this.opts.ffmpegPath) ? ['--ffmpeg-location', this.opts.ffmpegPath] : []),
      '-o', join(destDir, 'source.%(ext)s'), ...this.baseArgs(), link.url,
    ], signal)
    const source = (await readdir(destDir)).find((f) => f.startsWith('source.'))
    // Over --max-filesize, yt-dlp skips the file, says so on stdout and still exits 0.
    if (!source && /max-filesize/i.test(log)) throw new ImportError('too_long', 'over max-filesize')
    if (!source) throw new ImportError('failed', 'yt-dlp produced no file')
    const out = join(destDir, 'audio.m4a')
    const codec = source.endsWith('.m4a') ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '160k']
    const res = await run(this.opts.ffmpegPath, [
      '-y', '-hide_banner', '-loglevel', 'error', '-threads', '1', '-i', join(destDir, source), '-vn', ...codec, '-movflags', '+faststart', out,
    ], signal)
    if (res.code !== 0) throw new ImportError('failed', `ffmpeg: ${res.stderr.trim()}`)
    return { path: out, contentType: 'audio/mp4', sizeBytes: (await stat(out)).size }
  }
}
