/** The EarShare motif: concentric rings radiating from a solid core. */
export function SyncRings({ size, active, dots = true }: { size: number; active: boolean; dots?: boolean }) {
  const ring = (scale: number, opacity: number, width = 1) => (
    <div className="absolute rounded-full border-accent" style={{ width: size * scale, height: size * scale, borderWidth: width, opacity }} />
  )
  return (
    <div aria-hidden="true" className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      {ring(1, 0.14)}
      {ring(0.73, 0.28)}
      {ring(0.46, 0.5, 2)}
      {active && <div className="absolute rounded-full border-2 border-accent animate-ring" style={{ width: size * 0.46, height: size * 0.46 }} />}
      <div className="rounded-full bg-accent" style={{ width: size * 0.22, height: size * 0.22 }} />
      {dots && (
        <>
          <div className="absolute size-3 rounded-full bg-peer" style={{ top: size * 0.1, left: size * 0.4 }} />
          <div className="absolute size-3 rounded-full bg-peer" style={{ bottom: size * 0.2, right: size * 0.2 }} />
          <div className="absolute size-3 rounded-full bg-text" style={{ top: size * 0.45, left: size * 0.1 }} />
        </>
      )}
    </div>
  )
}
