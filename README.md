# EarShare

Turn every phone, tablet and laptop in a room into one synchronized sound system. Start a room, share the six-character code, drop in some songs and press play: every device starts the same track at the same instant, straight from the browser.

## Features

- **Rooms with a code or link.** No accounts. Everyone gets a random, re-rollable name.
- **Millisecond-level sync.** Play, pause, seek, next and previous land on every device together.
- **Shared queue.** Anyone in the room can upload MP3, M4A, AAC, WAV, OGG or FLAC files (up to 30 MB each) and reorder them.
- **Add from a link.** Paste a YouTube, YouTube Music or SoundCloud link and the server fetches the song's audio into the queue.
- **People panel.** Shows who is connected, who the host is and each device's latency.
- **Room map (spatial audio).** Drag a virtual listener around; each device's volume follows its distance.
- **Host controls.** Switch between "everyone controls" and "host only", and hand host to someone else.
- **Chat and reactions.**

## How sync works

1. **Clock offset.** Each browser exchanges timestamped pings with the server (four timestamps per round trip, the classic NTP calculation). It keeps the last 20 samples and trusts the median offset of the fastest third, because slow round trips are the ones distorted by network queues.
2. **Scheduled playback.** The server never says "play now". It says "play track X from position P at server time T", where T is a short lead into the future sized from the slowest device's round-trip time (300 to 1500 ms).
3. **Exact start.** Every device fully decodes the track with the Web Audio API, converts T into its own `AudioContext` clock (accounting for output latency) and starts the buffer at that exact moment. A device that joins mid-song computes where the song should be and jumps in.
4. **Drift correction.** Once a second each device compares where it is with where it should be, and quietly re-aligns if it is off by more than 25 ms.

Before the first play of a track the server waits until every device reports it has decoded the file (or 8 seconds pass), so nobody starts late.

## Project layout

```
packages/core   Shared TypeScript: message schemas (zod), clock math, room reducer, scheduling, spatial gain
apps/server     Node WebSocket + HTTP server (ws, Fastify): rooms, clock pings, scheduling, uploads
apps/web        Next.js app (React 19, Tailwind CSS 4): landing page, room screens, audio engine
e2e             Playwright test that runs two browsers in one room
```

## Local development

Requires Node 22 and pnpm 10.

```bash
pnpm install
pnpm dev          # server on :8080, web on :3000
```

Open http://localhost:3000 in two browser windows (or on your phone, using your computer's LAN address for both `NEXT_PUBLIC_SERVER_URL` and the page) to try it.

```bash
pnpm test         # unit and integration tests for every package
pnpm typecheck
pnpm e2e          # two-browser end-to-end test (starts its own servers)
```

## Configuration

Server (`apps/server`):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | HTTP and WebSocket port |
| `PUBLIC_URL` | `http://localhost:$PORT` | Public address of the server (used for local file URLs) |
| `CORS_ORIGIN` | `*` | Comma-separated web origins allowed to call the API |
| `STORAGE` | `local` | `local` (disk, for development) or `s3` |
| `UPLOAD_DIR` | `./uploads` | Folder for `STORAGE=local` |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | | Bucket settings for `STORAGE=s3` |
| `S3_PUBLIC_BASE_URL` | | Optional public bucket URL; otherwise downloads use presigned links |
| `LINK_IMPORTS` | `on` | `off` hides and disables adding songs from links |
| `YTDLP_COOKIES` | | Optional base64 of a Netscape `cookies.txt` (see below) |
| `YTDLP_PROXY` | | Optional proxy URL for fetching from links |
| `YTDLP_PATH`, `FFMPEG_PATH` | `yt-dlp`, `ffmpeg` | Program locations (the Docker image has both) |

Web (`apps/web`): `NEXT_PUBLIC_SERVER_URL`, the server's public URL.

## Adding songs from links

The server uses [yt-dlp](https://github.com/yt-dlp/yt-dlp) and ffmpeg to fetch a YouTube or SoundCloud song's audio as M4A, stores it like an upload and queues it. One fetch runs at a time; songs can be up to 20 minutes. If yt-dlp or ffmpeg is missing, the server starts with link imports off and the web app hides the field.

- **Keep yt-dlp current.** YouTube changes often and old versions stop working. On Render, use *Manual Deploy → Clear build cache & deploy* to pull the latest release.
- **If fetches fail with "YouTube is blocking the server".** Cloud servers get bot checks. Sign in to YouTube in a browser with a *spare* Google account (it may get flagged, so never use your personal one), export its cookies with a "cookies.txt" browser extension, then run `base64 -w0 cookies.txt` and paste the output into `YTDLP_COOKIES`. Refresh it when it stops working.
- SoundCloud short links (`on.soundcloud.com/…`) and private `s-…` links work. Playlists don't, and SoundCloud Go+ songs that only offer a 30-second preview are refused.
- Downloading from YouTube is against its terms of service. This feature is meant for private use; turn it off with `LINK_IMPORTS=off` for anything public.

## Deploying for free

**Song storage: Cloudflare R2** (10 GB free).
1. Create a bucket, then an R2 API token with read and write access to it.
2. Set `S3_ENDPOINT` to `https://<account-id>.r2.cloudflarestorage.com`, plus the bucket name and token keys.
3. Add a CORS policy to the bucket that allows `GET` and `PUT` from your web origin with the `content-type` header.
4. Add a lifecycle rule that deletes objects after 1 day, so files from rooms that ended during a restart are cleaned up.

**Server: Render** (free web service).
1. Create a new Blueprint from this repository; `render.yaml` defines the service and builds `apps/server/Dockerfile`.
2. Fill in `CORS_ORIGIN` (your Vercel URL), `PUBLIC_URL` (the Render URL) and the `S3_*` values.
3. Free services sleep after 15 idle minutes. The web app shows a "waking up the server" screen while it starts (up to a minute). Active rooms keep it awake.

**Web: Vercel.**
1. Import the repository and set the root directory to `apps/web`.
2. Set `NEXT_PUBLIC_SERVER_URL` to the Render URL.

The server image also runs unchanged on any Docker host (for example an Oracle Cloud Always Free VM): `docker build -f apps/server/Dockerfile .`

## Limits

- Rooms live in server memory. A server restart ends every room.
- Phones keep playing while the screen is on; the app asks the browser to keep the screen awake. Locked-screen playback is not supported, because mobile browsers suspend web audio in the background.
- Built for friend-sized groups: about 10 rooms and 20 devices per room.
