import { parseMediaLink, type MediaLink } from '@earshare/core'
import { ImportError } from './errors'

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const MAX_PAGE_BYTES = 64 * 1024

/** Finds the track link in a page that redirects with markup instead of an HTTP redirect. */
function linkInPage(html: string): string | null {
  const patterns = [
    /<meta[^>]+property=["']og:url["'][^>]*content=["']([^"']+)["']/i,
    /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i,
    /<meta[^>]+http-equiv=["']refresh["'][^>]*content=["'][^"']*url=([^"'\s>]+)/i,
  ]
  for (const re of patterns) {
    const m = re.exec(html)
    if (m?.[1]) return m[1].replace(/&amp;/g, '&')
  }
  return null
}

async function readStart(res: Response): Promise<string> {
  const reader = res.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  while (size < MAX_PAGE_BYTES) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
  }
  await reader.cancel().catch(() => {})
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Turns a SoundCloud short share link into the full track link it points to, by reading the
 * redirect ourselves. The result is re-validated, so the downloader still only sees a URL we built.
 */
export async function resolveShortLink(link: MediaLink, signal: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<MediaLink> {
  if (!link.short) return link
  let location: string | null
  let status: number
  try {
    const res = await fetchImpl(link.url, { method: 'GET', redirect: 'manual', signal, headers: { 'user-agent': BROWSER_UA } })
    status = res.status
    if (status >= 300 && status < 400) {
      location = res.headers.get('location')
      await res.body?.cancel().catch(() => {})
    } else {
      location = status === 200 ? linkInPage(await readStart(res)) : null
      if (status !== 200) await res.body?.cancel().catch(() => {})
    }
  } catch (err) {
    throw new ImportError('failed', `short link: ${(err as Error).message}`)
  }
  if (!location) throw new ImportError('unavailable', `short link answered ${status} with no track link`)
  const target = parseMediaLink(new URL(location, link.url).toString())
  if (target && !target.short) return target
  if (/soundcloud\.com\/[^/]+\/sets\//i.test(location)) throw new ImportError('playlist', location)
  throw new ImportError('unavailable', `short link led to ${location}`)
}
