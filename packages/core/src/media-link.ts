/** Longest song, in seconds, that can be added from a link. */
export const MAX_IMPORT_SECONDS = 20 * 60

export type MediaSource = 'youtube' | 'soundcloud'

/**
 * A link that passed validation. `url` is rebuilt from validated parts and is the only form
 * ever handed to the downloader. A `short` link must be resolved to a full one first.
 */
export interface MediaLink {
  source: MediaSource
  id: string
  url: string
  short: boolean
}

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'])
const SOUNDCLOUD_HOSTS = new Set(['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com'])
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const SC_NAME = /^[A-Za-z0-9_-]{1,100}$/
const SC_SECRET = /^s-[A-Za-z0-9]{1,40}$/
const SC_SHORT = /^[A-Za-z0-9]{1,40}$/
/** First path segments that are SoundCloud pages, not artists. */
const SC_RESERVED_USERS = new Set([
  'discover', 'search', 'you', 'stream', 'upload', 'charts', 'pages', 'settings', 'messages', 'notifications',
  'people', 'tags', 'popular', 'stations', 'feed', 'mobile', 'jobs', 'imprint', 'pro', 'go', 'connect', 'signin', 'logout',
])
/** Second path segments that are parts of an artist's page, not a track. */
const SC_RESERVED_TRACKS = new Set([
  'sets', 'likes', 'tracks', 'albums', 'reposts', 'followers', 'following', 'popular-tracks', 'comments', 'spotlight', 'playlists', 'toptracks',
])

export const canonicalVideoUrl = (videoId: string) => `https://www.youtube.com/watch?v=${videoId}`

function youtube(url: URL): MediaLink | null {
  let id: string | null = null
  if (url.hostname === 'youtu.be') id = url.pathname.slice(1)
  else if (url.pathname === '/watch') id = url.searchParams.get('v')
  else if (url.pathname.startsWith('/shorts/')) id = url.pathname.slice('/shorts/'.length).replace(/\/$/, '')
  return id && VIDEO_ID.test(id) ? { source: 'youtube', id, url: canonicalVideoUrl(id), short: false } : null
}

function soundcloud(url: URL): MediaLink | null {
  const parts = url.pathname.replace(/\/+$/, '').split('/').slice(1)
  if (url.hostname === 'on.soundcloud.com') {
    const [code] = parts
    return parts.length === 1 && code && SC_SHORT.test(code)
      ? { source: 'soundcloud', id: code, url: `https://on.soundcloud.com/${code}`, short: true }
      : null
  }
  const [user, track, secret] = parts
  if (parts.length < 2 || parts.length > 3 || !user || !track) return null
  if (!SC_NAME.test(user) || !SC_NAME.test(track) || SC_RESERVED_USERS.has(user) || SC_RESERVED_TRACKS.has(track)) return null
  if (secret !== undefined && !SC_SECRET.test(secret)) return null
  const id = parts.join('/')
  return { source: 'soundcloud', id, url: `https://soundcloud.com/${id}`, short: false }
}

/** Recognises a pasted YouTube, YouTube Music or SoundCloud song link, or returns null. */
export function parseMediaLink(input: string): MediaLink | null {
  const text = input.trim()
  if (!text) return null
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase()
  if (YOUTUBE_HOSTS.has(host)) return youtube(url)
  if (SOUNDCLOUD_HOSTS.has(host) || host === 'on.soundcloud.com') return soundcloud(url)
  return null
}
