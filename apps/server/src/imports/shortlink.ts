import { parseMediaLink, type MediaLink } from '@musync/core'
import { ImportError } from './errors'

/**
 * Turns a SoundCloud short share link into the full track link it points to, by reading the
 * redirect ourselves. The result is re-validated, so the downloader still only sees a URL we built.
 */
export async function resolveShortLink(link: MediaLink, signal: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<MediaLink> {
  if (!link.short) return link
  let res: Response
  try {
    res = await fetchImpl(link.url, { method: 'GET', redirect: 'manual', signal })
  } catch (err) {
    throw new ImportError('failed', `short link: ${(err as Error).message}`)
  }
  const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
  if (!location) throw new ImportError('unavailable', `short link answered ${res.status}`)
  const target = parseMediaLink(new URL(location, link.url).toString())
  if (target && !target.short) return target
  if (/soundcloud\.com\/[^/]+\/sets\//i.test(location)) throw new ImportError('playlist', location)
  throw new ImportError('unavailable', `short link led to ${location}`)
}
