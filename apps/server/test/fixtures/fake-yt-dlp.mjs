#!/usr/bin/env node
// Test double for the yt-dlp command line. Behaviour is picked with FAKE_YTDLP_MODE.
import { spawn } from 'node:child_process'
import { appendFileSync, copyFileSync, writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
if (process.env.FAKE_YTDLP_LOG) appendFileSync(process.env.FAKE_YTDLP_LOG, JSON.stringify(args) + '\n')
if (args[0] === '--version') { console.log('2026.11.01'); process.exit(0) }

const mode = process.env.FAKE_YTDLP_MODE ?? 'ok'
const fail = (msg) => { process.stderr.write(msg + '\n'); process.exit(1) }

if (mode === 'hang') setInterval(() => {}, 1000)
else if (mode === 'hang-child') {
  // Like a one-file bundle: a second process inherits our output pipes and outlives us.
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: ['ignore', 'inherit', 'inherit'] })
  if (process.env.FAKE_YTDLP_PIDFILE) writeFileSync(process.env.FAKE_YTDLP_PIDFILE, String(child.pid))
  setInterval(() => {}, 1000)
}
else if (mode === 'max-filesize') console.log('[download] File is larger than max-filesize (40000000 bytes > 31457280 bytes). Aborting.')
else if (mode === 'bot') fail('ERROR: [youtube] x: Sign in to confirm you’re not a bot')
else if (mode === 'age') fail('ERROR: [youtube] x: Sign in to confirm your age')
else if (mode === 'gone') fail('ERROR: [youtube] x: Video unavailable')
else if (args.includes('-J')) {
  const info = { title: 'Test Song', duration: 61, live_status: 'not_live' }
  if (mode === 'live') info.live_status = 'is_live'
  if (mode === 'long') info.duration = 1500
  if (mode === 'preview') info.formats = [{ format_id: 'hls_mp3_1_0_preview', format_note: 'Preview' }]
  if (mode === 'playlist') { info._type = 'playlist'; info.entries = [] }
  console.log(JSON.stringify(info))
} else {
  const out = args[args.indexOf('-o') + 1].replace('%(ext)s', 'm4a')
  if (process.env.FAKE_YTDLP_AUDIO) copyFileSync(process.env.FAKE_YTDLP_AUDIO, out)
  else writeFileSync(out, Buffer.alloc(2048))
}
