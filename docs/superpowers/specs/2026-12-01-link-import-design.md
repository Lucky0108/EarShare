# Add songs from YouTube links: design

Date: 2026-12-01. Status: approved by Lakshay 2026-12-01.

## Intent

Today a song only gets into a room's queue when someone uploads an audio file. Most people don't keep MP3s around, so adding music is the slowest part of a session. Stage 2 lets anyone who may add songs paste a YouTube or YouTube Music link. The server fetches the audio, stores it like an upload, and puts it in the queue.

Users are Lakshay and friends, not the general public. The repo is public and is a portfolio piece.

## Goals

- Paste a link in the room (phone or desktop) and the song lands in the queue, usually within 10 to 30 seconds.
- Everyone in the room sees that a song is being fetched, and sees it fail with a plain reason if it does.
- Once fetched, the song behaves exactly like an uploaded one: same storage, same sync, same queue actions.
- When YouTube blocks the server, a non-developer (Lakshay) can recover it from the Render dashboard, without a code change.

## Non-goals

- Playlists, channels, search, or any other site (Spotify, SoundCloud). One video link at a time.
- Live streams and premieres.
- Lyrics, album art, or metadata beyond title and duration.
- Running the downloader on a home computer. It is the likely fallback, so the downloader sits behind an interface that makes it easy to add later, but it is not built now.

## Anti-goals

- A failed fetch must never break the room: it must not stop playback, block the queue, or crash the server.
- One person pasting many links must not starve everyone else or exhaust the free server's memory and disk.
- No YouTube branding, logos or embedded player in the UI. The input is a generic "Paste a link" field.

## Constraints

- The server runs on Render's free tier: 512 MB RAM, shared CPU, ephemeral disk, sleeps when idle. Render uses datacenter IPs, which YouTube often bot-checks.
- YouTube's terms forbid downloading. This is accepted for private use among friends. The feature must be switchable off with one setting, so a future public version can ship without it.
- Audio must decode in all browsers the app supports, including iPhone Safari. M4A (AAC) does; WebM/Opus is unreliable on Safari's `decodeAudioData`.
- Existing limits stay: 30 MB per track (`MAX_UPLOAD_BYTES`), add rights follow `canPerform(state, member, 'upload')`.
- The development cloud cannot reach YouTube, so automated tests use a fake downloader. The first real fetch happens after deploy.

## Approaches considered

- **A. Download on the Render server with yt-dlp (chosen by Lakshay).** Simplest and free. Risk: bot checks from YouTube. Mitigation: optional cookies from a spare Google account and an optional proxy, both set as Render environment variables.
- B. A helper on Lakshay's computer that takes jobs from the server. Rarely blocked, but only works while that computer is on. Kept as a later fallback; A's downloader interface is designed so B can reuse it.
- C. A paid third-party download API. Costs money, unreliable, and shares every link with another company. Rejected.

## Design

### User flow

1. In the Add songs panel (where uploads are today), a text field: "Paste a YouTube or YouTube Music link", with an Add button. Pasting a valid link and pressing Add (or Enter) submits.
2. A row appears at the bottom of the queue for everyone: "Fetching…", then the title once known, with a spinner and who added it.
3. On success the row turns into a normal queue track. If nothing is playing, nothing auto-starts (same as uploads today).
4. On failure the row shows the reason in one line (see Errors) and a dismiss button for the person who added it or the host. Failed rows also disappear on their own after 60 seconds.

### Link handling (shared, in `packages/core`)

`parseMediaLink(input: string)` returns `{ videoId }` or a reason. It accepts `youtube.com/watch?v=`, `m.youtube.com`, `music.youtube.com/watch?v=`, `youtu.be/<id>`, and `youtube.com/shorts/<id>`. It ignores `list=`, `t=`, `si=` and other params, so a link copied from inside a playlist imports just that song. The server always fetches the canonical `https://www.youtube.com/watch?v=<id>` built from the 11-character id, never the raw user string. That keeps arbitrary URLs out of the downloader's command line.

### Room state

A new field `imports` on `RoomState`: a list of `{ id, videoId, title | null, addedBy, status: 'waiting' | 'fetching' | 'failed', error | null, startedAt }`. New reducer actions: `importStarted`, `importUpdated` (title known), `importFailed`, `importDone` (removes the entry), `importDismissed`. Success applies `importDone` and the existing `trackAdded` together. A new client message `{ type: 'import', url }` starts one; `{ type: 'importDismiss', id }` clears a failed one. Using the socket instead of an HTTP route matches chat and queue actions, and reuses the existing rate limiter and permission checks.

Track ids and storage keys are the same shape as uploads (`rooms/<code>/<trackId>`), so room expiry already deletes imported files.

### Downloader (server)

An interface `AudioFetcher { probe(videoId): Promise<Probe>; download(videoId, destDir): Promise<{ path, contentType, sizeBytes }> }`, with one implementation, `YtDlpFetcher`, that spawns the `yt-dlp` binary.

