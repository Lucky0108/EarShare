'use client'
import { useEffect, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { ROOM_CODE_LENGTH } from '@earshare/core'
import { getName, rerollName } from '@/lib/identity'
import { normalizeCode } from '@/lib/room-code'
import { Logo } from './Logo'
import { IconPlus, IconReroll } from './icons'

export function Landing() {
  const router = useRouter()
  const [name, setNameState] = useState('')
  const [code, setCode] = useState('')

  useEffect(() => setNameState(getName()), [])

  const join = (e: FormEvent) => {
    e.preventDefault()
    if (code.length === ROOM_CODE_LENGTH) router.push(`/r/${code}`)
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1280px] flex-col gap-12 px-4 py-8 sm:px-10 lg:px-16 lg:py-10">
      <header className="flex items-center justify-between">
        <Logo />
        <nav className="flex gap-7 text-sm text-muted">
          <a href="#how" className="hover:text-text">How it works</a>
        </nav>
      </header>

      <main className="grid flex-1 items-center gap-12 lg:grid-cols-[1.15fr_1fr] lg:gap-16">
        <section className="flex flex-col gap-7">
          <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-accent">One room · every speaker</p>
          <h1 className="font-display text-5xl font-bold leading-[0.98] tracking-[-0.035em] sm:text-6xl lg:text-[72px]">
            Turn every phone in the room into one sound system.
          </h1>
          <p className="max-w-[520px] text-lg leading-relaxed text-muted">
            Drop your songs in, share a code, and every device plays the same beat at the same millisecond. No app to install.
          </p>
          <div className="flex gap-8 pt-2">
            <div className="flex flex-col gap-1">
              <span className="font-display text-[28px] font-semibold">&lt;20 ms</span>
              <span className="text-[13px] text-muted">target drift between devices</span>
            </div>
            <div className="w-px bg-line" />
            <div className="flex flex-col gap-1">
              <span className="font-display text-[28px] font-semibold">Any browser</span>
              <span className="text-[13px] text-muted">phone, tablet or laptop</span>
            </div>
          </div>
        </section>

        <section aria-label="Start listening" className="flex flex-col gap-6 rounded-3xl border border-line bg-surface p-6 sm:p-9">
          <div className="flex items-center justify-between gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-xs uppercase tracking-[0.06em] text-muted">You&apos;ll appear as</span>
              <span data-testid="my-name" className="font-display text-[26px] font-semibold">{name}</span>
            </div>
            <button
              type="button"
              aria-label="Pick a different name"
              onClick={() => setNameState(rerollName())}
              className="flex size-12 items-center justify-center rounded-[14px] border border-line bg-surface-2 transition hover:border-line-strong active:scale-95"
            >
              <IconReroll />
            </button>
          </div>
          <button
            type="button"
            onClick={() => router.push('/r/new')}
            className="flex h-[60px] items-center justify-center gap-2.5 rounded-2xl bg-accent font-display text-lg font-bold text-ink transition hover:bg-accent-hi active:scale-[0.99]"
          >
            <IconPlus /> Start a room
          </button>
          <div className="flex items-center gap-3 text-[13px] text-faint">
            <div className="h-px flex-1 bg-line" />or join friends<div className="h-px flex-1 bg-line" />
          </div>
          <form onSubmit={join} className="flex flex-col gap-3">
            <label htmlFor="code" className="text-sm text-muted">Room code</label>
            <div className="flex gap-3">
              <input
                id="code"
                value={code}
                onChange={(e) => setCode(normalizeCode(e.target.value))}
                placeholder="ABC234"
                autoComplete="off"
                autoCapitalize="characters"
                inputMode="text"
                spellCheck={false}
                className="h-14 min-w-0 flex-1 rounded-2xl border border-line-strong bg-ink px-5 font-display text-2xl uppercase tracking-[0.35em] placeholder:text-faint/60"
              />
              <button
                type="submit"
                disabled={code.length !== ROOM_CODE_LENGTH}
                className="h-14 rounded-2xl border border-text px-7 font-semibold transition enabled:hover:bg-text enabled:hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                Join
              </button>
            </div>
          </form>
        </section>
      </main>

      <footer id="how" className="grid gap-6 border-t border-line pt-7 sm:grid-cols-3">
        {[
          ['01', 'Start a room', 'and share the code or link.'],
          ['02', 'Add songs', 'from any device in the room.'],
          ['03', 'Press play', 'and every speaker starts together.'],
        ].map(([n, title, rest]) => (
          <div key={n} className="flex gap-3.5">
            <span className="font-display font-bold text-accent">{n}</span>
            <span className="text-sm leading-normal text-muted"><strong className="font-semibold text-text">{title}</strong> {rest}</span>
          </div>
        ))}
      </footer>
    </div>
  )
}
