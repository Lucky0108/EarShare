import { describe, expect, test } from 'vitest'
import { parseMediaLink } from '../src/media-link'

const ID = 'dQw4w9WgXcQ'
const YT = { source: 'youtube', id: ID, url: `https://www.youtube.com/watch?v=${ID}`, short: false }

describe('parseMediaLink: YouTube', () => {
  test.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `  https://youtube.com/watch?v=${ID}&list=PLx&index=3  `,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}&si=abc`,
    `https://youtu.be/${ID}?t=42`,
    `youtu.be/${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
  ])('finds the video in %s', (input) => {
    expect(parseMediaLink(input)).toEqual(YT)
  })
})

describe('parseMediaLink: SoundCloud', () => {
  test.each([
    ['https://soundcloud.com/odesza/a-moment-apart', 'odesza/a-moment-apart'],
    ['https://soundcloud.com/odesza/a-moment-apart?si=abc123&utm_source=clipboard', 'odesza/a-moment-apart'],
    ['https://m.soundcloud.com/odesza/a-moment-apart/', 'odesza/a-moment-apart'],
    ['www.soundcloud.com/odesza/a-moment-apart?in=odesza/sets/live', 'odesza/a-moment-apart'],
    ['https://soundcloud.com/some_user-1/track-name_2/s-AbC123xyz', 'some_user-1/track-name_2/s-AbC123xyz'],
  ])('finds the track in %s', (input, id) => {
    expect(parseMediaLink(input)).toEqual({ source: 'soundcloud', id, url: `https://soundcloud.com/${id}`, short: false })
  })

  test('recognises a short share link, to be resolved later', () => {
    expect(parseMediaLink('https://on.soundcloud.com/AbC12xYz')).toEqual({ source: 'soundcloud', id: 'AbC12xYz', url: 'https://on.soundcloud.com/AbC12xYz', short: true })
  })
})

describe('parseMediaLink: refused', () => {
  test.each([
    '',
    'hello',
    '--exec rm -rf /',
    `https://evil.com/watch?v=${ID}`,
    `https://youtube.com.evil.com/watch?v=${ID}`,
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/playlist?list=PLx',
    `https://www.youtube.com/watch?v=${ID};ls`,
    `ftp://youtube.com/watch?v=${ID}`,
    'https://soundcloud.com/odesza',
    'https://soundcloud.com/odesza/sets/live-at-the-gorge',
    'https://soundcloud.com/odesza/likes',
    'https://soundcloud.com/discover/sets/charts-top',
    'https://soundcloud.com/odesza/a-moment-apart/extra',
    'https://soundcloud.com/odesza/a%20moment',
    'https://soundcloud.com.evil.com/odesza/a-moment-apart',
    'https://on.soundcloud.com/',
    'https://on.soundcloud.com/a/b',
  ])('rejects %s', (input) => {
    expect(parseMediaLink(input)).toBeNull()
  })
})
