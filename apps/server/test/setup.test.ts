import { afterEach, describe, expect, test } from 'vitest'
import { readFile, stat } from 'node:fs/promises'
import { loadConfig } from '../src/config'
import { resolveImports } from '../src/imports/setup'
import { RoomManager } from '../src/rooms/manager'
import { LocalStorage } from '../src/storage/local'

describe('resolveImports', () => {
  const manager = new RoomManager(new LocalStorage('/tmp/earshare-setup-test', 'http://x'))
  const storage = new LocalStorage('/tmp/earshare-setup-test', 'http://x')
  afterEach(() => manager.dispose())

  test('turns imports off, without throwing, when a program is missing', async () => {
    const result = await resolveImports(loadConfig({}), { manager, storage, check: async () => false, log: () => {} })
    expect(result).toBeUndefined()
  })

  test('does not look for programs when imports are switched off', async () => {
    let checked = false
    const result = await resolveImports(loadConfig({ LINK_IMPORTS: 'off' }), { manager, storage, check: async () => { checked = true; return true }, log: () => {} })
    expect(result).toBeUndefined()
    expect(checked).toBe(false)
  })

  test('writes the cookies to a private file and hands its path to the fetcher', async () => {
    const cfg = loadConfig({ YTDLP_COOKIES: Buffer.from('# Netscape HTTP Cookie File\n').toString('base64') })
    const result = await resolveImports(cfg, { manager, storage, check: async () => true, log: () => {} })
    expect(result?.service).toBeDefined()
    const file = result!.cookiesFile!
    expect(await readFile(file, 'utf8')).toBe('# Netscape HTTP Cookie File\n')
    expect((await stat(file)).mode & 0o777).toBe(0o600)
  })
})
