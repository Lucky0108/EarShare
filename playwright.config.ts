import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { defineConfig } from '@playwright/test'
import { toneWav } from './e2e/tone'

// Link imports run against stand-in programs, so tests never touch the network.
const fixtures = resolve('apps/server/test/fixtures')
const importAudio = join(tmpdir(), 'earshare-e2e-import.wav')
writeFileSync(importAudio, toneWav())

const SERVER_PORT = 8090
const WEB_PORT = 3100

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    viewport: { width: 1280, height: 800 },
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
  },
  webServer: [
    {
      command: 'pnpm --filter @earshare/server exec tsx src/index.ts',
      url: `http://localhost:${SERVER_PORT}/health`,
      env: { PORT: String(SERVER_PORT), STORAGE: 'local', PUBLIC_URL: `http://localhost:${SERVER_PORT}`, UPLOAD_DIR: './e2e-uploads', CORS_ORIGIN: '*',
        YTDLP_PATH: join(fixtures, 'fake-yt-dlp.mjs'), FFMPEG_PATH: join(fixtures, 'fake-ffmpeg.mjs'),
        FAKE_YTDLP_MODE: 'ok', FAKE_YTDLP_AUDIO: importAudio,
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `pnpm --filter @earshare/web exec next dev -p ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}`,
      env: { NEXT_PUBLIC_SERVER_URL: `http://localhost:${SERVER_PORT}` },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
})
