import type { Meta, StoryObj } from '@storybook/nextjs'
import { css } from '../../../../styled-system/css'
import { GlitchHoldLine, GlitchNote } from './GlitchNote'

/**
 * The glitch notes (A23.1, images 1, 2 and 5): one 40 px line under the
 * problem, or at the top of the session area; the hold line (G4) has no Why.
 */
const meta: Meta<typeof GlitchNote> = {
  title: 'Practice/Glitch notes/GlitchNote',
  component: GlitchNote,
  parameters: { layout: 'centered' },
  args: { glitchRef: 'GL-7K2Q', saveState: 'saved', placement: 'under' },
  decorators: [
    (Story) => (
      <div className={css({ padding: '2rem', minHeight: '360px', minWidth: '520px' })}>
        <Story />
      </div>
    ),
  ],
}

export default meta
type Story = StoryObj<typeof GlitchNote>

/** N1 (image 1): shown right, stored wrong */
export const ShownRightStoredWrong: Story = { args: { copy: 'N1' } }

/** N2 (image 2): shown wrong, stored right */
export const ShownWrongStoredRight: Story = { args: { copy: 'N2' } }

/** N3 (image 5): the top line, the screen was a step behind */
export const StaleScreenTop: Story = { args: { copy: 'N3', placement: 'top' } }

/** N4: a do-over the server refused */
export const DoOverRefused: Story = { args: { copy: 'N4' } }

/** N5: a save the server refused */
export const SaveRejected: Story = { args: { copy: 'N5' } }

/** N1 with its Why panel open (image 3) */
export const WithWhyOpen: Story = { args: { copy: 'N1', defaultOpen: true } }

/** Dark theme */
export const Dark: Story = {
  args: { copy: 'N2', isDark: true },
  decorators: [
    (Story) => (
      <div className={css({ backgroundColor: '#0F172A', padding: '2rem' })}>
        <Story />
      </div>
    ),
  ],
}

/** N6 (G4): the hold line, while a step the server decides waits for its save */
export const HoldLine: StoryObj<typeof GlitchHoldLine> = {
  render: () => <GlitchHoldLine />,
}
