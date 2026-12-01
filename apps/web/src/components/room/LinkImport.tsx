'use client'
import { useState } from 'react'
import { parseMediaLink } from '@earshare/core'
import { useCan, useController, useRoomContext, useRoomState } from './RoomContext'

const BAD_LINK = "That doesn't look like a YouTube or SoundCloud link."

/** A field for pasting a video link; the server fetches the audio and queues it. */
export function LinkImport() {
  const { importsEnabled, store } = useRoomContext()
  const controller = useController()
  const can = useCan('upload')
  const rejected = useRoomState((s) => (s.error?.code === 'IMPORT_REJECTED' ? s.error.message : null))
  const [url, setUrl] = useState('')
  const [problem, setProblem] = useState<string | null>(null)

  if (!importsEnabled || !can) return null

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (rejected) store.setState({ error: null })
    if (!parseMediaLink(url)) return setProblem(BAD_LINK)
    setProblem(null)
    controller.importLink(url.trim())
    setUrl('')
  }

  const message = problem ?? rejected
  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <div className="flex gap-2">
        <input type="text" inputMode="url" autoComplete="off" spellCheck={false} value={url}
          onChange={(e) => { setUrl(e.target.value); setProblem(null) }}
          placeholder="Paste a YouTube or SoundCloud link" aria-label="Song link"
          className="h-11 min-w-0 flex-1 rounded-[14px] border border-line bg-surface px-3.5 text-sm placeholder:text-faint focus:border-accent focus:outline-none" />
        <button type="submit" disabled={!url.trim()}
          className="h-11 rounded-[14px] bg-accent px-4 text-sm font-semibold text-ink disabled:opacity-40">Add</button>
      </div>
      {message && <p role="alert" className="px-1 text-xs text-danger">{message}</p>}
    </form>
  )
}
