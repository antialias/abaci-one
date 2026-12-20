'use client'

// NoticeLayer — a notice's third home: a layer ABOVE the rail.
//
// Whatever is too long for a StatusLine (the full reasons you cannot print yet,
// a plan's warnings with their fix buttons, a failed submit's detail) opens
// here, from a trigger that is always in its place. It floats over the controls
// and covers them; it never takes room in the column, so nothing under it moves
// when it opens, closes or changes length.
//
// It never opens on its own. A layer that appeared by itself would land on top
// of whatever the pointer was heading for — the same surprise as a box pushing
// the controls, by another route.

import * as Popover from '@radix-ui/react-popover'
import { css } from '@styled/css'
import type { CSSProperties, ReactElement, ReactNode } from 'react'
import { Z_INDEX } from '@/constants/zIndex'
import { useRailBoundary } from './RailSlots'
import { StatusIcon, type StatusIconKind, type StatusTone, statusInk } from './StatusLine'
import { STUDIO } from './theme'

export interface NoticeLayerProps {
  /** the control that opens the layer; it must be able to take a ref (a button) */
  trigger: ReactElement
  /** eyebrow heading inside the layer */
  heading?: ReactNode
  children: ReactNode
  open: boolean
  onOpenChange: (open: boolean) => void
  side?: 'top' | 'bottom'
  align?: 'start' | 'center' | 'end'
  /** take the rail's whole width (the dock's layer) rather than a card's */
  span?: boolean
  dataElement?: string
}

export function NoticeLayer({
  trigger,
  heading,
  children,
  open,
  onOpenChange,
  side = 'top',
  align = 'start',
  span = false,
  dataElement = 'studio-notice-layer',
}: NoticeLayerProps) {
  // Inside a rail the layer stays inside the rail: it may cover the rail's own
  // controls, never the 3D view beside it. With no rail above, the window.
  const rail = useRailBoundary()
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          data-component="studio-notice-layer"
          data-element={dataElement}
          side={side}
          align={align}
          sideOffset={10}
          collisionBoundary={rail ?? undefined}
          collisionPadding={8}
          // Escape closes the layer and stops there. On a phone the rail is in a
          // drawer that listens for Escape on the window: without this one press
          // would close the layer and the drawer under it.
          onEscapeKeyDown={(event) => event.stopPropagation()}
          style={{
            zIndex: Z_INDEX.POPOVER,
            boxSizing: 'border-box',
            // the room the boundary leaves, all of it or a card's worth
            width: span
              ? 'var(--radix-popover-content-available-width)'
              : 'min(420px, var(--radix-popover-content-available-width))',
            maxWidth: 'calc(100vw - 16px)',
            maxHeight: 'var(--radix-popover-content-available-height)',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: STUDIO.space.card,
            padding: '12px 14px',
            ['--studio-hairline' as string]: STUDIO.color.hairline,
            borderRadius: STUDIO.radius.card,
            background: STUDIO.color.layer,
            border: `1px solid ${STUDIO.color.layerBorder}`,
            boxShadow: STUDIO.shadow.layer,
            color: STUDIO.color.text2,
            fontSize: 12,
            lineHeight: 1.5,
          }}
        >
          {heading != null && (
            <div data-element="notice-layer-heading" style={STUDIO.type.eyebrow}>
              {heading}
            </div>
          )}
          <div data-element="notice-layer-items">{children}</div>
          <Popover.Arrow width={14} height={7} style={{ fill: STUDIO.color.layer }} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

// One thing the layer has to say. Items stack with a hairline between them — no
// wash, no box: inside a layer the layer is the container.
const itemRow = css({
  display: 'flex',
  alignItems: 'flex-start',
  gap: '10px',
  py: '11px',
  // a layer is read, not glanced at: the studio's body size, not a control's
  fontSize: '13px',
  lineHeight: '1.45',
  borderTop: '1px solid var(--studio-hairline)',
  _first: { borderTop: 'none', pt: '0' },
  _last: { pb: '0' },
})

export interface NoticeItemProps {
  tone: StatusTone
  /** the mark, when the tone's own is not the right picture */
  icon?: StatusIconKind
  /** a short name for the item, above its text */
  title?: ReactNode
  children?: ReactNode
  /** buttons that fix what the item describes */
  actions?: ReactNode
  dataElement?: string
  dataAttrs?: Record<`data-${string}`, string | undefined>
}

const TONE_ITEM_ICON: Record<StatusTone, StatusIconKind> = {
  quiet: 'ring',
  busy: 'spinner',
  wait: 'hourglass',
  ok: 'check',
  warn: 'triangle',
  danger: 'alert',
}

export function NoticeItem({
  tone,
  icon,
  title,
  children,
  actions,
  dataElement = 'studio-notice-item',
  dataAttrs,
}: NoticeItemProps) {
  // a quiet item is something to read, not a state: the layer's own text ink
  // (a status line's quiet is dimmer — it is one line among controls)
  const ink: CSSProperties = { color: tone === 'quiet' ? STUDIO.color.text2 : statusInk(tone) }
  return (
    <div {...dataAttrs} data-element={dataElement} data-tone={tone} className={itemRow} style={ink}>
      <StatusIcon
        kind={icon ?? TONE_ITEM_ICON[tone]}
        style={{ width: 16, height: 16, marginTop: 1 }}
      />
      <div
        style={{ flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}
      >
        {title != null && <div style={{ ...STUDIO.type.strong, color: 'inherit' }}>{title}</div>}
        {children != null && <div>{children}</div>}
        {actions != null && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            {actions}
          </div>
        )}
      </div>
    </div>
  )
}