- **Probe:** `yt-dlp -J --no-playlist <canonical url>` gives title, duration, live status and available formats. Reject live/upcoming videos and anything longer than 20 minutes before downloading.
- **Download:** prefer an M4A audio-only stream (`-f bestaudio[ext=m4a]`) and always remux it through ffmpeg into a plain M4A with the index at the front (`-c copy -movflags +faststart`), because YouTube's fragmented M4A may not decode in iPhone Safari. If no M4A stream exists, download `bestaudio` and convert it to AAC M4A. Pass `--max-filesize 30M`. Write into a per-job temp directory that is always deleted afterward, success or failure.
- **Upload to storage:** add a `putFile(key, path, contentType)` method to `Storage`. On S3 it streams the file to R2. On local storage it moves it into the uploads folder. Then build the `Track` the same way the upload route does.
- **JS runtime:** current yt-dlp needs a JavaScript runtime for YouTube. The image already has Node, so pass `--js-runtimes node`.
- **Timeouts:** probe 30 s, download 3 min. A timed-out process is killed.

### Limits

- One fetch runs at a time on the whole server. The rest wait in a simple FIFO, which keeps memory and CPU safe on the free tier. Queued fetches show "Waiting…" to the room.
- At most 3 fetches pending per room, and at most 2 per member. Over the limit, the paste is refused with a message.
- The `import` message counts against the existing chat/react token bucket.
- Permission is checked when the link is pasted. A fetch already running finishes even if the room switches to host-only mode or the adder leaves.
- A room ends when it expires (10 minutes after the last person leaves). Its waiting and running fetches are cancelled and temp files removed. A file that lands in storage after its room expired is deleted.
- A refused paste (bad link, over a limit, imports off) is not a room row. It goes only to the person who pasted, as a new `IMPORT_REJECTED` code on the existing `error` message.

### Errors shown to people

Each failure maps to one short message:

| Cause | Message |
| --- | --- |
| Not a recognised link | That doesn't look like a YouTube link. |
| Private, removed, or region-blocked video | That video isn't available. |
| Age-restricted or members-only | That video needs a sign-in, so it can't be added. |
| Live stream or premiere | Live streams can't be added. |
| Over 20 minutes or over 30 MB | That's too long. Songs can be up to 20 minutes. |
| Bot check / sign-in demanded / HTTP 403 / 429 | YouTube is blocking the server right now. Try again later. |
| Timeout or anything else | Couldn't fetch that song. Try again. |

The server logs the raw yt-dlp error for every failure, so Lakshay can paste it to whoever fixes things.

### Configuration (Render environment variables)

- `LINK_IMPORTS`: `on` (default) or `off`. When off, or when the `yt-dlp` binary is missing, `/health` reports `imports: false`. `useServerStatus` reads that flag and the web app hides the paste field.
- `YTDLP_COOKIES`: optional. The contents of a Netscape-format cookies.txt exported from a spare Google account, base64-encoded so it fits in one variable. Written to a temp file at startup and passed with `--cookies`.
- `YTDLP_PROXY`: optional proxy URL passed with `--proxy`.

### Container

The Dockerfile's runtime stage adds ffmpeg (apt) and the standalone `yt-dlp` Linux binary, downloaded from the project's GitHub releases at build time. Its version is taken from a build argument that defaults to the latest release, so updating yt-dlp (needed when YouTube changes) is "Clear build cache and deploy" on Render. README gets a short section on updating yt-dlp and setting cookies.

### Testing

- Core: `parseMediaLink` cases (all link shapes, playlists, junk, injection attempts), reducer actions for imports.
- Server: the import pipeline with a fake `AudioFetcher` (success, each error class, timeout, room ends mid-fetch, limits, FIFO order). `YtDlpFetcher` tested against a fake `yt-dlp` script on PATH that prints canned JSON and writes a small file, including error output samples for the error mapping.
- Web: the paste field (validation, disabled when imports are off), the fetching and failed rows, dismiss.
- E2E: two devices, paste a link with the fake fetcher, both see the track appear and can play it.
- Memory: yt-dlp, its Node helper and ffmpeg run beside the server within 512 MB, which can't be measured before deploy. The server logs memory use (RSS) at the start and end of each fetch. If the first real fetches come close to the limit, the fix is lower ffmpeg threads or moving fetches to approach B.
- Real YouTube is first tried after deploy. Lakshay will paste one link and report back.

## Calls made while writing this (Claude's, correct any)

The waiting status; refusals sent only to the paster; cancel on room expiry; permission checked at paste time; always remuxing for Safari; the 20-minute cap; one fetch at a time server-wide; 3 per room and 2 per person; failed rows clearing after 60 seconds.

## Left to the builder

Exact component layout inside the Add songs panel (follow the existing look), file and module names, how the fake fetcher is injected, and the exact yt-dlp flags beyond those named above.

## Addendum: SoundCloud links (2026-12-01, requested by Lakshay)

SoundCloud song links work the same way as YouTube ones.

- Accepted: `soundcloud.com/<artist>/<track>` (also `www.` and `m.`), private `…/<track>/s-<token>` links, and `on.soundcloud.com/<code>` short links. Query strings such as `?si=` and `?in=` are ignored. Artist pages, `sets` (playlists), `likes` and SoundCloud's own pages are refused.
- Short links are expanded by the server itself, which reads the redirect without following it and re-validates the target. The downloader only ever sees a URL rebuilt from validated parts.
- New failure reasons: a playlist ("That's a playlist. Paste a link to a single song.") and a Go+ song that only offers a 30-second preview ("SoundCloud only shares a 30-second preview of that song, so it can't be added."). The "blocked" message names the right service.
- Import rows carry `source` (`youtube` or `soundcloud`) and `mediaId` in place of `videoId`.
