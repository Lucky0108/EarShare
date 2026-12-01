'use client'
import { useEffect, useState } from 'react'
import { formatTime } from '@/lib/format'
import { useCan, useController, useRoomState } from './RoomContext'

/** Live position bar; dragging it seeks everyone. */
export function Progress() {
  const controller = useController()
  const can = useCan('playback')
  const play = useRoomState((s) => s.room?.play)
  const duration = useRoomState((s) => s.room?.queue.find((t) => t.id === s.room?.play.trackId)?.durationSec)
  const [now, setNow] = useState(0)
  const [drag, setDrag] = useState<number | null>(null)

  useEffect(() => {
    let raf = 0
    const tick = () => {
      setNow(controller.position())
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [controller, play])

  const max = duration ?? Math.max(now, 1)
  const value = Math.min(drag ?? now, max)
  const commit = () => {
    if (drag !== null) controller.seek(drag)
    setDrag(null)
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <input
        type="range"
        aria-label="Song position"
        min={0}
        max={max}
        step={0.1}
        value={value}
        disabled={!can || !play?.trackId}
        onChange={(e) => setDrag(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={() => setDrag(null)}
        style={{ ['--pct' as string]: `${(value / max) * 100}%` }}
        className="earshare-range h-[18px] w-full cursor-pointer appearance-none bg-transparent disabled:cursor-default"
      />
      <div className="flex justify-between text-xs text-muted tabular-nums">
        <span>{formatTime(value)}</span>
        <span>{formatTime(duration)}</span>
      </div>
    </div>
  )
}
