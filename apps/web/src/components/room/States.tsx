import { LogoMark } from '../Logo'

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <section className="flex w-full max-w-sm flex-col items-center gap-4 rounded-3xl border border-line bg-surface p-8 text-center">{children}</section>
    </div>
  )
}

export function WakingUp() {
  return (
    <Centered>
      <div aria-hidden="true" className="relative flex size-[88px] items-center justify-center">
        <div className="absolute inset-0 animate-spin rounded-full border-2 border-accent/20 border-t-accent" />
        <div className="size-5 rounded-full bg-accent" />
      </div>
      <h1 className="font-display text-[22px] font-semibold">Waking up the server…</h1>
      <p className="text-sm leading-normal text-muted">It naps when nobody&apos;s listening. This takes up to a minute the first time.</p>
    </Centered>
  )
}

export function Connecting() {
  return (
    <Centered>
      <LogoMark size={56} />
      <h1 className="font-display text-[22px] font-semibold">Joining the room…</h1>
      <p className="text-sm leading-normal text-muted">Lining up your clock with everyone else&apos;s.</p>
    </Centered>
  )
}

export function RoomEnded({ code }: { code: string }) {
  return (
    <Centered>
      <div aria-hidden="true" className="font-display text-[40px] font-bold tracking-[0.25em] text-faint">{code}</div>
      <h1 className="font-display text-[22px] font-semibold">This room has ended</h1>
      <p className="text-sm leading-normal text-muted">The code may be wrong, or everyone left. Start a fresh one in a tap.</p>
      <a href="/r/new" className="flex h-12 items-center rounded-[14px] bg-accent px-5.5 font-bold text-ink hover:bg-accent-hi">Start a new room</a>
      <a href="/" className="text-sm text-muted hover:text-text">Back to the start</a>
    </Centered>
  )
}
