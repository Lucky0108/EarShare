import { describe, expect, test } from 'vitest'
import { parseMediaLink } from '@earshare/core'
import { ImportError } from '../src/imports/errors'
import { resolveShortLink } from '../src/imports/shortlink'

const SHORT = parseMediaLink('https://on.soundcloud.com/AbC12')!
const signal = () => new AbortController().signal
const redirect = (location: string) => (async () => new Response(null, { status: 302, headers: { location } })) as unknown as typeof fetch

describe('resolveShortLink', () => {
  test('follows the redirect to the full track link', async () => {
    const link = await resolveShortLink(SHORT, signal(), redirect('https://soundcloud.com/odesza/a-moment-apart?si=x&utm_source=clipboard'))
    expect(link).toEqual({ source: 'soundcloud', id: 'odesza/a-moment-apart', url: 'https://soundcloud.com/odesza/a-moment-apart', short: false })
  })

  test('asks without following redirects automatically', async () => {
    let init: RequestInit | undefined
    const f = (async (_u: string, i: RequestInit) => { init = i; return new Response(null, { status: 302, headers: { location: 'https://soundcloud.com/a/b' } }) }) as unknown as typeof fetch
    await resolveShortLink(SHORT, signal(), f)
    expect(init?.redirect).toBe('manual')
  })

  test('a link that leads to a playlist is refused as a playlist', async () => {
    const err = await resolveShortLink(SHORT, signal(), redirect('https://soundcloud.com/odesza/sets/live')).catch((e) => e)
    expect((err as ImportError).kind).toBe('playlist')
  })

  test('a link that leads somewhere else is unavailable', async () => {
    const err = await resolveShortLink(SHORT, signal(), redirect('https://evil.com/x')).catch((e) => e)
    expect((err as ImportError).kind).toBe('unavailable')
  })

  test('a dead short link is unavailable', async () => {
    const err = await resolveShortLink(SHORT, signal(), (async () => new Response('nope', { status: 404 })) as unknown as typeof fetch).catch((e) => e)
    expect((err as ImportError).kind).toBe('unavailable')
  })

  test('a network failure is a generic failure', async () => {
    const err = await resolveShortLink(SHORT, signal(), (async () => { throw new Error('offline') }) as unknown as typeof fetch).catch((e) => e)
    expect((err as ImportError).kind).toBe('failed')
  })

  test('sends a browser-like user agent', async () => {
    let init: RequestInit | undefined
    const f = (async (_u: string, i: RequestInit) => { init = i; return new Response(null, { status: 302, headers: { location: 'https://soundcloud.com/a/b' } }) }) as unknown as typeof fetch
    await resolveShortLink(SHORT, signal(), f)
    expect(new Headers(init?.headers).get('user-agent')).toMatch(/Mozilla/)
  })

  test.each([
    ['og:url', '<html><head><meta property="og:url" content="https://soundcloud.com/odesza/a-moment-apart"></head></html>'],
    ['canonical', '<link rel="canonical" href="https://soundcloud.com/odesza/a-moment-apart?x=1">'],
    ['meta refresh', '<meta http-equiv="refresh" content="0; url=https://soundcloud.com/odesza/a-moment-apart">'],
  ])('reads the track link from a page that uses %s instead of a redirect', async (_name, html) => {
    const link = await resolveShortLink(SHORT, signal(), (async () => new Response(html, { status: 200 })) as unknown as typeof fetch)
    expect(link.url).toBe('https://soundcloud.com/odesza/a-moment-apart')
  })

  test('a page without a track link is unavailable', async () => {
    const err = await resolveShortLink(SHORT, signal(), (async () => new Response('<html></html>', { status: 200 })) as unknown as typeof fetch).catch((e) => e)
    expect((err as ImportError).kind).toBe('unavailable')
  })

  test('a full link is returned as is', async () => {
    const full = parseMediaLink('https://soundcloud.com/a/b')!
    expect(await resolveShortLink(full, signal(), redirect('x'))).toBe(full)
  })
})
