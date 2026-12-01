import { describe, expect, test } from 'vitest'
import { normalizeCode } from '@/lib/room-code'

describe('normalizeCode', () => {
  test('uppercases and keeps only room-code characters', () => expect(normalizeCode('k7q-m 2x')).toBe('K7QM2X'))
  test('drops look-alike characters that are never in codes', () => expect(normalizeCode('O0I1L')).toBe(''))
  test('caps at 6 characters', () => expect(normalizeCode('ABCDEFGHJ')).toBe('ABCDEF'))
})
