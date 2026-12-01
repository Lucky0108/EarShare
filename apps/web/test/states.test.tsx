import { afterEach, describe, expect, test } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { RoomEnded, WakingUp } from '@/components/room/States'

afterEach(cleanup)

describe('room states', () => {
  test('ended room offers a new room', () => {
    render(<RoomEnded code="K7QM2X" />)
    expect(screen.getByText(/this room has ended/i)).toBeTruthy()
    expect(screen.getByRole('link', { name: /start a new room/i }).getAttribute('href')).toBe('/r/new')
  })
  test('waking up explains the wait', () => {
    render(<WakingUp />)
    expect(screen.getByText(/waking up the server/i)).toBeTruthy()
  })
})
