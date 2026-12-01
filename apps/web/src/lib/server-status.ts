'use client'
import { useEffect, useState } from 'react'

export type ServerStatus = 'checking' | 'waking' | 'up'

const WAKING_AFTER_MS = 1500
const POLL_MS = 3000

export interface ServerInfo {
  status: ServerStatus
  /** Whether the server can add songs from links. */
  imports: boolean
}

/** The free server sleeps when idle; this tracks whether it has woken up yet, and what it supports. */
export function useServerStatus(serverUrl: string, fetchImpl: typeof fetch = (...a) => fetch(...a)): ServerInfo {
  const [status, setStatus] = useState<ServerStatus>('checking')
  const [imports, setImports] = useState(false)

  useEffect(() => {
    let cancelled = false
    let pollTimer: ReturnType<typeof setTimeout> | undefined
    const wakingTimer = setTimeout(() => !cancelled && setStatus((s) => (s === 'up' ? s : 'waking')), WAKING_AFTER_MS)

    const check = async () => {
      try {
        const res = await fetchImpl(`${serverUrl.replace(/\/$/, '')}/health`, { cache: 'no-store' })
        if (res.ok && !cancelled) {
          const body = (await res.json().catch(() => ({}))) as { imports?: unknown }
          if (cancelled) return
          clearTimeout(wakingTimer)
          setImports(body.imports === true)
          return setStatus('up')
        }
      } catch {
        // Still asleep or unreachable: try again shortly.
      }
      if (!cancelled) pollTimer = setTimeout(check, POLL_MS)
    }
    void check()

    return () => {
      cancelled = true
      clearTimeout(wakingTimer)
      clearTimeout(pollTimer)
    }
  }, [serverUrl, fetchImpl])

  return { status, imports }
}
