export interface UploadTarget {
  uploadUrl: string
  method: 'PUT'
  headers: Record<string, string>
}

export interface Storage {
  createUpload(key: string, contentType: string, sizeBytes: number): Promise<UploadTarget>
  stat(key: string): Promise<{ sizeBytes: number } | null>
  publicUrl(key: string): Promise<string>
  deletePrefix(prefix: string): Promise<void>
  /** Stores a file the server itself produced (used by link imports). */
  putFile(key: string, filePath: string, contentType: string): Promise<{ sizeBytes: number }>
}

export const roomPrefix = (code: string) => `rooms/${code}/`
export const trackKey = (code: string, trackId: string) => `${roomPrefix(code)}${trackId}`
