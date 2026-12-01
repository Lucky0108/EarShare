import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { RoomMap } from '@/components/room/RoomMap'
import { Chat } from '@/components/room/Chat'
import { Reactions } from '@/components/room/Reactions'
import { mountRoom, roomState } from './room-helpers'

beforeAll(() => {
  if (!('PointerEvent' in window)) {
    class PE extends MouseEvent { pointerId: number; constructor(t: string, init: PointerEventInit = {}) { super(t, init); this.pointerId = init.pointerId ?? 1 } }
    Object.assign(window, { PointerEvent: PE })
  }
  Element.prototype.setPointerCapture = () => {}
  Element.prototype.releasePointerCapture = () => {}
})

let teardown: () => void = () => {}
afterEach(() => { cleanup(); teardown() })

function mapRect() {
  const el = screen.getByTestId('room-map')
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200, right: 200, bottom: 200, x: 0, y: 0, toJSON() {} })
}

describe('RoomMap', () => {
  test('dragging the listener sends a clamped spatial point', () => {
    const r = mountRoom()
    teardown = r.cleanup
    render(r.wrap(<RoomMap />))
    mapRect()
    const listener = screen.getByRole('button', { name: /listener/i })
    fireEvent.pointerDown(listener, { clientX: 100, clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(listener, { clientX: 300, clientY: 50, pointerId: 1 })
    fireEvent.pointerUp(listener, { clientX: 300, clientY: 50, pointerId: 1 })
    const spatial = r.sent().filter((m) => m.type === 'spatial')
    expect(spatial.at(-1)).toEqual({ type: 'spatial', listener: { x: 1, y: 0.25 } })
  })

  test('arrow keys nudge the listener', () => {
    const r = mountRoom()
    teardown = r.cleanup
    render(r.wrap(<RoomMap />))
    fireEvent.keyDown(screen.getByRole('button', { name: /listener/i }), { key: 'ArrowRight' })
    expect(r.sent().at(-1)).toEqual({ type: 'spatial', listener: { x: 0.55, y: 0.5 } })
  })

  test('the spatial switch toggles it for the room', () => {
    const r = mountRoom()
    teardown = r.cleanup
    render(r.wrap(<RoomMap />))
    fireEvent.click(screen.getByRole('switch', { name: /spatial audio/i }))
    expect(r.sent().at(-1)).toEqual({ type: 'spatial', enabled: false })
  })

  test('shows each device with its volume', () => {
    const r = mountRoom()
    teardown = r.cleanup
    render(r.wrap(<RoomMap />))
    expect(screen.getByText(/Host Person · 56%/)).toBeTruthy()
  })
})

describe('Chat', () => {
  test('Enter sends the message and clears the box', () => {
    const r = mountRoom()
    teardown = r.cleanup
    render(r.wrap(<Chat />))
    const box = screen.getByLabelText(/message/i) as HTMLInputElement
    fireEvent.change(box, { target: { value: 'hello room' } })
    fireEvent.submit(box.closest('form')!)
    expect(r.sent().at(-1)).toEqual({ type: 'chat', text: 'hello room' })
    expect(box.value).toBe('')
  })

  test('a message over 500 characters cannot be sent', () => {
    const r = mountRoom()
    teardown = r.cleanup
    render(r.wrap(<Chat />))
    const box = screen.getByLabelText(/message/i) as HTMLInputElement
    expect(box.maxLength).toBe(500)
    fireEvent.change(box, { target: { value: 'a'.repeat(501) } })
    fireEvent.submit(box.closest('form')!)
    expect(r.sent().filter((m) => m.type === 'chat')).toEqual([])
  })

  test('incoming chat appears', () => {
    const r = mountRoom()
    teardown = r.cleanup
    render(r.wrap(<Chat />))
    act(() => r.ws.receive({ type: 'state', state: roomState({ chat: [{ id: 'c1', memberId: 'host', text: 'turn it up', at: 1 }] }) }))
    expect(screen.getByText('turn it up')).toBeTruthy()
  })
})

describe('Reactions', () => {
  test('reaction buttons send and incoming reactions float', () => {
    const r = mountRoom()
    teardown = r.cleanup
    render(r.wrap(<Reactions />))
    fireEvent.click(screen.getByRole('button', { name: /react with fire/i }))
    expect(r.sent().at(-1)).toEqual({ type: 'react', emoji: '🔥' })
    act(() => r.ws.receive({ type: 'reaction', memberId: 'host', emoji: '🎉' }))
    expect(screen.getByText('🎉', { selector: '.animate-float-up' })).toBeTruthy()
  })
})
