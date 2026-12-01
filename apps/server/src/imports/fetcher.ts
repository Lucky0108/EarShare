import { spawn } from 'node:child_process'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { MAX_IMPORT_SECONDS, canonicalVideoUrl } from '@musync/core'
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
  probe(videoId: string, signal: AbortSignal): Promise<Probe>
  download(videoId: string, destDir: string, signal: AbortSignal): Promise<FetchedAudio>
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

/** Runs a program without a shell; aborting kills it and rejects with a generic failure. */
function run(cmd: string, args: string[], signal: AbortSignal): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new ImportError('failed', 'aborted before start'))
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d))
    child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-8000)))
    const onAbort = () => child.kill('SIGKILL')
    signal.addEventListener('abort', onAbort, { once: true })
    child.on('error', (err) => {
      signal.removeEventListener('abort', onAbort)
      reject(new ImportError('failed', `${cmd}: ${err.message}`))
    })
    child.on('close', (code) => {
      signal.removeEventListener('abort', onAbort)
      if (signal.aborted) return reject(new ImportError('failed', `${cmd} timed out or was cancelled`))
      resolve({ code, stdout, stderr })
    })
  })
}

/** True when the program starts and exits successfully. */
export async function checkBinary(path: string, args: string[]): Promise<boolean> {
  try {
    return (await run(path, args, new AbortController().signal)).code === 0
  } catch {
    return false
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

  async probe(videoId: string, signal: AbortSignal): Promise<Probe> {
    const out = await this.ytdlp(['-J', ...this.baseArgs(), canonicalVideoUrl(videoId)], signal)
    let info: { title?: unknown; duration?: unknown; live_status?: unknown; is_live?: unknown }
    try {
      info = JSON.parse(out)
    } catch {
      throw new ImportError('failed', 'yt-dlp printed invalid JSON')
    }
    if (info.is_live === true || info.live_status === 'is_live' || info.live_status === 'is_upcoming') throw new ImportError('live')
    const durationSec = typeof info.duration === 'number' ? info.duration : 0
    if (durationSec > MAX_IMPORT_SECONDS) throw new ImportError('too_long', `duration ${durationSec}s`)
    const title = typeof info.title === 'string' && info.title.trim() ? info.title.trim().slice(0, 200) : 'Untitled'
    return { title, durationSec }
  }

  async download(videoId: string, destDir: string, signal: AbortSignal): Promise<FetchedAudio> {
    await this.ytdlp([
      '-f', 'bestaudio[ext=m4a]/bestaudio', '--max-filesize', '30M', '--no-part',
      '-o', join(destDir, 'source.%(ext)s'), ...this.baseArgs(), canonicalVideoUrl(videoId),
    ], signal)
    const source = (await readdir(destDir)).find((f) => f.startsWith('source.'))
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
