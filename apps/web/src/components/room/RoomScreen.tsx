'use client'
import { useEffect, useMemo, useState } from 'react'
import { SERVER_URL } from '@/lib/config'
import { getDeviceId, getName } from '@/lib/identity'
import { RoomController } from '@/lib/room-controller'
import { useServerStatus } from '@/lib/server-status'
import { createRoomStore, useRoom } from '@/store/room'
import { RoomProvider } from './RoomContext'
import { RoomShell, type ShellSlots } from './RoomShell'
import { Connecting, RoomEnded, WakingUp } from './States'

/** Owns the live connection for one room page. `code` is "new" to create a room. */
export function RoomScreen({ code, slots = {} }: { code: string; slots?: ShellSlots }) {
  const server = useServerStatus(SERVER_URL)
  const store = useMemo(() => createRoomStore(), [])
  const [controller, setController] = useState<RoomController | null>(null)
  const [deviceId, setDeviceId] = useState('')

  useEffect(() => {
    if (server.status !== 'up') return
    const id = getDeviceId()
    const c = new RoomController({ serverUrl: SERVER_URL, store })
    if (code === 'new') c.createRoom(id, getName())
    else c.joinRoom(code, id, getName())
    setDeviceId(id)
    setController(c)
    return () => c.dispose()
  }, [server.status, code, store])

  const room = useRoom(store, (s) => s.room)
  const ended = useRoom(store, (s) => s.ended)

  // A freshly created room gets its real code in the address bar without remounting.
  useEffect(() => {
    if (room && code === 'new') window.history.replaceState(null, '', `/r/${room.code}`)
  }, [room, code])

  if (ended) return <RoomEnded code={code === 'new' ? '' : code} />
  if (server.status !== 'up') return <WakingUp />
  if (!controller || !room) return <Connecting />

  return (
    <RoomProvider controller={controller} store={store} serverUrl={SERVER_URL} deviceId={deviceId} importsEnabled={server.imports}>
      <RoomShell {...slots} />
    </RoomProvider>
  )
}
