'use client'
import { useCan, useController, useRoomState } from './RoomContext'

export const REACTIONS: Array<{ emoji: string; label: string }> = [
  { emoji: '🔥', label: 'fire' },
  { emoji: '❤️', label: 'a heart' },
  { emoji: '🎉', label: 'party' },
  { emoji: '👏', label: 'applause' },
  { emoji: '🙌', label: 'raised hands' },
]

export function ReactionBar() {
  const controller = useController()
  const can = useCan('chat')
  return (
    <div className="flex gap-2">
      {REACTIONS.map((r) => (
        <button key={r.emoji} type="button" aria-label={`React with ${r.label}`} disabled={!can} onClick={() => controller.react(r.emoji)}
          className="flex size-11 items-center justify-center rounded-[12px] border border-line bg-surface text-lg transition hover:border-line-strong active:scale-90">
          <span aria-hidden="true">{r.emoji}</span>
        </button>
      ))}
    </div>
  )
}

export function FloatingReactions() {
  const reactions = useRoomState((s) => s.reactions)
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-30 h-0">
      {reactions.map((r) => (
        <span key={r.id} className="absolute bottom-0 animate-float-up text-4xl" style={{ left: `${15 + ((r.id * 37) % 70)}%` }}>{r.emoji}</span>
      ))}
    </div>
  )
}

export function Reactions() {
  return (
    <>
      <ReactionBar />
      <FloatingReactions />
    </>
  )
}
