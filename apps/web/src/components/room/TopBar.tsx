'use client'
import { useState } from 'react'
import { Logo, LogoMark } from '../Logo'
import { IconShare } from '../icons'
import { useController, useIsHost, useRoomState } from './RoomContext'

export function SyncBadge() {
  const connection = useRoomState((s) => s.connection)
  const me = useRoomState((s) => s.room?.members.find((m) => m.id === s.memberId))
  if (connection !== 'open') {
    return (
      <span className="flex h-8 items-center gap-2 rounded-full bg-warn/14 px-3 text-[13px] font-semibold text-warn">
        <span className="size-2 rounded-full bg-warn" />Reconnecting…
      </span>
    )
  }
  if (!me?.quality) {
    return (
      <span className="flex h-8 items-center gap-2 rounded-full bg-peer/14 px-3 text-[13px] font-semibold text-peer">
        <span className="size-2 animate-pulse rounded-full bg-peer" />Syncing clock…
      </span>
    )
  }
  const tone = me.quality === 'good' ? 'bg-accent/12 text-accent' : me.quality === 'ok' ? 'bg-warn/14 text-warn' : 'bg-danger/14 text-danger'
  const dot = me.quality === 'good' ? 'bg-accent' : me.quality === 'ok' ? 'bg-warn' : 'bg-danger'
  const label = me.quality === 'poor' ? 'Weak sync' : 'In sync'
  return (
    <span className={`flex h-8 items-center gap-2 rounded-full px-3 text-[13px] font-semibold ${tone}`}>
      <span className={`size-2 rounded-full ${dot}`} />{label} · {Math.round(me.rtt ?? 0)} ms
    </span>
  )
}

export function ShareCode() {
  const code = useRoomState((s) => s.room?.code ?? '')
  const [copied, setCopied] = useState(false)
  const share = async () => {
    const url = `${window.location.origin}/r/${code}`
    try {
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Join my EarShare room', url })
      else {
        await navigator.clipboard.writeText(url)
        setCopied(true)
        setTimeout(() => setCopied(false), 1800)
      }
    } catch {
      // Share sheet dismissed.
    }
  }
  return (
    <button type="button" onClick={share} aria-label={`Room ${code}. Share the link`}
      className="flex h-11 items-center gap-2.5 rounded-[12px] border border-line bg-surface px-3.5 transition hover:border-line-strong">
      <span className="hidden text-xs text-muted sm:inline">Room</span>
      <span className="font-display font-semibold tracking-[0.2em]">{code}</span>
      <span className="flex items-center gap-1 text-[13px] font-semibold text-accent">
        <IconShare />
        <span className="hidden sm:inline">{copied ? 'Copied!' : 'Copy link'}</span>
      </span>
    </button>
  )
}

export function ModeToggle() {
  const controller = useController()
  const isHost = useIsHost()
  const mode = useRoomState((s) => s.room?.mode)
  if (!isHost) {
    return <span className="text-[13px] text-muted">{mode === 'host' ? 'Host is in control' : 'Everyone can control'}</span>
  }
  const option = (value: 'everyone' | 'host', label: string) => (
    <button type="button" aria-pressed={mode === value} onClick={() => controller.setMode(value)}
      className={`h-9 rounded-[9px] px-3.5 text-[13px] transition ${mode === value ? 'bg-line font-semibold text-text' : 'text-muted hover:text-text'}`}>
      {label}
    </button>
  )
  return (
    <div role="group" aria-label="Who can control playback" className="flex rounded-[12px] border border-line bg-surface p-1">
      {option('everyone', 'Everyone controls')}
      {option('host', 'Host only')}
    </div>
  )
}

export function TopBar() {
  return (
    <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 lg:px-7 lg:py-[18px]">
      <div className="flex items-center gap-5">
        <a href="/" aria-label="EarShare home" className="hidden lg:block"><Logo size={28} /></a>
        <a href="/" aria-label="EarShare home" className="lg:hidden"><LogoMark size={28} /></a>
        <ShareCode />
      </div>
      <div className="flex items-center gap-4">
        <div className="hidden lg:block"><ModeToggle /></div>
        <SyncBadge />
      </div>
    </header>
  )
}
