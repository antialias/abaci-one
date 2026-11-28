import type { Meta, StoryObj } from '@storybook/nextjs'
import { OutboxPill } from './OutboxPill'

/**
 * The save pill (image 4, A23.1 G3): in the student row by the time pill once
 * an answer has waited 5 s to be saved. Send now reads `Sending…` until the
 * reply.
 */
const meta: Meta<typeof OutboxPill> = {
  title: 'Practice/Glitch notes/OutboxPill',
  component: OutboxPill,
  parameters: { layout: 'centered' },
  args: { count: 1, sending: false, onSendNow: () => {} },
}

export default meta
type Story = StoryObj<typeof OutboxPill>

/** Image 4: one answer waiting */
export const OneAnswer: Story = {}

/** Several answers waiting */
export const SeveralAnswers: Story = { args: { count: 3 } }

/** After Send now, until the reply */
export const Sending: Story = { args: { sending: true } }

/** Dark theme */
export const Dark: Story = {
  args: { isDark: true },
  parameters: { backgrounds: { default: 'dark' } },
}
