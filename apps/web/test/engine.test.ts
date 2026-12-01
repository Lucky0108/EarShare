import { describe, expect, test } from 'vitest'
import { AudioEngine } from '@/lib/audio/engine'
import { FakeAudioContext, okFetch } from './fakes'

const engineWith = (ctx = new FakeAudioContext(), f = okFetch) => ({ ctx, engine: new AudioEngine(ctx as unknown as AudioContext, f) })

describe('AudioEngine', () => {
  test('unlock resumes the context', async () => {
    const { ctx, engine } = engineWith()
    expect(await engine.unlock()).toBe(true)
    expect(ctx.state).toBe('running')
  })

  test('load returns ready when decoding works', async () => {
    const { engine } = engineWith()
    expect(await engine.load('t1', 'u')).toBe('ready')
    expect(engine.isLoaded('t1')).toBe(true)
  })

  test('load returns failed when decoding rejects', async () => {
    const ctx = new FakeAudioContext()
    ctx.decodeFails = true
    const { engine } = engineWith(ctx)
    expect(await engine.load('t1', 'u')).toBe('failed')
    expect(engine.isLoaded('t1')).toBe(false)
  })

  test('load returns failed on an http error', async () => {
    const bad = (async () => ({ ok: false, arrayBuffer: async () => new ArrayBuffer(0) })) as unknown as typeof fetch
    const { engine } = engineWith(undefined, bad)
    expect(await engine.load('t1', 'u')).toBe('failed')
  })

  test('keeps at most 3 decoded tracks', async () => {
    const { engine } = engineWith()
    for (const id of ['a', 'b', 'c', 'd']) await engine.load(id, id)
    expect(engine.isLoaded('a')).toBe(false)
    expect(engine.isLoaded('d')).toBe(true)
  })

  test('scheduleStart starts the buffer at the requested time and offset', async () => {
    const { ctx, engine } = engineWith()
    await engine.load('t1', 'u')
    expect(engine.scheduleStart('t1', 30, 12)).toBe(true)
    expect(ctx.sources.at(-1)!.started).toEqual([12, 30])
  })

  test('scheduleStart in the past starts now at the caught-up offset', async () => {
    const { ctx, engine } = engineWith()
    await engine.load('t1', 'u')
    engine.scheduleStart('t1', 30, 8)
    const [when, offset] = ctx.sources.at(-1)!.started!
    expect(when).toBe(10)
    expect(offset).toBeCloseTo(32, 6)
  })

  test('scheduleStart stops the previous source', async () => {
    const { ctx, engine } = engineWith()
    await engine.load('t1', 'u')
    engine.scheduleStart('t1', 0, 11)
    engine.scheduleStart('t1', 5, 12)
    expect(ctx.sources[0]!.stoppedAt).not.toBeNull()
    expect(ctx.sources.filter((s) => s.started && s.stoppedAt === null)).toHaveLength(1)
  })

  test('rescheduling hands over at the new start time with no gap', async () => {
    const { ctx, engine } = engineWith()
    await engine.load('t1', 'u')
    engine.scheduleStart('t1', 0, 10)
    engine.scheduleStart('t1', 5, 10.3)
    expect(ctx.sources[0]!.stoppedAt).toBeCloseTo(10.3, 6)
    expect(ctx.sources[1]!.started).toEqual([10.3, 5])
  })

  test('scheduleStart without a loaded buffer returns false', () => {
    const { engine } = engineWith()
    expect(engine.scheduleStart('nope', 0, 11)).toBe(false)
  })

  test('currentPosition follows the audio clock', async () => {
    const { ctx, engine } = engineWith()
    await engine.load('t1', 'u')
    engine.scheduleStart('t1', 30, 12)
    ctx.currentTime = 11
    expect(engine.currentPosition()).toBe(30)
    ctx.currentTime = 14.5
    expect(engine.currentPosition()).toBeCloseTo(32.5, 6)
    engine.stop()
    expect(engine.currentPosition()).toBeNull()
  })

  test('stop at a future time schedules the stop', async () => {
    const { ctx, engine } = engineWith()
    await engine.load('t1', 'u')
    engine.scheduleStart('t1', 0, 11)
    engine.stop(15)
    expect(ctx.sources[0]!.stoppedAt).toBe(15)
  })

  test('setGain ramps over 100 ms', () => {
    const { ctx, engine } = engineWith()
    engine.setGain(0.4)
    const calls = ctx.gains[0]!.gain.calls
    expect(calls.at(-1)).toEqual(['ramp', 0.4, 10.1])
  })
})
