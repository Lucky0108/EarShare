import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@earshare/core'

export function normalizeCode(input: string): string {
  return [...input.toUpperCase()].filter((c) => ROOM_CODE_ALPHABET.includes(c)).join('').slice(0, ROOM_CODE_LENGTH)
}
