import { createStore, type StoreApi } from 'zustand/vanilla'
import { useStore } from 'zustand'
import type { ErrorCode, RoomState } from '@earshare/core'
import type { SocketStatus } from '@/lib/socket'

export type TrackStatus = 'loading' | 'ready' | 'failed'

export interface Reaction {
  id: number
  memberId: string
  emoji: string
}

export interface RoomStoreState {
  room: RoomState | null
  memberId: string | null
  connection: SocketStatus
  audioUnlocked: boolean
  ended: boolean
  error: { code: ErrorCode; message: string } | null
  trackStatus: Record<string, TrackStatus>
  reactions: Reaction[]
  syncQuality: 'good' | 'ok' | 'poor' | null
}

export type RoomStore = StoreApi<RoomStoreState>

export const initialRoomState = (): RoomStoreState => ({
  room: null,
  memberId: null,
  connection: 'connecting',
  audioUnlocked: false,
  ended: false,
  error: null,
  trackStatus: {},
  reactions: [],
  syncQuality: null,
})

export const createRoomStore = (): RoomStore => createStore<RoomStoreState>()(() => initialRoomState())

export function useRoom<T>(store: RoomStore, selector: (s: RoomStoreState) => T): T {
  return useStore(store, selector)
}
