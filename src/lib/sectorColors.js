/** Sector colors in slot order. Charts that show the same list side by side share these. */
export const SECTOR_COLORS = [
  'var(--sector-tech)', 'var(--sector-health)', 'var(--sector-finance)', 'var(--sector-consumer-disc)',
  'var(--sector-consumer-staples)', 'var(--sector-energy)', 'var(--sector-industrials)', 'var(--sector-materials)',
  'var(--sector-real-estate)', 'var(--sector-utilities)', 'var(--sector-comm)',
]

export const sectorColor = (index) => SECTOR_COLORS[index % SECTOR_COLORS.length]
