'use client'
import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { gainFor, type Point } from '@earshare/core'
import { IconDevice } from '../icons'
import { EMPTY, useCan, useController, useRoomState } from './RoomContext'

const SEND_EVERY_MS = 50
const NUDGE = 0.05
const clamp = (v: number) => Math.min(1, Math.max(0, Math.round(v * 1000) / 1000))

function useDrag(onMove: (p: Point) => void) {
  const area = useRef<HTMLDivElement>(null)
  const lastSent = useRef(0)
  const dragging = useRef(false)
  const toPoint = (e: PointerEvent) => {
    const r = area.current!.getBoundingClientRect()
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }
  }
  const handlers = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      dragging.current = true
      e.currentTarget.setPointerCapture?.(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (!dragging.current) return
      const now = performance.now()
      if (now - lastSent.current < SEND_EVERY_MS) return
      lastSent.current = now
      onMove(toPoint(e))
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      if (!dragging.current) return
      dragging.current = false
      e.currentTarget.releasePointerCapture?.(e.pointerId)
      onMove(toPoint(e))
    },
  }
  return { area, handlers }
}

function nudge(e: KeyboardEvent, p: Point, move: (p: Point) => void) {
  const d: Record<string, [number, number]> = { ArrowLeft: [-NUDGE, 0], ArrowRight: [NUDGE, 0], ArrowUp: [0, -NUDGE], ArrowDown: [0, NUDGE] }
  const step = d[e.key]
  if (!step) return
  e.preventDefault()
  move({ x: clamp(p.x + step[0]), y: clamp(p.y + step[1]) })
}

const pct = (v: number) => `${v * 100}%`

export function RoomMap() {
  const controller = useController()
  const can = useCan('spatial')
  const spatial = useRoomState((s) => s.room?.spatial)
  const members = useRoomState((s) => s.room?.members ?? EMPTY)
  const me = useRoomState((s) => s.memberId)
  const listenerDrag = useDrag(controller.moveListener)
  const draggingDevice = useRef<string | null>(null)
  const deviceDrag = useDrag((p) => draggingDevice.current && controller.moveDevice(draggingDevice.current, p))
  if (!spatial) return null
  const { listener, enabled } = spatial

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h2 className="font-display text-[26px] font-bold tracking-tight">Room map</h2>
          <p className="text-sm leading-normal text-muted">Drag the glowing listener. Devices close to it play louder, far ones fade out.</p>
        </div>
        <button type="button" role="switch" aria-checked={enabled} aria-label="Spatial audio" disabled={!can}
          onClick={() => controller.setSpatial(!enabled)}
          className={`relative mt-1 h-[28px] w-[48px] shrink-0 rounded-full transition disabled:opacity-40 ${enabled ? 'bg-accent' : 'bg-line'}`}>
          <span className={`absolute top-[3px] size-[22px] rounded-full bg-ink transition-all ${enabled ? 'left-[23px]' : 'left-[3px]'}`} />
        </button>
      </div>

      <div ref={(el) => { listenerDrag.area.current = el; deviceDrag.area.current = el }} data-testid="room-map"
        className={`relative aspect-square w-full touch-none overflow-hidden rounded-[28px] border border-line bg-surface ${enabled ? '' : 'opacity-60'}`}
        style={{ backgroundImage: 'linear-gradient(#20233A 1px, transparent 1px), linear-gradient(90deg, #20233A 1px, transparent 1px)', backgroundSize: '10% 10%' }}>
        <div aria-hidden="true" className="pointer-events-none absolute size-[40%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-accent/50 bg-accent/10"
          style={{ left: pct(listener.x), top: pct(listener.y) }} />

        {members.map((m) => {
          const pos = spatial.positions[m.id]
          if (!pos) return null
          const gain = enabled ? gainFor(pos, listener) : 1
          const mine = m.id === me
          return (
            <div key={m.id} className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5" style={{ left: pct(pos.x), top: pct(pos.y), opacity: m.connected ? 1 : 0.5 }}>
              <button type="button" disabled={!can} aria-label={`Move ${mine ? 'your device' : m.name}`}
                onPointerDown={(e) => { draggingDevice.current = m.id; deviceDrag.handlers.onPointerDown(e) }}
                onPointerMove={deviceDrag.handlers.onPointerMove}
                onPointerUp={deviceDrag.handlers.onPointerUp}
                onKeyDown={(e) => nudge(e, pos, (p) => controller.moveDevice(m.id, p))}
                className={`flex size-10 items-center justify-center rounded-[12px] border-2 bg-surface-2 ${mine ? 'border-text text-text' : 'border-peer text-peer'} ${can ? 'cursor-grab active:cursor-grabbing' : ''}`}>
                <IconDevice />
              </button>
              <span className={`whitespace-nowrap text-xs ${mine ? 'font-semibold' : 'text-muted'}`}>{mine ? 'You' : m.name} · {Math.round(gain * 100)}%</span>
            </div>
          )
        })}

        <button type="button" aria-label="Listener. Drag or use arrow keys to move" disabled={!can}
          {...listenerDrag.handlers}
          onKeyDown={(e) => nudge(e, listener, controller.moveListener)}
          className="absolute size-9 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full bg-accent shadow-[0_0_0_8px_rgba(200,242,90,0.2)] active:cursor-grabbing disabled:cursor-default"
          style={{ left: pct(listener.x), top: pct(listener.y) }} />
      </div>
      {!can && <p className="text-[13px] text-muted">The host controls the room map right now.</p>}
    </div>
  )
}
