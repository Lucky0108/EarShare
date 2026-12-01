# EarShare — Design

Date: 2026-12-01 · Owner: Lakshay · Status: draft for approval

## 1. Intent

EarShare turns every phone and laptop in a room into one synchronized speaker system. Anyone opens the web app, creates or joins a room, uploads songs, and every connected device plays the same track at the same instant.

It's built entirely from scratch, with its own original, polished UI.

**Why:** It's a portfolio piece for Lakshay, and an app for Lakshay and friends to use at gatherings. It may become a public product later.

**Success looks like:** two laptops and a phone in one room play a track with no audible echo. Joining takes under 10 seconds, and the UI feels good enough to show off.

## 2. Goals

1. **Rooms.** Create a room, or join one by its 6-character code or a share link. Each person gets a random, re-rollable display name (adjective + noun) that is remembered on the device.
2. **Synced playback.** Play, pause, seek, next and previous take effect on every device at the same moment. The target is under 20 ms offset between desktop browsers, and under 50 ms on mobile.
3. **Music library and queue.** Upload audio files (mp3, m4a/aac, wav, ogg, flac where the browser supports it; max 30 MB each, *builder's call:* big WAV/FLAC files decode to hundreds of MB and can crash iPhone tabs). Tracks form a room queue that can be reordered and removed. Uploads are visible only to the room.
4. **People panel.** Lists who's connected, who the host is, each device's latency, and a sync-quality badge (good / ok / poor).
5. **Spatial audio.** A 2D "room map" shows each device as a dot and one draggable listener point. Each device's volume follows its distance from the listener. It can be toggled on and off.
6. **Host controls.** The creator is the host. The host can choose "everyone controls" (the default) or "host only". In host-only mode, playback, uploads, queue edits and spatial dragging are locked to the host. Chat and reactions stay open to everyone (*builder's call*). The host can hand host to someone else. If the host leaves, host passes to the longest-connected member.
7. **Chat and reactions.** An ephemeral room chat (last 100 messages) and floating emoji reactions.
8. **Original, polished UI.** It is responsive, works well on phones, uses smooth motion, and has clear loading, sync and "server waking up" states.

## 3. Non-goals

- User accounts, login, saved playlists, persistence across server restarts. Rooms live in server memory.
- YouTube, Spotify or any streaming-service source. Uploads only.
- Native mobile apps.
- Scale beyond friend-group size. The target is about 10 concurrent rooms and about 20 devices per room.

## 4. Anti-goals (failure even if it "works")

- Code, branding, assets or a visual look that isn't original. EarShare is Lakshay's own work, and every line is written fresh.
- Audible echo between devices in normal conditions on desktop Chrome.
- iOS devices that silently never play. A blocked audio context must be surfaced with a clear "Tap to enable sound" step.

## 5. Constraints

- **Hosting must be free.** The web app runs on Vercel's free tier. The realtime server runs on Render's free web service. It sleeps after about 15 minutes idle and has a cold start of about 30–60 s, and its disk is ephemeral. Oracle Cloud Always Free is the fallback, which must need no code changes. That means a Dockerfile plus env-var config.
- **Audio storage must be free and off the server**, because the Render disk is wiped on every restart. See §8.
- Modern browsers: Chrome, Edge, Safari 16+ and Firefox, desktop and mobile.

## 6. Approaches considered

| Approach | Trade-off |
|---|---|
| **A. Own realtime server (chosen)** — Next.js client + small Node/TypeScript WebSocket server that is the room's clock | Tightest sync, because we control clock measurement end to end. It's the best portfolio story, and it can go public later without a rewrite. Cost: one small server to run. |
| B. Managed backend (Supabase/Firebase realtime + storage) | Less code and nothing to host. But extra hops make clock sync looser and less predictable, and it shows less engineering. |
| C. Peer-to-peer WebRTC with the host's device as the clock | Almost no server. But the room dies when the host leaves, some networks block the connections, and phones are flaky. |

Lakshay picked **A** on 2026-12-01.

## 7. Architecture

A pnpm-workspaces monorepo, all TypeScript:

```
apps/web        Next.js (App Router) + Tailwind CSS + Framer Motion + Zustand
apps/server     Node 22, `ws` WebSocket server + small HTTP API (Fastify), Dockerfile
packages/core   Shared message schemas (zod), types, and pure logic:
                clock-sync math, room state reducer, spatial gain math
```

### 7.1 Clock sync (the heart)

- Each client runs NTP-style ping exchanges over the WebSocket. The client sends `t0`, the server stamps receive `t1` and send `t2`, and the client records `t3`.
  - `offset = ((t1 − t0) + (t2 − t3)) / 2`
  - `rtt = (t3 − t0) − (t2 − t1)`
- On join, the client sends a burst of about 10 pings and keeps a rolling window of about 20 samples. Its offset estimate is the median offset of the lowest-RTT third of samples. After the burst it re-pings every 2–5 s.
- The client maps server time to its audio clock (`AudioContext.currentTime`) using `performance.now()`. It accounts for output latency (`getOutputTimestamp` / `outputLatency`) where the browser provides it.
- Sync quality is reported to the server and shown in the people panel. It's derived from RTT and offset jitter.

### 7.2 Scheduled playback

- Every playback command goes to the server, which validates permission. The server picks `startAt = serverNow + lead`, where `lead` is about 2× the worst current RTT in the room, clamped between 300 and 1500 ms. It then broadcasts `{trackId, positionSec, startAtServerTime}`.
- Each client converts `startAt` to local audio-clock time and starts an `AudioBufferSourceNode` at that moment with the right offset into the track. A late joiner computes its position from the room's current play state.
- Tracks are fully downloaded and decoded (`decodeAudioData`) before they can play. The server waits until every device reports "ready" for a track, with a timeout, before allowing play. Devices that aren't ready yet join in when they are. The next track in the queue is pre-fetched.
- Drift: the client periodically compares where it should be with where it is. If the gap is more than 25 ms it reschedules smoothly.

### 7.3 Room state

- The server holds all room state in memory: members, host, permission mode, queue, play state, spatial positions, and chat. The core reducer is pure and shared, so it can be unit-tested.
- An empty room is deleted after 10 minutes, along with its uploaded files.
- Room codes are 6 characters from an unambiguous alphabet. Joining a code that doesn't exist shows "room not found".
- Reconnect: a dropped socket auto-reconnects with backoff and resumes as the same member. A per-device ID in localStorage makes that possible.

### 7.4 Spatial audio

- Each client's audio graph is `source → GainNode → destination`.
- The server stores the listener position and each device's position on a unit square. Devices are auto-placed in a circle, and the host (or anyone, in "everyone" mode) can drag them.
- `gain = clamp(1 − distance / falloff, floor, 1)`, applied with a short ramp to avoid clicks.

### 7.5 Phones, sleep and restarts (builder's calls)

- **Phones play with the screen on.** The room screen requests a Screen Wake Lock. When a hidden page becomes visible again, the client re-syncs and rejoins playback. Locked-screen and background playback are out of scope for v1, because iOS suspends Web Audio in the background.
- **A server restart loses rooms.** Active WebSocket traffic keeps the Render server awake, so it only sleeps once everyone has left. If it restarts mid-session, clients show "room ended, start a new one". Orphaned uploads are cleaned up by a bucket lifecycle rule (delete after 1 day).

## 8. Audio storage

Uploads go through a `Storage` interface with two adapters:
- **Local disk** for development and tests.
- **S3-compatible bucket** for production. The default is **Cloudflare R2**, whose free tier gives 10 GB and free egress. Cloudflare asks for a payment card on file to enable R2. Lakshay chose R2 on 2026-12-01.

The server hands the client a short-lived presigned upload URL. The client uploads straight to the bucket with a progress bar, then tells the server. Playback fetches come from presigned or public URLs. The server checks file type and size.

## 9. UI direction

The UI is an original visual identity for EarShare. Before any screens are built, Lakshay will see a mockup of the main screens (landing/join, room, room map) and approve it.

Screens:
- **Landing:** create a room, or enter a code; shows your name with a re-roll button.
- **Room:** now playing with big transport controls; the queue and uploads; the people panel; chat; the room map. On mobile these are tabs, and on desktop they're panels.
- **States:** server waking up, tap to enable sound, syncing, room not found, reconnecting.

## 10. Testing and verification

- Test-driven throughout.
- **Unit (Vitest):** sync math, the room reducer, spatial gain, schema validation.
- **Integration:** a real `ws` server with test clients, covering join/leave, permissions, the command → scheduled broadcast flow, and the host hand-off.
- **End-to-end (Playwright):** two browser contexts in one room, upload a fixture track, press play, and check that both contexts schedule the same server start time.
- **Manual check before calling it done:** two desktop browsers and one phone, listened to for echo.

## 11. Decided vs left to the builder

**Decided:** everything in §2–§8; the stack in §7; hosting in §5; Cloudflare R2 as the production store.

**Left to the builder:** exact component library choices within Tailwind; the name generator word lists; exact numeric tunings (lead time, drift threshold, ping cadence) inside the stated ranges; the internal module layout.
