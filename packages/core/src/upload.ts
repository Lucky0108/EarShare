export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024

export const ALLOWED_AUDIO_TYPES: readonly string[] = [
  'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/aac', 'audio/x-m4a', 'audio/m4a',
  'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/ogg', 'audio/flac', 'audio/x-flac',
]

export const normalizeContentType = (contentType: string) => contentType.split(';')[0]!.trim().toLowerCase()

/** Returns a human-readable reason the upload is not allowed, or null if it is fine. */
export function validateUpload(contentType: string, sizeBytes: number): string | null {
  if (!ALLOWED_AUDIO_TYPES.includes(normalizeContentType(contentType))) {
    return 'Only audio files (MP3, M4A, AAC, WAV, OGG, FLAC) can be uploaded.'
  }
  if (sizeBytes <= 0) return 'That file is empty.'
  if (sizeBytes > MAX_UPLOAD_BYTES) return 'Songs can be at most 30 MB.'
  return null
}
