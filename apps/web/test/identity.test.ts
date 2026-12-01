import { afterEach, describe, expect, test, vi } from 'vitest'
import { getDeviceId, getName, rerollName, setName } from '@/lib/identity'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('identity', () => {
  test('deviceId is stable across calls', () => {
    const a = getDeviceId()
    expect(a).toMatch(/^[0-9a-f-]{36}$/)
    expect(getDeviceId()).toBe(a)
  })
  test('name defaults to a random two-word name and persists', () => {
    const n = getName()
    expect(n).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
    expect(getName()).toBe(n)
  })
  test('reroll changes the name and persists it', () => {
    const before = getName()
    let after = rerollName()
    for (let i = 0; i < 10 && after === before; i++) after = rerollName()
    expect(after).not.toBe(before)
    expect(getName()).toBe(after)
  })
  test('setName trims and caps at 40 chars', () => {
    setName('  ' + 'x'.repeat(50) + '  ')
    expect(getName()).toBe('x'.repeat(40))
  })
  test('keeps the name and device id saved under the old app name', () => {
    localStorage.setItem('musync.name', 'Old Name')
    localStorage.setItem('musync.deviceId', '11111111-2222-4333-8444-555555555555')
    expect(getName()).toBe('Old Name')
    expect(getDeviceId()).toBe('11111111-2222-4333-8444-555555555555')
    expect(localStorage.getItem('earshare.name')).toBe('Old Name')
  })
  test('works when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    const id = getDeviceId()
    expect(id).toBeTruthy()
    expect(getDeviceId()).toBe(id)
    expect(getName()).toBeTruthy()
  })
})
