import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { chmod, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ImportError, classifyYtDlpError, importErrorMessage } from '../src/imports/errors'
import { parseMediaLink } from '@earshare/core'
import { YtDlpFetcher, checkBinary } from '../src/imports/fetcher'

const FIX = join(import.meta.dirname, 'fixtures')
const ytdlpPath = join(FIX, 'fake-yt-dlp.mjs')
const ffmpegPath = join(FIX, 'fake-ffmpeg.mjs')
const ID = parseMediaLink('https://youtu.be/dQw4w9WgXcQ')!
const SC = parseMediaLink('https://soundcloud.com/odesza/a-moment-apart')!

describe('classifyYtDlpError', () => {
  test.each([
    ['ERROR: [youtube] x: Sign in to confirm you’re not a bot', 'blocked'],
    ['ERROR: unable to download: HTTP Error 429: Too Many Requests', 'blocked'],
    ['ERROR: HTTP Error 403: Forbidden', 'blocked'],
    ['ERROR: [youtube] x: Sign in to confirm your age', 'sign_in'],
    ['ERROR: This video is available to this channel\'s members-only', 'sign_in'],
    ['ERROR: [youtube] x: Private video', 'unavailable'],
    ['ERROR: [youtube] x: Video unavailable', 'unavailable'],
    ['ERROR: The uploader has not made this video available in your country', 'unavailable'],
    ['File is larger than max-filesize (40000000 bytes > 31457280 bytes). Aborting.', 'too_long'],
    ['ERROR: [soundcloud] x: Unable to download JSON metadata: HTTP Error 404: Not Found', 'unavailable'],
    ['ERROR: [soundcloud] x: This track is not available from your location', 'unavailable'],
    ['ERROR: something odd', 'failed'],
  ])('%s → %s', (stderr, kind) => {
    expect(classifyYtDlpError(stderr)).toBe(kind)
  })
})

test('importErrorMessage has the agreed copy', () => {
  expect(importErrorMessage('blocked')).toBe('YouTube is blocking the server right now. Try again later.')
  expect(importErrorMessage('blocked', 'soundcloud')).toBe('SoundCloud is blocking the server right now. Try again later.')
  expect(importErrorMessage('preview')).toBe("SoundCloud only shares a 30-second preview of that song, so it can't be added.")
  expect(importErrorMessage('playlist')).toBe("That's a playlist. Paste a link to a single song.")
  expect(importErrorMessage('bad_link')).toBe("That doesn't look like a YouTube or SoundCloud link.")
  expect(importErrorMessage('unavailable')).toBe("That song isn't available.")
  expect(importErrorMessage('sign_in')).toBe("That song needs a sign-in, so it can't be added.")
  expect(importErrorMessage('too_long')).toBe("That's too long. Songs can be up to 20 minutes.")
})

