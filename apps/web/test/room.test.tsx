import { afterEach, describe, expect, test } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Transport } from '@/components/room/Transport'
import { TapToEnable } from '@/components/room/TapToEnable'
import { Queue } from '@/components/room/Queue'
import { People } from '@/components/room/People'
import { mountRoom, roomState } from './room-helpers'

let teardown: () => void = () => {}
afterEach(() => { cleanup(); teardown() })

describe('Transport', () => {
  test('guest in host mode sees disabled controls marked host only', () => {
    const r = mountRoom(roomState({ mode: 'host' }))
    teardown = r.cleanup
    render(r.wrap(<Transport />))
    const play = screen.getByRole('button', { name: /play for everyone/i }) as HTMLButtonElement
    expect(play.disabled).toBe(true)
    expect(screen.getAllByText(/host only/i).length).toBeGreaterThan(0)
  })

  test('play sends a play command', () => {
    const r = mountRoom()
    teardown = r.cleanup
    render(r.wrap(<Transport />))
    fireEvent.click(screen.getByRole('button', { name: /play for everyone/i }))
    expect(r.sent().at(-1)).toEqual({ type: 'command', cmd: { kind: 'play' } })
  })

  test('shows pause while the room is playing', () => {
    const r = mountRoom(roomState({ play: { status: 'playing', trackId: 't1', positionSec: 0, startAtServerTime: 1000 } }))
    teardown = r.cleanup
    render(r.wrap(<Transport />))
    fireEvent.click(screen.getByRole('button', { name: /pause for everyone/i }))
    expect(r.sent().at(-1)).toEqual({ type: 'command', cmd: { kind: 'pause' } })
  })
})

describe('TapToEnable', () => {
  test('is visible until audio is unlocked', async () => {
    const r = mountRoom()
    teardown = r.cleanup
    render(r.wrap(<TapToEnable />))
    const btn = screen.getByRole('button', { name: /turn on sound/i })
    await act(async () => { fireEvent.click(btn) })
    expect(screen.queryByRole('button', { name: /turn on sound/i })).toBeNull()
  })
})

describe('Queue', () => {
  test('lists tracks and plays one when picked', () => {
    const r = mountRoom()
    teardown = r.cleanup
    render(r.wrap(<Queue />))
    fireEvent.click(screen.getByRole('button', { name: /play rooftop session/i }))
    expect(r.sent().at(-1)).toEqual({ type: 'command', cmd: { kind: 'play', trackId: 't2' } })
  })

  test('remove sends a queue remove', () => {
    const r = mountRoom()
    teardown = r.cleanup
    render(r.wrap(<Queue />))
    fireEvent.click(screen.getByRole('button', { name: /remove summer demo/i }))
    expect(r.sent().at(-1)).toEqual({ type: 'queue', op: 'remove', trackId: 't1' })
  })
})

describe('People', () => {
  test('marks the host and you', () => {
    const r = mountRoom()
    teardown = r.cleanup
    render(r.wrap(<People />))
    expect(screen.getByText('(you)')).toBeTruthy()
    expect(screen.getByText(/host/i, { selector: '[data-badge]' })).toBeTruthy()
  })
})

import { Progress } from '@/components/room/Progress'
import { NowPlaying } from '@/components/room/NowPlaying'
describe('Progress', () => {
  test('releasing the slider seeks the room', () => {
    const r = mountRoom(roomState({ play: { status: 'playing', trackId: 't1', positionSec: 0, startAtServerTime: 1000 } }))
    teardown = r.cleanup
    render(r.wrap(<Progress />))
    const slider = screen.getByRole('slider', { name: /song position/i })
    fireEvent.change(slider, { target: { value: '42' } })
    fireEvent.pointerUp(slider)
    expect(r.sent().at(-1)).toEqual({ type: 'command', cmd: { kind: 'seek', positionSec: 42 } })
  })
})

describe('NowPlaying', () => {
  test('tells this device when it cannot play the format', () => {
    const r = mountRoom(roomState({ play: { status: 'playing', trackId: 't1', positionSec: 0, startAtServerTime: 1000 } }))
    teardown = r.cleanup
    act(() => r.store.setState({ trackStatus: { t1: 'failed' } }))
    render(r.wrap(<NowPlaying />))
    expect(screen.getByText(/can't play this format/i)).toBeTruthy()
  })
  test('invites adding songs when nothing is queued', () => {
    const r = mountRoom(roomState({ queue: [] }))
    teardown = r.cleanup
    render(r.wrap(<NowPlaying />))
    expect(screen.getByText(/add a song/i)).toBeTruthy()
  })
})
