# Add Songs From YouTube Links Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let room members paste a YouTube or YouTube Music link; the server fetches the audio, stores it like an upload and queues it, with live "Waiting / Fetching / failed" rows for the whole room.

**Architecture:** A pure link parser and the room-state additions live in `packages/core`. The server gets an `ImportService` (FIFO, one job at a time, per-room/member limits) that drives an `AudioFetcher`; the only implementation, `YtDlpFetcher`, spawns `yt-dlp` then `ffmpeg` as child processes. The gateway handles two new socket messages. The web app shows a paste field and import rows in the queue panel.

**Tech Stack:** TypeScript, zod, Vitest, ws, Fastify, AWS SDK S3, Next.js/React, Playwright; yt-dlp + ffmpeg in the Docker image.

**Spec:** `docs/superpowers/specs/2026-12-01-link-import-design.md`

## Global Constraints

- Follow the project's originality rule from project memory: no outside app is named as a reference anywhere in code, comments, docs, commits or the PR.
- No YouTube logos, branding or embedded player in the UI. Field placeholder: `Paste a YouTube or YouTube Music link`.
- Songs up to 20 minutes (`MAX_IMPORT_SECONDS = 1200`) and 30 MB (`MAX_UPLOAD_BYTES`).
- One fetch at a time server-wide; at most 3 pending (waiting + fetching) per room and 2 per member.
- Failed rows auto-clear after 60 s (`FAILED_IMPORT_TTL_MS = 60_000`).
- Probe timeout 30 s, download (yt-dlp + ffmpeg together) timeout 3 min.
- The downloader is only ever given `https://www.youtube.com/watch?v=<11-char id>`, never user text.
- Output is always M4A (`audio/mp4`), remuxed with `-movflags +faststart`.
- Env vars: `LINK_IMPORTS` (`on` default / `off`), `YTDLP_COOKIES` (base64 Netscape cookies.txt), `YTDLP_PROXY`, plus `YTDLP_PATH` (default `yt-dlp`) and `FFMPEG_PATH` (default `ffmpeg`) for tests.
- Error copy, exact:
  - bad_link: `That doesn't look like a YouTube link.`
  - unavailable: `That video isn't available.`
  - sign_in: `That video needs a sign-in, so it can't be added.`
  - live: `Live streams can't be added.`
  - too_long: `That's too long. Songs can be up to 20 minutes.`
  - blocked: `YouTube is blocking the server right now. Try again later.`
  - failed: `Couldn't fetch that song. Try again.`
  - room limit: `This room already has 3 songs being fetched. Wait for one to finish.`
  - member limit: `You already have 2 songs being fetched. Wait for one to finish.`
  - disabled: `Adding songs from links is turned off on this server.`

## Review Focus

1. A link pasted with whitespace, from a playlist (`&list=…&index=3`), with `?si=` share params, or `youtu.be/<id>?t=42` must import just that one video.
2. A hostile paste such as `--exec rm -rf /` or `https://evil.com/watch?v=dQw4w9WgXcQ` must be refused before any process is spawned.
3. A room that expires while its import is waiting or running must not leave files in storage or a job in the queue, and must not throw when the job finishes.
4. yt-dlp hanging forever must be killed at the timeout, the job must fail with `failed`, and the next queued job must start.
5. The server must keep running when yt-dlp or ffmpeg is missing at startup: `/health` says `imports: false` and the field is hidden.

Each line's test is in the owning task below (1, 2 → Task 1; 3, 4 → Task 4; 5 → Task 5).

---

### Task 1: Link parsing and import room state (core)

**Files:**
- Create: `packages/core/src/media-link.ts`, `packages/core/test/media-link.test.ts`
- Modify: `packages/core/src/protocol.ts`, `packages/core/src/room.ts`, `packages/core/src/index.ts`, `packages/core/test/room.test.ts`, `packages/core/test/protocol.test.ts`

