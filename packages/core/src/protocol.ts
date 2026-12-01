import { z } from 'zod'

const unit = z.number().min(0).max(1)
export const PointSchema = z.object({ x: unit, y: unit })
export type Point = z.infer<typeof PointSchema>

export const QualitySchema = z.enum(['good', 'ok', 'poor'])
export type Quality = z.infer<typeof QualitySchema>

export const MemberSchema = z.object({
  id: z.string(),
  deviceId: z.string(),
  name: z.string(),
  joinedAt: z.number(),
  connected: z.boolean(),
  quality: QualitySchema.optional(),
  rtt: z.number().optional(),
})
export type Member = z.infer<typeof MemberSchema>

export const TrackSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  durationSec: z.number().optional(),
  addedBy: z.string(),
  sizeBytes: z.number(),
})
export type Track = z.infer<typeof TrackSchema>

export const PlayStateSchema = z.object({
  status: z.enum(['stopped', 'loading', 'playing', 'paused']),
  trackId: z.string().nullable(),
  positionSec: z.number().min(0),
  startAtServerTime: z.number().nullable(),
})
export type PlayState = z.infer<typeof PlayStateSchema>

export const ChatMessageSchema = z.object({
  id: z.string(),
  memberId: z.string(),
  text: z.string().max(500),
  at: z.number(),
})
export type ChatMessage = z.infer<typeof ChatMessageSchema>

export const ImportStatusSchema = z.enum(['waiting', 'fetching', 'failed'])
export type ImportStatus = z.infer<typeof ImportStatusSchema>

/** A song someone asked to add from a link, while it is being fetched (or after it failed). */
export const ImportEntrySchema = z.object({
  id: z.string(),
  source: z.enum(['youtube', 'soundcloud']),
  /** The video id, or the SoundCloud track path. */
  mediaId: z.string(),
  title: z.string().nullable(),
  addedBy: z.string(),
  status: ImportStatusSchema,
  error: z.string().nullable(),
  startedAt: z.number(),
})
export type ImportEntry = z.infer<typeof ImportEntrySchema>

export const RoomModeSchema = z.enum(['everyone', 'host'])
export type RoomMode = z.infer<typeof RoomModeSchema>

export const RoomStateSchema = z.object({
  code: z.string(),
  hostId: z.string(),
  mode: RoomModeSchema,
  members: z.array(MemberSchema),
  queue: z.array(TrackSchema),
  play: PlayStateSchema,
  spatial: z.object({
    enabled: z.boolean(),
    listener: PointSchema,
    positions: z.record(z.string(), PointSchema),
  }),
  chat: z.array(ChatMessageSchema),
  imports: z.array(ImportEntrySchema),
})
export type RoomState = z.infer<typeof RoomStateSchema>

export const PlaybackCommandSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('play'), trackId: z.string().optional(), positionSec: z.number().min(0).optional() }),
  z.object({ kind: z.literal('pause') }),
  z.object({ kind: z.literal('seek'), positionSec: z.number().min(0) }),
  z.object({ kind: z.literal('next') }),
  z.object({ kind: z.literal('prev') }),
])
export type PlaybackCommand = z.infer<typeof PlaybackCommandSchema>

const name = z.string().trim().min(1).max(40)
const id = z.string().min(1).max(100)

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('join'), roomCode: z.string().length(6), deviceId: id, name }),
  z.object({ type: z.literal('create'), deviceId: id, name }),
  z.object({ type: z.literal('ping'), t0: z.number() }),
  z.object({ type: z.literal('rename'), name }),
  z.object({ type: z.literal('command'), cmd: PlaybackCommandSchema }),
  z.object({ type: z.literal('queue'), op: z.enum(['remove', 'move']), trackId: id, toIndex: z.number().int().min(0).optional() }),
  z.object({ type: z.literal('ready'), trackId: id, status: z.enum(['ready', 'failed']) }),
  z.object({ type: z.literal('setMode'), mode: RoomModeSchema }),
  z.object({ type: z.literal('transferHost'), memberId: id }),
  z.object({
    type: z.literal('spatial'),
    listener: PointSchema.optional(),
    device: z.object({ memberId: id, pos: PointSchema }).optional(),
    enabled: z.boolean().optional(),
  }),
  z.object({ type: z.literal('chat'), text: z.string().trim().min(1).max(500) }),
  z.object({ type: z.literal('react'), emoji: z.string().min(1).max(8) }),
  z.object({ type: z.literal('import'), url: z.string().trim().min(1).max(500) }),
  z.object({ type: z.literal('importDismiss'), id }),
  z.object({ type: z.literal('syncReport'), rtt: z.number().min(0), jitter: z.number().min(0) }),
])
export type ClientMessage = z.infer<typeof ClientMessageSchema>

export const ErrorCodeSchema = z.enum(['ROOM_NOT_FOUND', 'FORBIDDEN', 'BAD_MESSAGE', 'UPLOAD_REJECTED', 'IMPORT_REJECTED'])
export type ErrorCode = z.infer<typeof ErrorCodeSchema>

export const ServerMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('welcome'), memberId: z.string(), state: RoomStateSchema, serverTime: z.number() }),
  z.object({ type: z.literal('pong'), t0: z.number(), t1: z.number(), t2: z.number() }),
  z.object({ type: z.literal('state'), state: RoomStateSchema }),
  z.object({ type: z.literal('scheduled'), play: PlayStateSchema }),
  z.object({ type: z.literal('chat'), message: ChatMessageSchema }),
  z.object({ type: z.literal('reaction'), memberId: z.string(), emoji: z.string() }),
  z.object({ type: z.literal('error'), code: ErrorCodeSchema, message: z.string() }),
])
export type ServerMessage = z.infer<typeof ServerMessageSchema>

function parseWith<T>(schema: z.ZodType<T>, raw: string): T | null {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  const result = schema.safeParse(data)
  return result.success ? result.data : null
}

export const parseClientMessage = (raw: string): ClientMessage | null => parseWith(ClientMessageSchema, raw)
export const parseServerMessage = (raw: string): ServerMessage | null => parseWith(ServerMessageSchema, raw)
