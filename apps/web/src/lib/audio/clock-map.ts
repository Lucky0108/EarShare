/**
 * Converts a server-clock instant (ms) to the AudioContext clock (s).
 * offset: server clock minus client clock (ms). clientNow: client epoch ms at
 * the same instant audioNow was read. outputLatency: seconds between scheduling
 * a sample and it leaving the speaker.
 */
export function serverToAudioTime(serverTime: number, offset: number, clientNow: number, audioNow: number, outputLatency = 0): number {
  return audioNow + (serverTime - offset - clientNow) / 1000 - outputLatency
}

/** Inverse of serverToAudioTime. */
export function audioToServerTime(audioTime: number, offset: number, clientNow: number, audioNow: number, outputLatency = 0): number {
  return clientNow + offset + (audioTime + outputLatency - audioNow) * 1000
}
