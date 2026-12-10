// @vitest-environment jsdom
/** The shared checkbox keeps native label activation and controlled state. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Checkbox } from '../src/client/Checkbox.tsx'

afterEach(cleanup)

it('requests a checked state through its visible label and follows the owner', () => {
  const onChange = vi.fn()
  const { rerender } = render(<Checkbox label="Images" checked={false} onChange={onChange} />)
  fireEvent.click(screen.getByText('Images'))
  expect(onChange).toHaveBeenLastCalledWith(true)
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Images' }).checked).toBe(false)
  rerender(<Checkbox label="Images" checked onChange={onChange} />)
  fireEvent.click(screen.getByRole('checkbox'))
  expect(onChange).toHaveBeenLastCalledWith(false)
})

it('refuses label activation while disabled', () => {
  const onChange = vi.fn()
  render(<Checkbox label="Images" checked disabled onChange={onChange} />)
  fireEvent.click(screen.getByText('Images'))
  expect(onChange).not.toHaveBeenCalled()
  expect(screen.getByRole<HTMLInputElement>('checkbox').checked).toBe(true)
})

it('marks initial modal focus only when requested', () => {
  const view = render(<Checkbox label="Acknowledge" checked={false} onChange={() => {}} />)
  expect(screen.getByRole('checkbox').hasAttribute('data-modal-autofocus')).toBe(false)
  view.rerender(<Checkbox label="Acknowledge" checked={false} onChange={() => {}} modalAutofocus />)
  expect(screen.getByRole('checkbox').hasAttribute('data-modal-autofocus')).toBe(true)
  expect(document.activeElement).not.toBe(screen.getByRole('checkbox'))
})

it('preserves caller hover text', () => {
  const onChange = vi.fn()
  render(<Checkbox label="Office" checked={false} onChange={onChange} title="Office tools" />)
  expect(screen.getByText('Office')).toBeTruthy()
  const input = screen.getByRole('checkbox', { name: 'Office' })
  expect(input.closest('label')?.title).toBe('Office tools')
  fireEvent.click(input)
  expect(onChange).toHaveBeenLastCalledWith(true)
})

it('exposes the mixed state through the native indeterminate property', () => {
  const onChange = vi.fn()
  const { rerender } = render(<Checkbox label="All sessions" checked={false} onChange={onChange} hideLabel />)
  const input = screen.getByRole<HTMLInputElement>('checkbox', { name: 'All sessions' })
  expect(input.indeterminate).toBe(false)
  rerender(<Checkbox label="All sessions" checked={false} onChange={onChange} hideLabel indeterminate />)
  expect(input.indeterminate).toBe(true)
  expect(input.checked).toBe(false)
  rerender(<Checkbox label="All sessions" checked onChange={onChange} hideLabel />)
  expect(input.indeterminate).toBe(false)
  fireEvent.click(input)
  expect(onChange).toHaveBeenLastCalledWith(false)
})

it('keeps a hidden label as the accessible name and references a description', () => {
  render(<Checkbox label="Select session" checked={false} onChange={() => {}} hideLabel description="Still running" />)
  const input = screen.getByRole('checkbox', { name: 'Select session' })
  expect(screen.getByText('Select session')).toBeTruthy()
  const describedBy = input.getAttribute('aria-describedby')
  expect(describedBy).not.toBeNull()
  expect(document.getElementById(describedBy as string)?.textContent).toBe('Still running')
})

it('shows the mixed state of a partly checked group until the owner clears it', () => {
  const view = render(<Checkbox label="Select all" checked={false} indeterminate onChange={() => {}} />)
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Select all' }).indeterminate).toBe(true)
  view.rerender(<Checkbox label="Select all" checked onChange={() => {}} />)
  expect(screen.getByRole<HTMLInputElement>('checkbox', { name: 'Select all' }).indeterminate).toBe(false)
})
