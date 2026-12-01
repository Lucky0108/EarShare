'use client'
import { createContext, useContext } from 'react'
import { canPerform, type Capability, type Member } from '@earshare/core'
import type { RoomController } from '@/lib/room-controller'
import { useRoom, type RoomStore, type RoomStoreState } from '@/store/room'

interface RoomContextValue {
  controller: RoomController
  store: RoomStore
  serverUrl: string
  deviceId: string
  importsEnabled: boolean
}

const Ctx = createContext<RoomContextValue | null>(null)

export const EMPTY: never[] = []

export function RoomProvider(props: { controller: RoomController; store: RoomStore; serverUrl?: string; deviceId?: string; importsEnabled?: boolean; children: React.ReactNode }) {
  const value = { controller: props.controller, store: props.store, serverUrl: props.serverUrl ?? 'http://localhost:8080', deviceId: props.deviceId ?? 'd', importsEnabled: props.importsEnabled ?? false }
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>
}

export function useRoomContext(): RoomContextValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('Room components must be inside <RoomProvider>')
  return v
}

export const useController = () => useRoomContext().controller

export function useRoomState<T>(selector: (s: RoomStoreState) => T): T {
  return useRoom(useRoomContext().store, selector)
}

export function useMe(): Member | undefined {
  return useRoomState((s) => s.room?.members.find((m) => m.id === s.memberId))
}

export function useCan(cap: Capability): boolean {
  return useRoomState((s) => (s.room && s.memberId ? canPerform(s.room, s.memberId, cap) : false))
}

export function useIsHost(): boolean {
  return useRoomState((s) => !!s.room && s.room.hostId === s.memberId)
}

export function memberName(state: RoomStoreState, id: string): string {
  return state.room?.members.find((m) => m.id === id)?.name ?? 'Someone'
}
