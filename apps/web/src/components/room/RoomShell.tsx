'use client'
import { useState, type ReactNode } from 'react'
import { IconChat, IconMap, IconPeople, IconPlayerTab, IconQueue } from '../icons'
import { NowPlaying } from './NowPlaying'
import { People } from './People'
import { Progress } from './Progress'
import { Queue } from './Queue'
import { TapToEnable } from './TapToEnable'
import { ModeToggle, TopBar } from './TopBar'
import { Transport } from './Transport'

export type Tab = 'player' | 'queue' | 'people' | 'map' | 'chat'

export interface ShellSlots {
  map?: ReactNode
  chat?: ReactNode
  overlay?: ReactNode
}

const TABS: Array<{ id: Tab; label: string; icon: ReactNode }> = [
  { id: 'player', label: 'Player', icon: <IconPlayerTab /> },
  { id: 'queue', label: 'Queue', icon: <IconQueue /> },
  { id: 'people', label: 'People', icon: <IconPeople /> },
  { id: 'map', label: 'Map', icon: <IconMap /> },
  { id: 'chat', label: 'Chat', icon: <IconChat /> },
]

function Player({ size }: { size: number }) {
  return (
    <div className="flex w-full flex-col items-center gap-7">
      <NowPlaying size={size} />
      <div className="w-full max-w-[560px]"><Progress /></div>
      <Transport big />
    </div>
  )
}

export function RoomShell({ map, chat, overlay }: ShellSlots) {
  const [tab, setTab] = useState<Tab>('player')
  const [centre, setCentre] = useState<'player' | 'map'>('player')

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <TopBar />
      <TapToEnable />
      {overlay}

      {/* Desktop: three columns */}
      <div className="hidden min-h-0 flex-1 lg:grid lg:grid-cols-[340px_minmax(0,1fr)_360px]">
        <aside aria-label="Queue" className="overflow-y-auto border-r border-line p-6"><Queue /></aside>
        <main className="flex min-h-0 flex-col items-center gap-6 overflow-y-auto px-14 py-6">
          <div role="tablist" aria-label="Centre view" className="flex rounded-[12px] border border-line bg-surface p-1">
            {(['player', 'map'] as const).map((v) => (
              <button key={v} role="tab" type="button" aria-selected={centre === v} onClick={() => setCentre(v)}
                className={`h-9 rounded-[9px] px-4 text-[13px] ${centre === v ? 'bg-line font-semibold' : 'text-muted hover:text-text'}`}>
                {v === 'player' ? 'Now playing' : 'Room map'}
              </button>
            ))}
          </div>
          <div className="flex w-full flex-1 items-center justify-center">
            {centre === 'player' ? <Player size={340} /> : <div className="w-full max-w-[560px]">{map}</div>}
          </div>
        </main>
        <aside aria-label="People and chat" className="flex min-h-0 flex-col border-l border-line">
          <section className="border-b border-line p-6"><People /></section>
          <section className="flex min-h-0 flex-1 flex-col p-6">{chat}</section>
        </aside>
      </div>

      {/* Phone and tablet: tabs */}
      <div className="flex min-h-0 flex-1 flex-col lg:hidden">
        <main className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {tab === 'player' && <Player size={260} />}
          {tab === 'queue' && <Queue />}
          {tab === 'people' && (
            <div className="flex flex-col gap-6">
              <People />
              <div className="border-t border-line pt-5"><ModeToggle /></div>
            </div>
          )}
          {tab === 'map' && map}
          {tab === 'chat' && <div className="flex h-full flex-col">{chat}</div>}
        </main>
        <nav aria-label="Room sections" className="grid grid-cols-5 border-t border-line bg-panel px-2 pt-2 pb-[max(env(safe-area-inset-bottom),12px)]">
          {TABS.map((t) => (
            <button key={t.id} type="button" aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}
              className={`flex flex-col items-center gap-1 py-2 text-[11px] ${tab === t.id ? 'font-semibold text-accent' : 'text-muted'}`}>
              {t.icon}{t.label}
            </button>
          ))}
        </nav>
      </div>
    </div>
  )
}
