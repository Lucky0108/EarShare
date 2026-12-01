import { validateUpload, type Track } from '@earshare/core'

export class UploadError extends Error {}

const EXTENSION_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', flac: 'audio/flac',
}

export function contentTypeFor(file: File): string {
  if (file.type) return file.type
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  return EXTENSION_TYPES[ext] ?? 'application/octet-stream'
}

export function titleFromFileName(name: string): string {
  const base = name.replace(/\.[^.]+$/, '')
  return base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Untitled'
}

type Put = (url: string, file: File, headers: Record<string, string>, onProgress?: (fraction: number) => void) => Promise<void>

/** PUT with progress events; fetch cannot report upload progress. */
export const xhrPut: Put = (url, file, headers, onProgress) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total)
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new UploadError('The upload failed. Try again?')))
    xhr.onerror = () => reject(new UploadError('The upload failed. Check your connection.'))
    xhr.send(file)
  })

/** Reads duration via a media element; resolves undefined if the browser can't tell. */
export const mediaDuration = (file: File): Promise<number | undefined> =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const audio = new Audio()
    const done = (d?: number) => {
      URL.revokeObjectURL(url)
      resolve(d && Number.isFinite(d) ? d : undefined)
    }
    audio.preload = 'metadata'
    audio.onloadedmetadata = () => done(audio.duration)
    audio.onerror = () => done()
    setTimeout(() => done(), 5000)
    audio.src = url
  })

interface UploadOptions {
  serverUrl: string
  code: string
  deviceId: string
  file: File
  onProgress?: (fraction: number) => void
  fetchImpl?: typeof fetch
  put?: Put
  durationOf?: (file: File) => Promise<number | undefined>
}

async function postJson<T>(fetchImpl: typeof fetch, url: string, body: unknown): Promise<T> {
  const res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new UploadError(data.message ?? 'The server could not take that file.')
  return data as T
}

export async function uploadTrack(opts: UploadOptions): Promise<Track> {
  const { serverUrl, code, deviceId, file, onProgress } = opts
  const fetchImpl = opts.fetchImpl ?? ((...a) => fetch(...a))
  const contentType = contentTypeFor(file)
  const problem = validateUpload(contentType, file.size)
  if (problem) throw new UploadError(problem)

  const base = serverUrl.replace(/\/$/, '')
  const [target, durationSec] = await Promise.all([
    postJson<{ trackId: string; uploadUrl: string; headers: Record<string, string> }>(fetchImpl, `${base}/rooms/${code}/uploads`, {
      deviceId, fileName: file.name, contentType, sizeBytes: file.size,
    }),
    (opts.durationOf ?? mediaDuration)(file).catch(() => undefined),
  ])
  await (opts.put ?? xhrPut)(target.uploadUrl, file, target.headers, onProgress)
  const { track } = await postJson<{ track: Track }>(fetchImpl, `${base}/rooms/${code}/uploads/${target.trackId}/complete`, {
    deviceId, title: titleFromFileName(file.name), durationSec,
  })
  return track
}
