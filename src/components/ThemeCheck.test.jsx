import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import published from '../../public/data/validation/theme_check.json'
import ThemeCheck from './ThemeCheck.jsx'

let data
vi.mock('../lib/useData.js', () => ({ useData: () => ({ data }) }))
const show = (props) => render(<MemoryRouter><ThemeCheck {...props} /></MemoryRouter>)
const theme = (id, breadth, picks) => ({ id, name: id, eligible: 6, current_picks: ['AAA', 'BBB'],
  breadth: breadth && { members: 6, label: breadth, points: [{ ahead: 1 }, { ahead: 2 }, { ahead: 4 }] },
  picks: picks && { stretches: [{}, {}, {}], ahead: picks === 'ahead' ? 0.02 : -0.01, won: 2, label: picks } })

describe('ThemeCheck', () => {
  it('lists a theme only when it is broadening or its picks do well, and folds the rest away', () => {
    data = { ...published, themes: [theme('Neither', 'steady', 'behind'), theme('Spreading', 'broadening', 'behind'), theme('Winning', null, 'ahead')] }
    show()
    const [main, folded] = screen.getAllByRole('table', { hidden: true })
    expect(within(main).getByText('Spreading')).toBeVisible()
    expect(within(main).getByText('Winning')).toBeVisible()
    expect(within(main).queryByText('Neither')).toBeNull()
    expect(within(folded).getByText('Neither')).toBeInTheDocument()
    expect(within(main).getByText('1, then 2, then 4 of 6')).toBeVisible()
  })

  it('reads the published file and links to each theme', () => {
    data = published
    show({ onThemePage: true })
    published.themes.forEach((item) => expect(screen.getByText(item.name)).toHaveAttribute('href', `#theme-${item.id}`))
  })

  it('stays out of the way without data', () => {
    data = null
    expect(show().container).toBeEmptyDOMElement()
  })
})
