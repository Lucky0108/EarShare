import { describe, expect, test } from 'vitest'
import { randomName, roomCode, ROOM_CODE_ALPHABET } from '../src/names'

describe('roomCode', () => {
  test('is 6 chars from the unambiguous alphabet', () => {
    for (let i = 0; i < 200; i++) expect(roomCode()).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/)
  })
  test('alphabet excludes look-alike characters', () => {
    expect(ROOM_CODE_ALPHABET).not.toMatch(/[01ILO]/)
  })
})

describe('randomName', () => {
  test('is deterministic for a seeded rng', () => {
    const rng = () => 0.42
    expect(randomName(rng)).toBe(randomName(rng))
  })
  test('is two capitalised words', () => {
    for (let i = 0; i < 50; i++) expect(randomName()).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
  })
})
