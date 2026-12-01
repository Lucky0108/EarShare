'use client'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { EMPTY, useRoomState, useController } from './RoomContext'
import { ReactionBar } from './Reactions'

const MAX = 500
const NAME_COLORS = ['text-peer', 'text-accent', 'text-warn', 'text-[#5CE1E6]', 'text-[#FF8A5C]']

export function Chat() {
  const controller = useController()
  const chat = useRoomState((s) => s.room?.chat ?? EMPTY)
  const members = useRoomState((s) => s.room?.members ?? EMPTY)
  const [text, setText] = useState('')
  const list = useRef<HTMLDivElement>(null)

  const colors = useMemo(() => Object.fromEntries(members.map((m, i) => [m.id, NAME_COLORS[i % NAME_COLORS.length]])), [members])
  const names = useMemo(() => Object.fromEntries(members.map((m) => [m.id, m.name])), [members])

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [chat.length])

  const send = (e: FormEvent) => {
    e.preventDefault()
    const clean = text.trim()
    if (!clean || clean.length > MAX) return
    controller.chat(clean)
    setText('')
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <h2 className="font-display text-xl font-semibold">Chat</h2>
      <div ref={list} className="flex min-h-[120px] flex-1 flex-col gap-2.5 overflow-y-auto text-sm leading-snug">
        {chat.length === 0 && <p className="mt-auto text-muted">Say hi to the room.</p>}
        {chat.map((m) => (
          <p key={m.id} className="first:mt-auto">
            <strong className={`font-semibold ${colors[m.memberId] ?? 'text-muted'}`}>{names[m.memberId] ?? 'Someone'}</strong>{' '}
            <span className="break-words text-[#D6D4CC]">{m.text}</span>
          </p>
        ))}
      </div>
      <ReactionBar />
      <form onSubmit={send} className="flex gap-2">
        <label htmlFor="chat-input" className="sr-only">Message</label>
        <input id="chat-input" value={text} maxLength={MAX} onChange={(e) => setText(e.target.value)} placeholder="Say something…" autoComplete="off"
          className="h-11 min-w-0 flex-1 rounded-[12px] border border-line-strong bg-ink px-3.5 text-sm placeholder:text-faint" />
        <button type="submit" disabled={!text.trim()} className="h-11 rounded-[12px] bg-surface-2 px-4 text-sm font-semibold transition enabled:hover:bg-line disabled:opacity-40">Send</button>
      </form>
    </div>
  )
}
