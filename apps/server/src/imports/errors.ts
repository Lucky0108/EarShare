export type ImportErrorKind = 'bad_link' | 'unavailable' | 'sign_in' | 'live' | 'too_long' | 'blocked' | 'failed'

const MESSAGES: Record<ImportErrorKind, string> = {
  bad_link: "That doesn't look like a YouTube link.",
  unavailable: "That video isn't available.",
  sign_in: "That video needs a sign-in, so it can't be added.",
  live: "Live streams can't be added.",
  too_long: "That's too long. Songs can be up to 20 minutes.",
  blocked: 'YouTube is blocking the server right now. Try again later.',
  failed: "Couldn't fetch that song. Try again.",
}

export const importErrorMessage = (kind: ImportErrorKind): string => MESSAGES[kind]

/** A fetch failure people can be told about; `detail` is the raw cause, for the server log only. */
export class ImportError extends Error {
  constructor(readonly kind: ImportErrorKind, readonly detail = '') {
    super(MESSAGES[kind])
    this.name = 'ImportError'
  }
}

/** Maps yt-dlp's error output to the reason shown to people. Order matters: an age check also says "Sign in". */
export function classifyYtDlpError(stderr: string): ImportErrorKind {
  if (/confirm your age|age-restricted|members-only|join this channel/i.test(stderr)) return 'sign_in'
  if (/not a bot|HTTP Error 429|HTTP Error 403|Sign in to confirm/i.test(stderr)) return 'blocked'
  if (/Private video|Video unavailable|video is unavailable|has been removed|not made this video available in your country|not available in your country/i.test(stderr)) return 'unavailable'
  if (/larger than max-filesize/i.test(stderr)) return 'too_long'
  return 'failed'
}
