import type { Meta, StoryObj } from '@storybook/react'
import { css } from '@styled/css'
import { useEffect, useMemo, useState } from 'react'
import { useTheme } from '@/contexts/ThemeContext'
import { AnswerPad, AnswerPadCornerButton } from './AnswerPad'
import { type AnswerPadKeys, AnswerPadProvider, useAnswerPad } from './answerPadBinding'
import { createAnswerPadVisibility } from './answerPadVisibility'

/**
 * The answer pad (plan of record A40) in its three key modes, on the three
 * device classes its sizes are chosen for, light and dark. The key sizes come
 * from the viewport alone (`AnswerPad.css`), so pick the story's viewport:
 * a phone upright, a phone sideways, an iPad (classed by its shorter side,
 * at least 600, so it keeps its keys when turned). The short sideways phone
 * shows the rows shrinking so the whole pad fits its region.
 */

const VIEWPORTS = {
  phoneUpright: {
    name: 'Phone upright (390 × 844)',
    styles: { width: '390px', height: '844px' },
    type: 'mobile',
  },
  phoneSideways: {
    name: 'Phone sideways (844 × 390)',
    styles: { width: '844px', height: '390px' },
    type: 'mobile',
  },
  phoneSidewaysShort: {
    name: 'Phone sideways, Safari bars in (844 × 300)',
    styles: { width: '844px', height: '300px' },
    type: 'mobile',
  },
  ipad: {
    name: 'iPad (820 × 1180)',
    styles: { width: '820px', height: '1180px' },
    type: 'tablet',
  },
} as const

type Device = keyof typeof VIEWPORTS

interface DemoProps {
  keys: AnswerPadKeys
  theme: 'light' | 'dark'
}

/** Stands in for a kind: shows what was typed, binds the pad */
function Kind({ keys }: { keys: AnswerPadKeys }) {
  const [typed, setTyped] = useState('')
  const [sent, setSent] = useState<string[]>([])
  useAnswerPad({
    keys,
    enabled: true,
    onDigit: (d) => setTyped((t) => (keys === 'digits' ? d : t + d)),
    onBackspace: () => setTyped((t) => t.slice(0, -1)),
    onSubmit: () => {
      if (!typed) return
      setSent((s) => [...s, typed])
      setTyped('')
    },
  })
  return (
    <div
      className={css({
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.5rem',
        fontFamily: 'monospace',
      })}
    >
      <div className={css({ fontSize: '2.5rem', fontWeight: 'bold', minHeight: '3rem' })}>
        {typed || '·'}
      </div>
      <div className={css({ fontSize: '0.875rem', opacity: 0.6 })}>{sent.join(' ')}</div>
    </div>
  )
}

function Demo({ keys, theme }: DemoProps) {
  const { setTheme } = useTheme()
  useEffect(() => setTheme(theme), [theme, setTheme])
  // Its own latch over no storage: a story never reads or writes the browser's
  const visibility = useMemo(() => createAnswerPadVisibility(() => null), [])
  return (
    <AnswerPadProvider visibility={visibility}>
      <div
        className={css({
          position: 'fixed',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: theme === 'dark' ? 'gray.900' : 'white',
          color: theme === 'dark' ? 'gray.100' : 'gray.900',
          '@media (orientation: landscape)': { flexDirection: 'row' },
        })}
      >
        <Kind keys={keys} />
        <AnswerPad />
        <AnswerPadCornerButton />
      </div>
    </AnswerPadProvider>
  )
}

const meta: Meta<typeof Demo> = {
  title: 'Practice/AnswerPad',
  component: Demo,
  parameters: { layout: 'fullscreen', viewport: { viewports: VIEWPORTS } },
  argTypes: {
    keys: { control: 'inline-radio', options: ['full', 'digits', 'tick'] },
    theme: { control: 'inline-radio', options: ['light', 'dark'] },
  },
  args: { keys: 'full', theme: 'light' },
}

export default meta
type Story = StoryObj<typeof Demo>

function story(device: Device, keys: AnswerPadKeys, theme: 'light' | 'dark' = 'light'): Story {
  return { args: { keys, theme }, parameters: { viewport: { defaultViewport: device } } }
}

export const PhoneUprightFull = story('phoneUpright', 'full')
export const PhoneUprightDigits = story('phoneUpright', 'digits')
export const PhoneUprightTick = story('phoneUpright', 'tick')
export const PhoneSidewaysFull = story('phoneSideways', 'full')
export const PhoneSidewaysDigits = story('phoneSideways', 'digits')
export const PhoneSidewaysTick = story('phoneSideways', 'tick')
export const PhoneSidewaysShortFull = story('phoneSidewaysShort', 'full')
export const IPadFull = story('ipad', 'full')
export const IPadDigits = story('ipad', 'digits')
export const IPadTick = story('ipad', 'tick')
export const PhoneUprightFullDark = story('phoneUpright', 'full', 'dark')
export const PhoneSidewaysFullDark = story('phoneSideways', 'full', 'dark')
export const IPadFullDark = story('ipad', 'full', 'dark')
