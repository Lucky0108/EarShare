'use client'
import { Chat } from './Chat'
import { FloatingReactions } from './Reactions'
import { RoomMap } from './RoomMap'
import { RoomScreen } from './RoomScreen'

const slots = { map: <RoomMap />, chat: <Chat />, overlay: <FloatingReactions /> }

export function RoomPage({ code }: { code: string }) {
  return <RoomScreen code={code} slots={slots} />
}
