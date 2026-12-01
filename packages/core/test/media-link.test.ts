import { describe, expect, test } from 'vitest'
import { canonicalVideoUrl, parseMediaLink } from '../src/media-link'

const ID = 'dQw4w9WgXcQ'

describe('parseMediaLink', () => {
  test.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `  https://youtube.com/watch?v=${ID}&list=PLx&index=3  `,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}&si=abc`,
    `https://youtu.be/${ID}?t=42`,
    `youtu.be/${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
  ])('finds the video id in %s', (input) => {
    expect(parseMediaLink(input)).toEqual({ videoId: ID })
  })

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
  ])('rejects %s', (input) => {
    expect(parseMediaLink(input)).toBeNull()
  })
})

test('canonicalVideoUrl builds the plain watch URL', () => {
  expect(canonicalVideoUrl(ID)).toBe(`https://www.youtube.com/watch?v=${ID}`)
})
