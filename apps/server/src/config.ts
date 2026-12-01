export type StorageConfig =
  | { kind: 'local'; dir: string }
  | { kind: 's3'; endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string; publicBaseUrl?: string }

export interface ImportsConfig {
  enabled: boolean
  ytdlpPath: string
  ffmpegPath: string
  /** Base64 of a Netscape cookies.txt, for when YouTube asks the server to sign in. */
  cookiesB64?: string
  proxy?: string
}

export interface Config {
  port: number
  /** Public URL of this server, used to build local file URLs. */
  publicUrl: string
  corsOrigin: string
  storage: StorageConfig
  imports: ImportsConfig
}

type Env = Record<string, string | undefined>

export function loadConfig(env: Env = process.env): Config {
  const port = Number(env.PORT ?? 8080)
  const publicUrl = env.PUBLIC_URL ?? `http://localhost:${port}`
  const corsOrigin = env.CORS_ORIGIN ?? '*'
  const imports: ImportsConfig = {
    enabled: (env.LINK_IMPORTS ?? 'on').toLowerCase() !== 'off',
    ytdlpPath: env.YTDLP_PATH || 'yt-dlp',
    ffmpegPath: env.FFMPEG_PATH || 'ffmpeg',
    cookiesB64: env.YTDLP_COOKIES || undefined,
    proxy: env.YTDLP_PROXY || undefined,
  }
  if ((env.STORAGE ?? 'local') === 's3') {
    const required = ['S3_ENDPOINT', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'] as const
    const missing = required.filter((k) => !env[k])
    if (missing.length) throw new Error(`STORAGE=s3 needs these env vars: ${missing.join(', ')}`)
    return {
      port, publicUrl, corsOrigin, imports,
      storage: {
        kind: 's3',
        endpoint: env.S3_ENDPOINT!, bucket: env.S3_BUCKET!,
        accessKeyId: env.S3_ACCESS_KEY_ID!, secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
        publicBaseUrl: env.S3_PUBLIC_BASE_URL || undefined,
      },
    }
  }
  return { port, publicUrl, corsOrigin, imports, storage: { kind: 'local', dir: env.UPLOAD_DIR ?? './uploads' } }
}
