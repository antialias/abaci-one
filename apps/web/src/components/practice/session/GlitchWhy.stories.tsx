import type { Meta, StoryObj } from '@storybook/nextjs'
import { GlitchWhy } from './GlitchWhy'

/**
 * The Why panel (image 3, A23.5): the two sentences, the reference with Copy,
 * and the footer's three states (A23.8(1)).
 */
const meta: Meta<typeof GlitchWhy> = {
  title: 'Practice/Glitch notes/GlitchWhy',
  component: GlitchWhy,
  parameters: { layout: 'centered' },
  args: { copy: 'N1', glitchRef: 'GL-7K2Q', saveState: 'saved' },
}

export default meta
type Story = StoryObj<typeof GlitchWhy>

/** Image 3: the row reached the report */
export const Saved: Story = {}

/** The row is on its way */
export const Saving: Story = { args: { saveState: 'saving' } }

/** The row could not be saved: copy the reference */
export const Failed: Story = { args: { saveState: 'failed' } }

/** W2, the other direction */
export const ShownWrongStoredRight: Story = { args: { copy: 'N2' } }

/** W3, the stale screen */
export const StaleScreen: Story = { args: { copy: 'N3' } }

/** W4, a refused do-over */
export const DoOverRefused: Story = { args: { copy: 'N4' } }

/** W5, a refused save */
export const SaveRejected: Story = { args: { copy: 'N5' } }

/** Dark theme */
export const Dark: Story = {
  args: { isDark: true },
  parameters: { backgrounds: { default: 'dark' } },
}
