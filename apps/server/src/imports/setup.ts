import { chmod, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Config } from '../config'
import type { RoomManager } from '../rooms/manager'
import type { Storage } from '../storage'
import { YtDlpFetcher, checkBinary } from './fetcher'
import { ImportService } from './service'

interface Deps {
  manager: RoomManager
  storage: Storage
  check?: typeof checkBinary
  log?: (msg: string) => void
}

/** Builds the import service, or returns undefined when imports are off or the programs are missing. */
export async function resolveImports(cfg: Config, deps: Deps): Promise<{ service: ImportService; cookiesFile?: string } | undefined> {
  const { imports } = cfg
  const check = deps.check ?? checkBinary
  const log = deps.log ?? ((msg: string) => console.warn(msg))
  if (!imports.enabled) return undefined
  const [ytdlp, ffmpeg] = await Promise.all([check(imports.ytdlpPath, ['--version']), check(imports.ffmpegPath, ['-version'])])
  if (!ytdlp || !ffmpeg) {
    log(`Link imports are off: ${!ytdlp ? imports.ytdlpPath : imports.ffmpegPath} was not found.`)
    return undefined
  }
  let cookiesFile: string | undefined
  if (imports.cookiesB64) {
    cookiesFile = join(await mkdtemp(join(tmpdir(), 'earshare-cookies-')), 'cookies.txt')
    await writeFile(cookiesFile, Buffer.from(imports.cookiesB64, 'base64'), { mode: 0o600 })
    await chmod(cookiesFile, 0o600)
  }
  const fetcher = new YtDlpFetcher({ ytdlpPath: imports.ytdlpPath, ffmpegPath: imports.ffmpegPath, cookiesFile, proxy: imports.proxy })
  return { service: new ImportService(deps.manager, deps.storage, fetcher), cookiesFile }
}