describe('YtDlpFetcher', () => {
  let dir: string
  let log: string
  const env = process.env
  beforeAll(async () => {
    await chmod(ytdlpPath, 0o755)
    await chmod(ffmpegPath, 0o755)
  })
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'earshare-fetch-'))
    log = join(dir, 'argv.log')
    process.env = { ...env, FAKE_YTDLP_LOG: log, FAKE_YTDLP_MODE: 'ok' }
  })
  afterEach(async () => {
    process.env = env
    await rm(dir, { recursive: true, force: true })
  })
  const calls = async () => (await readFile(log, 'utf8')).trim().split('\n').map((l) => JSON.parse(l) as string[])
  const signal = () => new AbortController().signal
  const mode = (m: string) => { process.env.FAKE_YTDLP_MODE = m }

  test('probe returns title and duration and passes safe arguments', async () => {
    const f = new YtDlpFetcher({ ytdlpPath, ffmpegPath })
    expect(await f.probe(ID, signal())).toEqual({ title: 'Test Song', durationSec: 61 })
    const [argv] = await calls()
    expect(argv).toEqual(expect.arrayContaining(['-J', '--no-playlist', '--js-runtimes', 'node']))
    expect(argv!.at(-1)).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  })

  test('cookies and proxy are passed through', async () => {
    const f = new YtDlpFetcher({ ytdlpPath, ffmpegPath, cookiesFile: '/tmp/c.txt', proxy: 'http://p:1' })
    await f.probe(ID, signal())
    const [argv] = await calls()
    expect(argv!.join(' ')).toContain('--cookies /tmp/c.txt')
    expect(argv!.join(' ')).toContain('--proxy http://p:1')
  })

  test.each([['live', 'live'], ['long', 'too_long'], ['bot', 'blocked'], ['age', 'sign_in'], ['gone', 'unavailable']])(
    'probe in %s mode fails with %s', async (m, kind) => {
      mode(m)
      const err = await new YtDlpFetcher({ ytdlpPath, ffmpegPath }).probe(ID, signal()).catch((e) => e)
      expect(err).toBeInstanceOf(ImportError)
      expect((err as ImportError).kind).toBe(kind)
    })

  test('a SoundCloud track is probed by its rebuilt URL', async () => {
    expect(await new YtDlpFetcher({ ytdlpPath, ffmpegPath }).probe(SC, signal())).toEqual({ title: 'Test Song', durationSec: 61 })
    const [argv] = await calls()
    expect(argv!.at(-1)).toBe('https://soundcloud.com/odesza/a-moment-apart')
  })

  test.each([['preview', 'preview'], ['playlist', 'playlist']])('probe in %s mode fails with %s', async (m, kind) => {
    mode(m)
    const err = await new YtDlpFetcher({ ytdlpPath, ffmpegPath }).probe(SC, signal()).catch((e) => e)
    expect((err as ImportError).kind).toBe(kind)
  })

  test('download produces an m4a in the destination folder', async () => {
    const out = await new YtDlpFetcher({ ytdlpPath, ffmpegPath }).download(ID, dir, signal())
    expect(out.path.startsWith(dir)).toBe(true)
    expect(out.path.endsWith('.m4a')).toBe(true)
    expect(out).toMatchObject({ contentType: 'audio/mp4', sizeBytes: 2048 })
    const [argv] = await calls()
    expect(argv).toEqual(expect.arrayContaining(['-f', 'bestaudio[ext=m4a][format_id!*=preview]/bestaudio[format_id!*=preview]', '--max-filesize', '30M']))
    // A bare program name would make yt-dlp switch ffmpeg off, so only a real path is passed on.
    expect(argv!.join(' ')).toContain(`--ffmpeg-location ${ffmpegPath}`)
  })

  test('a bare ffmpeg name is not passed to yt-dlp', async () => {
    const fake = new YtDlpFetcher({ ytdlpPath, ffmpegPath: 'ffmpeg' })
    await fake.download(ID, dir, signal()).catch(() => {})
    const [argv] = await calls()
    expect(argv).not.toContain('--ffmpeg-location')
  })

  test('an aborted hanging process fails quickly', async () => {
    mode('hang')
    const ac = new AbortController()
    const started = Date.now()
    const p = new YtDlpFetcher({ ytdlpPath, ffmpegPath }).probe(ID, ac.signal).catch((e) => e)
    setTimeout(() => ac.abort(), 100)
    const err = await p
    expect((err as ImportError).kind).toBe('failed')
    expect(Date.now() - started).toBeLessThan(1000)
  })
})

describe('YtDlpFetcher process handling', () => {
  const env = process.env
  let dir: string
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'earshare-fetch-')) })
  afterEach(async () => { process.env = env; await rm(dir, { recursive: true, force: true }) })

  test('aborting kills helper processes that hold the output open', async () => {
    const pidFile = join(dir, 'pid')
    process.env = { ...env, FAKE_YTDLP_MODE: 'hang-child', FAKE_YTDLP_PIDFILE: pidFile }
    const ac = new AbortController()
    const p = new YtDlpFetcher({ ytdlpPath, ffmpegPath }).probe(ID, ac.signal).catch((e) => e)
    let pid = 0
    for (let i = 0; i < 100 && !pid; i++) {
      await new Promise((r) => setTimeout(r, 20))
      pid = Number(await readFile(pidFile, 'utf8').catch(() => '0'))
    }
    const started = Date.now()
    ac.abort()
    const err = await p
    expect((err as ImportError).kind).toBe('failed')
    expect(Date.now() - started).toBeLessThan(1000)
    await new Promise((r) => setTimeout(r, 100))
    // Dead means gone, or a zombie waiting for a container init that never reaps it.
    const state = await readFile(`/proc/${pid}/status`, 'utf8').then((t) => /State:\s+(\w)/.exec(t)?.[1]).catch(() => 'gone')
    expect(['gone', 'Z']).toContain(state)
  })

  test('a file over the size limit is reported as too long', async () => {
    process.env = { ...env, FAKE_YTDLP_MODE: 'max-filesize' }
    const err = await new YtDlpFetcher({ ytdlpPath, ffmpegPath }).download(ID, dir, new AbortController().signal).catch((e) => e)
    expect((err as ImportError).kind).toBe('too_long')
  })
})

test('checkBinary gives up on a program that never answers', async () => {
  const env = process.env
  process.env = { ...env, FAKE_YTDLP_MODE: 'hang' }
  try {
    const started = Date.now()
    expect(await checkBinary(ytdlpPath, ['-J'], 300)).toBe(false)
    expect(Date.now() - started).toBeLessThan(1500)
  } finally {
    process.env = env
  }
})

test('checkBinary is false for a missing program and true for a working one', async () => {
  expect(await checkBinary('/nonexistent/yt-dlp', ['--version'])).toBe(false)
  await chmod(ytdlpPath, 0o755)
  expect(await checkBinary(ytdlpPath, ['--version'])).toBe(true)
})
