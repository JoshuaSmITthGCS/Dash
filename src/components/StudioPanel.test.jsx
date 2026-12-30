// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PREFERENCES_KEY, PreferencesProvider } from '../lib/PreferencesContext.jsx'
import { DEFAULT_LOOK, encodeLook } from '../lib/looks.js'
import StudioPanel from './StudioPanel.jsx'

const saved = () => JSON.parse(localStorage.getItem(PREFERENCES_KEY))
const open = (tab, onClose = () => {}) => render(<MemoryRouter><PreferencesProvider><StudioPanel tab={tab} onTab={() => {}} onClose={onClose} /></PreferencesProvider></MemoryRouter>)

describe('StudioPanel', () => {
  beforeEach(() => localStorage.clear())

  it('applies a preset the moment it is picked', () => {
    open('look')
    fireEvent.click(within(screen.getByRole('region', { name: 'Looks' })).getByRole('button', { name: 'Ember' }))
    expect(saved()).toMatchObject({ palette: 'ember', navStyle: 'side', typeface: 'almanac' })
    expect(document.documentElement.dataset.nav).toBe('side')
  })

  it('saves a look by name, brings it back, and deletes it', () => {
    open('look')
    fireEvent.change(screen.getByLabelText('Name this look'), { target: { value: 'Late night' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save look' }))
    fireEvent.click(screen.getByRole('button', { name: 'Light' }))
    expect(saved().theme).toBe('light')
    fireEvent.click(screen.getByRole('button', { name: 'Late night' }))
    expect(saved().theme).toBe('dark')
    fireEvent.click(screen.getByRole('button', { name: 'Delete Late night' }))
    expect(saved().savedLooks).toEqual([])
  })

  it('applies a pasted look code and explains a bad one', () => {
    open('look')
    const box = screen.getByLabelText('Look code')
    fireEvent.change(box, { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(screen.getByText(/not a look code/)).toBeTruthy()
    fireEvent.change(box, { target: { value: encodeLook({ ...DEFAULT_LOOK, palette: 'citron', backdrop: 'orbit' }) } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(saved()).toMatchObject({ palette: 'citron', backdrop: 'orbit' })
  })

  it('hides, resizes, and moves Home cards, keeping the greeting first', () => {
    open('cards')
    fireEvent.click(screen.getByLabelText(/^Show .*heatmap/i))
    expect(saved().widgets.find((widget) => widget.id === 'heatmap').visible).toBe(false)
    fireEvent.change(screen.getByLabelText('Portfolio score width'), { target: { value: 'full' } })
    expect(saved().widgets.find((widget) => widget.id === 'metric-grid').size).toBe('full')
    const steps = saved().widgets.findIndex((widget) => widget.id === 'metric-grid') - 1
    for (let step = 0; step < steps; step += 1) fireEvent.click(screen.getByRole('button', { name: 'Move Portfolio score up' }))
    expect(saved().widgets.slice(0, 2).map((widget) => widget.id)).toEqual(['portfolio-summary', 'metric-grid'])
    expect(screen.getByRole('button', { name: 'Move Portfolio score up' }).disabled).toBe(true)
  })

  it('turns the reactive weather off and pins the time of day', () => {
    open('look')
    fireEvent.click(screen.getByLabelText(/Weather follows my day/))
    expect(saved().skyWeather).toBe(false)
    fireEvent.click(screen.getByText('Night'))
    expect(saved().skyTime).toBe('night')
  })

  it('closes on Escape', () => {
    const onClose = vi.fn()
    open('look', onClose)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})
