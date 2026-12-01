'use client'
import { useState } from 'react'
import { IconSound } from '../icons'
import { useController, useRoomState } from './RoomContext'

export function TapToEnable() {
  const controller = useController()
  const unlocked = useRoomState((s) => s.audioUnlocked)
  const [failed, setFailed] = useState(false)
  if (unlocked) return null
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/85 p-4 backdrop-blur-sm">
      <div className="flex max-w-sm flex-col items-center gap-5 rounded-3xl border border-line bg-surface p-8 text-center">
        <button type="button" aria-label="Turn on sound" onClick={async () => setFailed(!(await controller.unlockAudio()))}
          className="flex size-28 items-center justify-center rounded-full bg-accent text-ink shadow-[0_0_0_14px_rgba(200,242,90,0.14)] transition active:scale-95">
          <IconSound />
        </button>
        <h2 className="font-display text-[22px] font-semibold">Tap to turn on sound</h2>
        <p className="text-sm leading-normal text-muted">
          {failed ? 'Your browser blocked audio. Tap again, or check that this tab is not muted.' : 'Browsers need one tap before a page can play audio. Keep this screen on while you listen.'}
        </p>
      </div>
    </div>
  )
}
