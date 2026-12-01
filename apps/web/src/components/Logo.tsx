export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <circle cx="16" cy="16" r="5" className="fill-accent" />
      <circle cx="16" cy="16" r="10" className="stroke-accent" strokeWidth="2" opacity="0.55" />
      <circle cx="16" cy="16" r="15" className="stroke-accent" strokeWidth="2" opacity="0.25" />
    </svg>
  )
}

export function Logo({ size = 32 }: { size?: number }) {
  return (
    <span className="flex items-center gap-3">
      <LogoMark size={size} />
      <span className="font-display text-[22px] font-bold tracking-tight">earshare</span>
    </span>
  )
}
