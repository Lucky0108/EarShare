import { describe, expect, test } from 'vitest'
import { validateUpload, MAX_UPLOAD_BYTES } from '../src/upload'

describe('validateUpload', () => {
  test('accepts an mp3 under the limit', () => expect(validateUpload('audio/mpeg', 5_000_000)).toBeNull())
  test('accepts exactly 30 MB', () => expect(validateUpload('audio/flac', 30 * 1024 * 1024)).toBeNull())
  test('rejects over 30 MB', () => expect(validateUpload('audio/mpeg', MAX_UPLOAD_BYTES + 1)).toMatch(/30 MB/))
  test('rejects non-audio', () => expect(validateUpload('text/plain', 10)).toMatch(/audio/i))
  test('ignores content-type parameters and case', () => expect(validateUpload('Audio/MPEG; charset=x', 10)).toBeNull())
  test('rejects empty files', () => expect(validateUpload('audio/mpeg', 0)).not.toBeNull())
})
