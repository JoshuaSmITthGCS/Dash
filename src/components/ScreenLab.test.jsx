import { fireEvent, render, screen, within } from '@testing-library/react'
import index from '../../public/data/validation/screen_lab.json'
import swing from '../../public/data/validation/screen_lab/swing.json'
import momentum from '../../public/data/validation/screen_lab/momentum.json'
import { TRIALS_KEY } from '../lib/screenLab.js'
import ScreenLab from './ScreenLab.jsx'

const files = { 'validation/screen_lab.json': index, 'validation/screen_lab/swing.json': swing, 'validation/screen_lab/momentum.json': momentum }
vi.mock('../lib/useData.js', () => ({ useData: (file) => ({ data: file ? files[file] : null, error: null }) }))

describe('ScreenLab', () => {
  beforeEach(() => localStorage.removeItem(TRIALS_KEY))

  it('lists every score with its countdown and switches between them', () => {
    render(<ScreenLab />)
    index.screens.forEach((item) => expect(screen.getByRole('button', { name: item.label })).toBeVisible())
    fireEvent.click(screen.getByRole('button', { name: 'Momentum' }))
    expect(screen.getByRole('heading', { name: 'Momentum' })).toBeVisible()
    expect(screen.getByRole('slider', { name: '12-month momentum' })).toHaveValue('40')
  })

  it('saves custom swing weights as a trial, loads them back and deletes them', () => {
    render(<ScreenLab />)
    expect(screen.queryByText('Save and track it')).toBeNull()
    fireEvent.change(screen.getByRole('slider', { name: 'Unusual volume' }), { target: { value: '80' } })
    expect(screen.getByRole('slider', { name: 'Unusual volume' })).toHaveAttribute('aria-valuetext', '50%')
    fireEvent.change(screen.getByLabelText('Name this trial'), { target: { value: 'Volume first' } })
    fireEvent.click(screen.getByText('Save and track it'))
    expect(JSON.parse(localStorage.getItem(TRIALS_KEY))[0]).toMatchObject({ name: 'Volume first', screen: 'swing' })
    const item = screen.getByText('Volume first').closest('li')
    expect(within(item).getByText(/First result around/)).toBeVisible()
    fireEvent.click(screen.getByText('Back to live weights'))
    fireEvent.click(within(item).getByText('Load'))
    expect(screen.getByRole('slider', { name: 'Unusual volume' })).toHaveValue('50')
    fireEvent.click(within(item).getByText('Delete'))
    expect(JSON.parse(localStorage.getItem(TRIALS_KEY))).toEqual([])
  })
})
