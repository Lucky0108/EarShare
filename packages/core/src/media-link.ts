/** Longest song, in seconds, that can be added from a link. */
export const MAX_IMPORT_SECONDS = 20 * 60

const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'])
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

/** Pulls the video id out of a pasted YouTube or YouTube Music link, or returns null. */
export function parseMediaLink(input: string): { videoId: string } | null {
  const text = input.trim()
  if (!text) return null
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !HOSTS.has(url.hostname.toLowerCase())) return null

  let id: string | null = null
  if (url.hostname.toLowerCase() === 'youtu.be') id = url.pathname.slice(1)
  else if (url.pathname === '/watch') id = url.searchParams.get('v')
  else if (url.pathname.startsWith('/shorts/')) id = url.pathname.slice('/shorts/'.length).replace(/\/$/, '')
  return id && VIDEO_ID.test(id) ? { videoId: id } : null
}

/** The only URL form ever handed to the downloader. */
export const canonicalVideoUrl = (videoId: string) => `https://www.youtube.com/watch?v=${videoId}`
