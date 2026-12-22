import { PageWithNav } from '@/components/PageWithNav'
import { css } from '../../../../styled-system/css'

/**
 * The practice page's outline, shown the moment it is asked for, while the
 * server gathers the students.
 *
 * The `(roster)` folder keeps it to `/practice` itself: beside `[studentId]` it
 * would also stand in for a student's own pages, which look nothing like it.
 *
 * Its colours are CSS alone. In the page's first HTML nothing has set
 * `data-theme` yet, so they follow the device until the app's theme is known.
 */
const DEVICE_DARK = '@media (prefers-color-scheme: dark)'

const page = css({
  minHeight: '100vh',
  bg: 'gray.50',
  [DEVICE_DARK]: { bg: 'gray.900' },
  _light: { bg: 'gray.50' },
  _dark: { bg: 'gray.900' },
})

const bar = css({
  height: '127px',
  borderBottom: '1px solid',
  bg: 'white',
  borderColor: 'gray.200',
  [DEVICE_DARK]: { bg: 'gray.800', borderColor: 'gray.700' },
  _light: { bg: 'white', borderColor: 'gray.200' },
  _dark: { bg: 'gray.800', borderColor: 'gray.700' },
})

const block = css({
  borderRadius: '12px',
  animation: 'pulseOpacity 1.5s ease-in-out infinite',
  bg: 'gray.200',
  [DEVICE_DARK]: { bg: 'gray.800' },
  _light: { bg: 'gray.200' },
  _dark: { bg: 'gray.800' },
  _motionReduce: { animation: 'none' },
})

export default function PracticeLoading() {
  return (
    <PageWithNav>
      <main data-component="practice-page-loading" aria-busy="true" className={page}>
        <div data-element="filter-bar-outline" className={bar} />
        <div
          className={css({
            maxWidth: '1000px',
            margin: '0 auto',
            padding: { base: '1.5rem 1rem', md: '2rem' },
          })}
        >
          <div className={block} style={{ width: 120, height: 20, marginBottom: 20 }} />
          <div
            className={css({
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: '0.75rem',
            })}
          >
            {[0, 1, 2, 3, 4, 5].map((card) => (
              <div key={card} className={block} style={{ width: 150, height: 228 }} />
            ))}
          </div>
        </div>
      </main>
    </PageWithNav>
  )
}