**Interfaces:**
- Produces:
  - `parseMediaLink(input: string): { videoId: string } | null`
  - `canonicalVideoUrl(videoId: string): string` → `https://www.youtube.com/watch?v=<id>`
  - `MAX_IMPORT_SECONDS = 1200`
  - `ImportStatusSchema = z.enum(['waiting', 'fetching', 'failed'])`
  - `ImportEntrySchema = { id: string, videoId: string, title: string | null, addedBy: string, status: ImportStatus, error: string | null, startedAt: number }`, type `ImportEntry`
  - `RoomState.imports: ImportEntry[]` (createRoom sets `[]`)
  - Client messages `{ type: 'import', url: string (trim, 1..500) }`, `{ type: 'importDismiss', id }`
  - `ErrorCode` gains `'IMPORT_REJECTED'`
  - Room actions: `{ type: 'importAdded'; entry }`, `{ type: 'importUpdated'; id; patch: Partial<Pick<ImportEntry,'status'|'title'|'error'>> }`, `{ type: 'importRemoved'; id }`

- [ ] **Step 1: Write failing tests** in `media-link.test.ts`:
  - `parseMediaLink` returns `{ videoId: 'dQw4w9WgXcQ' }` for each of: `https://www.youtube.com/watch?v=dQw4w9WgXcQ`, `  https://youtube.com/watch?v=dQw4w9WgXcQ&list=PLx&index=3  `, `https://m.youtube.com/watch?v=dQw4w9WgXcQ`, `https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=abc`, `https://youtu.be/dQw4w9WgXcQ?t=42`, `youtu.be/dQw4w9WgXcQ`, `https://www.youtube.com/shorts/dQw4w9WgXcQ`.
  - returns `null` for: `''`, `hello`, `--exec rm -rf /`, `https://evil.com/watch?v=dQw4w9WgXcQ`, `https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ`, `https://www.youtube.com/watch?v=short`, `https://www.youtube.com/playlist?list=PLx`, `https://www.youtube.com/watch?v=dQw4w9WgXcQ;ls`, `ftp://youtube.com/watch?v=dQw4w9WgXcQ`.
  - `canonicalVideoUrl('dQw4w9WgXcQ')` equals `https://www.youtube.com/watch?v=dQw4w9WgXcQ`.
- [ ] **Step 2: Run** `pnpm --filter @earshare/core test media-link` → FAIL (module missing).
- [ ] **Step 3: Implement** with `new URL()` (prepend `https://` when no scheme), allow only `http:`/`https:`, hostname exactly one of `youtube.com`, `www.youtube.com`, `m.youtube.com`, `music.youtube.com`, `youtu.be`; id must match `/^[A-Za-z0-9_-]{11}$/`.
- [ ] **Step 4: Write failing tests** in `room.test.ts`: `createRoom` has `imports: []`; `importAdded` appends; `importUpdated` patches only the matching id; `importRemoved` removes it and leaves the queue untouched. In `protocol.test.ts`: `parseClientMessage` accepts `{type:'import',url:'x'}` and `{type:'importDismiss',id:'a'}`, rejects a `url` of 501 chars.
- [ ] **Step 5: Run** core tests → FAIL. **Implement** the schema, actions and reducer cases. Run `pnpm -r typecheck`; fix every fixture that builds a `RoomState` by adding `imports: []`.
- [ ] **Step 6: Run** `pnpm --filter @earshare/core test` and `pnpm -r typecheck` → all pass.
- [ ] **Step 7: Commit** `feat(core): link parsing and import entries in room state`

### Task 2: Storage.putFile and room-expiry hook

**Files:**
- Modify: `apps/server/src/storage/types.ts`, `local.ts`, `s3.ts`, `apps/server/src/rooms/manager.ts`
- Test: `apps/server/test/storage.test.ts`, `apps/server/test/manager.test.ts`

**Interfaces:**
- Produces:
  - `Storage.putFile(key: string, filePath: string, contentType: string): Promise<{ sizeBytes: number }>`
  - `RoomManager.onExpire(listener: (code: string) => void): () => void`, called when a room is deleted at expiry

