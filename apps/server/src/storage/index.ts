import type { Config } from '../config'
import { LocalStorage } from './local'
import { S3Storage } from './s3'
import type { Storage } from './types'

export function createStorage(cfg: Config): Storage {
  return cfg.storage.kind === 's3' ? new S3Storage(cfg.storage) : new LocalStorage(cfg.storage.dir, cfg.publicUrl)
}
export * from './types'
export { LocalStorage, S3Storage }
