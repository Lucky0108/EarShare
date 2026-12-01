import { randomName } from '@earshare/core'

const DEVICE_KEY = 'earshare.deviceId'
const NAME_KEY = 'earshare.name'
// Keys from before the rename, read once so people keep their name and device id.
const LEGACY_PREFIX = 'musync.'
const memory = new Map<string, string>()

function read(key: string): string | null {
  try {
    const v = localStorage.getItem(key)
    if (v !== null) return v
    const legacy = localStorage.getItem(LEGACY_PREFIX + key.slice(key.indexOf('.') + 1))
    if (legacy !== null) {
      localStorage.setItem(key, legacy)
      return legacy
    }
  } catch {
    // Storage blocked (private mode, sandboxed frame): fall back to memory.
  }
  return memory.get(key) ?? null
}

function write(key: string, value: string) {
  memory.set(key, value)
  try {
    localStorage.setItem(key, value)
  } catch {
    // Memory copy is enough for this tab.
  }
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

/** A per-browser id so a refreshed or reconnecting tab rejoins as the same member. */
export function getDeviceId(): string {
  let id = read(DEVICE_KEY)
  if (!id) write(DEVICE_KEY, (id = uuid()))
  return id
}

export function getName(): string {
  let name = read(NAME_KEY)
  if (!name) write(NAME_KEY, (name = randomName()))
  return name
}

export function setName(name: string): string {
  const clean = name.trim().slice(0, 40) || randomName()
  write(NAME_KEY, clean)
  return clean
}

export function rerollName(): string {
  const current = read(NAME_KEY)
  let next = randomName()
  for (let i = 0; i < 5 && next === current; i++) next = randomName()
  return setName(next)
}
