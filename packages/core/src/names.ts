export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const ROOM_CODE_LENGTH = 6

const ADJECTIVES = [
  'Amber', 'Breezy', 'Cosmic', 'Dusky', 'Electric', 'Fuzzy', 'Golden', 'Hazy', 'Indigo', 'Jazzy',
  'Kinetic', 'Lunar', 'Mellow', 'Neon', 'Opal', 'Plush', 'Quiet', 'Rusty', 'Silver', 'Tidal',
  'Upbeat', 'Velvet', 'Wild', 'Zesty', 'Bright', 'Coral', 'Drifting', 'Echoing', 'Floating', 'Glowing',
  'Humming', 'Lofty', 'Misty', 'Nimble', 'Polar', 'Radiant', 'Sunny', 'Twilight', 'Vivid', 'Woolly',
]

const NOUNS = [
  'Otter', 'Falcon', 'Willow', 'Comet', 'Lynx', 'Maple', 'Heron', 'Canyon', 'Panda', 'Harbor',
  'Fern', 'Koala', 'Meadow', 'Raven', 'Tiger', 'Orchid', 'Badger', 'Lagoon', 'Sparrow', 'Cedar',
  'Dolphin', 'Ember', 'Glacier', 'Hedgehog', 'Island', 'Jaguar', 'Lantern', 'Moth', 'Nebula', 'Owl',
  'Pebble', 'Quokka', 'Reef', 'Saturn', 'Tundra', 'Valley', 'Walrus', 'Yak', 'Zephyr', 'Bison',
]

function pick<T>(list: readonly T[], rng: () => number): T {
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))] as T
}

export function randomName(rng: () => number = Math.random): string {
  return `${pick(ADJECTIVES, rng)} ${pick(NOUNS, rng)}`
}

export function roomCode(rng: () => number = Math.random): string {
  let code = ''
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += pick(ROOM_CODE_ALPHABET.split(''), rng)
  return code
}