- [ ] **Step 1: Write failing tests:** LocalStorage `putFile` copies a temp file to `pathFor(key)`, returns its size, and `stat(key)` then matches; S3Storage `putFile` sends one `PutObjectCommand` with `Bucket`, `Key`, `ContentType`, `ContentLength` (use the existing S3 test's client mock pattern). Manager: with fake timers, after the last member leaves and `EMPTY_ROOM_TTL_MS` passes, the `onExpire` listener is called once with the code; not called if someone rejoins first.
- [ ] **Step 2: Run** `pnpm --filter @earshare/server test storage manager` → FAIL.
- [ ] **Step 3: Implement.** Local: `mkdir` parent + `copyFile`. S3: `PutObjectCommand` with `Body: createReadStream(filePath)` and `ContentLength` from `stat`.
- [ ] **Step 4: Run** → PASS. **Commit** `feat(server): storage putFile and room expiry hook`

### Task 3: YtDlpFetcher

**Files:**
- Create: `apps/server/src/imports/fetcher.ts`, `apps/server/src/imports/errors.ts`, `apps/server/test/fixtures/fake-yt-dlp.mjs`, `apps/server/test/fixtures/fake-ffmpeg.mjs`, `apps/server/test/fetcher.test.ts`

**Interfaces:**
- Consumes: `canonicalVideoUrl`, `MAX_IMPORT_SECONDS` (Task 1)
- Produces:
  - `type ImportErrorKind = 'bad_link' | 'unavailable' | 'sign_in' | 'live' | 'too_long' | 'blocked' | 'failed'`
  - `class ImportError extends Error { kind: ImportErrorKind; detail: string }`
  - `importErrorMessage(kind): string` (exact copy from Global Constraints)
  - `classifyYtDlpError(stderr: string): ImportErrorKind`
  - `interface Probe { title: string; durationSec: number }`
  - `interface AudioFetcher { probe(videoId: string, signal: AbortSignal): Promise<Probe>; download(videoId: string, destDir: string, signal: AbortSignal): Promise<{ path: string; contentType: 'audio/mp4'; sizeBytes: number }> }`
  - `class YtDlpFetcher implements AudioFetcher` with constructor `{ ytdlpPath: string; ffmpegPath: string; cookiesFile?: string; proxy?: string }`
  - `checkBinary(path: string, args: string[]): Promise<boolean>` (true if exit code 0, false on spawn error)

- [ ] **Step 1: Write fake binaries.** `fake-yt-dlp.mjs` (`#!/usr/bin/env node`, chmod +x in the test's `beforeAll`) reads env `FAKE_YTDLP_MODE`: `ok` → for `-J` prints `{"title":"Test Song","duration":61,"live_status":"not_live"}`, for a download writes 2 KB to the `-o` path with `%(ext)s` replaced by `m4a`; `live` → `live_status: "is_live"`; `long` → `duration: 1500`; `bot` → stderr `ERROR: [youtube] x: Sign in to confirm you’re not a bot`, exit 1; `age` → stderr `Sign in to confirm your age`, exit 1; `gone` → stderr `ERROR: [youtube] x: Video unavailable`, exit 1; `hang` → never exits. It appends its argv as one JSON line to `$FAKE_YTDLP_LOG` when set. `fake-ffmpeg.mjs` copies the `-i` input to the last arg.
- [ ] **Step 2: Write failing tests:**
  - `classifyYtDlpError`: bot text → `blocked`; `HTTP Error 429` → `blocked`; `HTTP Error 403: Forbidden` → `blocked`; age text → `sign_in`; `members-only` → `sign_in`; `Private video` / `Video unavailable` / `not available in your country` → `unavailable`; `File is larger than max-filesize` → `too_long`; anything else → `failed`.
  - `probe` in `ok` mode returns `{ title: 'Test Song', durationSec: 61 }`; the logged argv contains `-J`, `--no-playlist`, `--js-runtimes`, `node`, and the canonical URL as the last arg; with `cookiesFile`/`proxy` set, argv has `--cookies <file>` and `--proxy <url>`.
  - `probe` rejects with `ImportError` kind `live` / `too_long` / `blocked` / `sign_in` / `unavailable` in those modes.
  - `download` in `ok` mode returns a path ending `.m4a` inside `destDir`, `contentType: 'audio/mp4'`, `sizeBytes: 2048`; yt-dlp argv has `-f`, `bestaudio[ext=m4a]/bestaudio`, `--max-filesize`, `30M`.
  - `hang` mode with an aborted signal rejects with kind `failed` within 1 s and the child is killed.
  - `checkBinary('/nonexistent/yt-dlp', ['--version'])` resolves `false`.
- [ ] **Step 3: Run** `pnpm --filter @earshare/server test fetcher` → FAIL.
- [ ] **Step 4: Implement** with `child_process.spawn` (no shell), collecting stdout/stderr, SIGKILL on abort. Download: yt-dlp to `<destDir>/source.%(ext)s`, then ffmpeg `-y -threads 1 -i <source> -vn -c:a copy -movflags +faststart <destDir>/audio.m4a`; if the source isn't `.m4a`, use `-c:a aac -b:a 160k` instead of `copy`.
- [ ] **Step 5: Run** → PASS. **Commit** `feat(server): yt-dlp audio fetcher with error classification`

### Task 4: ImportService

**Files:**
- Create: `apps/server/src/imports/service.ts`, `apps/server/test/import-service.test.ts`

**Interfaces:**
- Consumes: `RoomManager` (`get`, `apply`, `onExpire`), `Storage` (`putFile`, `publicUrl`, `deletePrefix`), `trackKey`, `AudioFetcher`, `ImportError`, `importErrorMessage`, Task 1 actions.
- Produces:
  - `class ImportService` with constructor `(manager, storage, fetcher, opts?: { now?; probeTimeoutMs?: number (30_000); downloadTimeoutMs?: number (180_000); failedTtlMs?: number (60_000); tmpRoot?: string; log?: (msg: string) => void })`
  - `start(code: string, memberId: string, url: string): string | null` (null = accepted; string = refusal copy)
  - `dismiss(code: string, memberId: string, id: string): void` (adder or host, failed entries only)
  - `idle(): Promise<void>` (resolves when no job is waiting or running; for tests)

- [ ] **Step 1: Write failing tests** with a controllable fake `AudioFetcher` (deferred promises) and LocalStorage in a temp dir:
  - accepted link → entry `waiting`, then `fetching` with `title: 'Test Song'` after probe, then the entry is removed and a `Track` with that title, `durationSec`, `addedBy`, `sizeBytes` and the storage URL is appended to `queue`.
  - bad link → returns the bad_link copy and no entry is added.
  - two rooms each paste one: the second job's `probe` isn't called until the first settles.
  - 4th paste in a room returns the room-limit copy; a member's 3rd returns the member-limit copy; failed entries don't count.
  - fetcher rejects `ImportError('blocked')` → entry `failed` with the blocked copy; removed after `failedTtlMs` (fake timers).
  - `dismiss` by a third member does nothing; by the adder or host removes a failed entry; on a `fetching` entry does nothing.
  - probe returns `durationSec: 1500` → `failed` with the too_long copy and `download` is never called.
  - (Review Focus 3) room expires while job 1 runs and job 2 waits: job 2 is dropped without calling the fetcher; job 1's stored file is deleted (`stat` → null); no exception; temp dir removed.
  - (Review Focus 4) probe never resolves → after `probeTimeoutMs` the signal is aborted, entry `failed` with the failed copy, and the next job starts.
  - temp directories under `tmpRoot` are gone after success and after failure.
- [ ] **Step 2: Run** `pnpm --filter @earshare/server test import-service` → FAIL.
- [ ] **Step 3: Implement.** Jobs in an array; a pump starts the next job when one settles. Each job gets its own `AbortController` and `mkdtemp(join(tmpRoot, 'earshare-import-'))`. A download over `MAX_UPLOAD_BYTES` → `too_long`. Before applying any action, check the room and entry still exist; if the room is gone after upload, `storage.deletePrefix(trackKey(code, trackId))`. Non-`ImportError` failures map to `failed`. Log RSS in MB at job start and end, and the raw `detail` on failure.
- [ ] **Step 4: Run** → PASS. **Commit** `feat(server): import queue with limits, timeouts and cleanup`

### Task 5: Wire into config, gateway, health and startup

**Files:**
- Create: `apps/server/src/imports/setup.ts`
- Modify: `apps/server/src/config.ts`, `apps/server/src/ws/gateway.ts`, `apps/server/src/http/routes.ts`, `apps/server/src/index.ts`
- Test: `apps/server/test/config.test.ts` (create if missing), `gateway.test.ts`, `routes.test.ts`, `apps/server/test/setup.test.ts`

**Interfaces:**
- Consumes: `ImportService.start/dismiss`, `YtDlpFetcher`, `checkBinary`
- Produces:
  - `Config.imports: { enabled: boolean; ytdlpPath: string; ffmpegPath: string; cookiesB64?: string; proxy?: string }`
  - `attachGateway(server, manager, opts)` where `opts.imports?: ImportService`
  - `buildApp(manager, storage, cfg, extra?: { importsEnabled?: boolean })`; `/health` → `{ ok: true, imports: boolean }`
  - `resolveImports(cfg: Config, deps: { manager; storage; check?: typeof checkBinary }): Promise<ImportService | undefined>`

- [ ] **Step 1: Write failing tests:** `loadConfig({})` → `imports.enabled === true`, paths `yt-dlp`/`ffmpeg`; `LINK_IMPORTS=off` → false. Gateway: an `import` message calls `start`, and a refusal string comes back as `{type:'error', code:'IMPORT_REJECTED', message}`; without `opts.imports` it replies with the disabled copy; in host mode a non-host gets `FORBIDDEN` (capability `upload`); `import` uses the chat token bucket (9 rapid imports → 8 reach `start`); `importDismiss` calls `dismiss`. Routes: `/health` returns `imports: true` / `false` per `extra`. Setup (Review Focus 5): `resolveImports` with a `check` that resolves false returns `undefined` and doesn't throw; with `LINK_IMPORTS=off` it never calls `check`; with `cookiesB64` it writes the decoded file with mode `0600` and passes its path to the fetcher.
- [ ] **Step 2: Run** → FAIL. **Implement.** `index.ts` awaits `resolveImports` before `listen`, logs a warning when disabled because a binary is missing, and passes the service to `attachGateway` and `importsEnabled` to `buildApp`.
- [ ] **Step 3: Run** `pnpm --filter @earshare/server test && pnpm -r typecheck` → PASS. **Commit** `feat(server): accept link imports over the socket`

### Task 6: Docker image, Render config and README

**Files:**
- Modify: `apps/server/Dockerfile`, `render.yaml`, `README.md`

- [ ] **Step 1:** Runtime stage: `apt-get install -y --no-install-recommends ffmpeg ca-certificates curl`, then fetch the `yt-dlp_linux` release binary to `/usr/local/bin/yt-dlp` and `chmod +x`, with `ARG YTDLP_VERSION=latest` (`latest` uses the `releases/latest/download/` path, otherwise `releases/download/${YTDLP_VERSION}/`). Remove apt lists.
- [ ] **Step 2:** `render.yaml`: add `LINK_IMPORTS` (value `on`), `YTDLP_COOKIES` and `YTDLP_PROXY` (`sync: false`).
- [ ] **Step 3:** README section "Adding songs from links": what it does, turning it off, updating yt-dlp (Render → Manual Deploy → Clear build cache & deploy), and exporting cookies.txt from a spare account then `base64 -w0 cookies.txt` into `YTDLP_COOKIES`. Say the account may get flagged, so never use a personal one.
- [ ] **Step 4:** No Docker daemon here: verify `pnpm --filter @earshare/server build` succeeds and note in the PR that Render builds the image first.
- [ ] **Step 5: Commit** `build: ship yt-dlp and ffmpeg in the server image`

### Task 7: Web UI

**Files:**
- Modify: `apps/web/src/lib/server-status.ts`, `apps/web/src/components/room/RoomScreen.tsx`, `RoomContext.tsx`, `apps/web/src/lib/room-controller.ts`, `apps/web/src/components/room/Uploader.tsx`, `apps/web/src/components/room/Queue.tsx`
- Create: `apps/web/src/components/room/LinkImport.tsx`, `apps/web/src/components/room/ImportRows.tsx`, tests beside the existing ones

**Interfaces:**
- Consumes: `parseMediaLink`, `RoomState.imports`, `IMPORT_REJECTED`
- Produces:
  - `useServerStatus` returns `{ status: ServerStatus; imports: boolean }` (reads `imports` from `/health` JSON, default false)
  - `RoomContextValue.importsEnabled: boolean` (RoomProvider prop, default false)
  - `RoomController.importLink(url: string): void`, `dismissImport(id: string): void`

- [ ] **Step 1: Write failing tests:**
  - `useServerStatus` with `/health` → `{ok:true,imports:true}` gives `{ status: 'up', imports: true }`.
  - `LinkImport`: hidden when `importsEnabled` is false or `useCan('upload')` is false; typing `hello` and pressing Add shows the bad_link copy and sends nothing; a valid link sends `{type:'import', url}` and clears the field; Enter submits; an `IMPORT_REJECTED` store error shows its message under the field.
  - `ImportRows`: `waiting` shows `Waiting…`; `fetching` with null title shows `Fetching…`, with a title shows the title and `Fetching…`; `failed` shows the error with `role="alert"` and a Dismiss button only for the adder or host, which calls `dismissImport(id)`; adder name shown like queue rows.
- [ ] **Step 2: Run** `pnpm --filter @earshare/web test` → FAIL.
- [ ] **Step 3: Implement.** `LinkImport` sits under the upload button inside `Uploader`: a text input (`inputMode="url"`, placeholder from Global Constraints) and an Add button in the existing surface/line styles. `ImportRows` renders after the queue list (and the empty-queue message is hidden when imports exist), using the queue row look with a small spinner in place of the number.
- [ ] **Step 4: Run** web tests, `pnpm -r typecheck`, `pnpm --filter @earshare/web build` → PASS. **Commit** `feat(web): paste a link to add a song`

### Task 8: End-to-end

**Files:**
- Modify: `playwright.config.ts`, `apps/server/test/fixtures/fake-yt-dlp.mjs`
- Create: `e2e/link-import.spec.ts`

- [ ] **Step 1:** In the Playwright server command, set `YTDLP_PATH`/`FFMPEG_PATH` to the Task 3 fakes and `FAKE_YTDLP_MODE=ok`. Add `FAKE_YTDLP_AUDIO`: when set, the fake's download copies that file instead of writing 2 KB. Point it at a decodable audio file generated by the existing `e2e/tone.ts` helper during global setup.
- [ ] **Step 2: Write the test:** device A creates a room, B joins; A pastes `https://youtu.be/dQw4w9WgXcQ` and presses Add; both see `Test Song` in the queue; A presses play; both reach playing (same assertion style as the existing two-device test).
- [ ] **Step 3: Run** `pnpm e2e -- --trace off` → PASS, then `pnpm -r test` and `pnpm -r typecheck` once.
- [ ] **Step 4: Commit** `test(e2e): link import across two devices`

### Finish

- [ ] Whole-branch review; run the originality check from project memory; push `claude/project-thread-td2tle`; open the PR (summary, test counts, "the first real YouTube fetch happens after deploy; watch memory in the Render logs").
