'use client'
import { SyncRings } from '../SyncRings'
import { useRoomState } from './RoomContext'

export function NowPlaying({ size = 300 }: { size?: number }) {
  const room = useRoomState((s) => s.room)
  const trackStatus = useRoomState((s) => s.trackStatus)
  if (!room) return null
  const track = room.queue.find((t) => t.id === room.play.trackId)
  const adder = track && room.members.find((m) => m.id === track.addedBy)?.name
  const devices = room.members.filter((m) => m.connected).length
  const status = room.play.status
  const mine = track ? trackStatus[track.id] : undefined

  return (
    <div className="flex flex-col items-center gap-6 text-center">
      <SyncRings size={size} active={status === 'playing'} />
      <div className="flex flex-col items-center gap-1.5">
        <h1 className="font-display text-[28px] font-bold leading-tight tracking-tight lg:text-[40px]">
          {track ? track.title : room.queue.length ? 'Ready when you are' : 'Add a song to get started'}
        </h1>
        <p className="text-sm text-muted lg:text-[15px]">
          {track
            ? `Added by ${adder ?? 'someone who left'} · ${status === 'loading' ? 'getting every device ready…' : `${devices} ${devices === 1 ? 'device' : 'devices'} in the room`}`
            : room.queue.length ? 'Pick a song or press play.' : 'Everyone in the room can add songs from their own device.'}
        </p>
        {mine === 'failed' && (
          <p role="alert" className="mt-1 rounded-full bg-danger/12 px-3 py-1 text-[13px] font-medium text-danger">This device can&apos;t play this format. The others still will.</p>
        )}
      </div>
    </div>
  )
}
