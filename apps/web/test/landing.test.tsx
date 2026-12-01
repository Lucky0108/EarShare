import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))

import { Landing } from '@/components/Landing'

afterEach(() => { cleanup(); push.mockReset(); localStorage.clear() })

describe('Landing', () => {
  test('shows a name that can be re-rolled', () => {
    render(<Landing />)
    const name = screen.getByTestId('my-name').textContent
    let changed = name
    for (let i = 0; i < 10 && changed === name; i++) {
      fireEvent.click(screen.getByRole('button', { name: /different name/i }))
      changed = screen.getByTestId('my-name').textContent
    }
    expect(changed).not.toBe(name)
  })

  test('start a room goes to the new-room route', () => {
    render(<Landing />)
    fireEvent.click(screen.getByRole('button', { name: /start a room/i }))
    expect(push).toHaveBeenCalledWith('/r/new')
  })

  test('join is disabled until a full code is typed, and the code is cleaned up', () => {
    render(<Landing />)
    const join = screen.getByRole('button', { name: /^join$/i }) as HTMLButtonElement
    const input = screen.getByLabelText(/room code/i) as HTMLInputElement
    expect(join.disabled).toBe(true)
    fireEvent.change(input, { target: { value: 'k7q-m2x' } })
    expect(input.value).toBe('K7QM2X')
    expect(join.disabled).toBe(false)
    fireEvent.click(join)
    expect(push).toHaveBeenCalledWith('/r/K7QM2X')
  })
})
