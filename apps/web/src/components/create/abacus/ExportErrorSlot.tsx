'use client'

// ExportErrorSlot — the line under an export button, always there.
//
// A failed render says so in it; with nothing to say it keeps its room, so the
// controls after the button never move. The line is one line: a long message is
// cut with an ellipsis, and the whole of it opens on a layer behind Details —
// reachable by tap and by keyboard, not only by hovering the cut text.

import { useState } from 'react'
import { NoticeItem, NoticeLayer } from '@/components/studio/NoticeLayer'
import { STATUS_LINE_CHIP, STATUS_LINE_HEIGHT, StatusLine } from '@/components/studio/StatusLine'
import { button } from '@/components/studio/theme'

export function ExportErrorSlot({
  error,
  dataElement,
}: {
  error: string | null
  dataElement: string
}) {
  const [open, setOpen] = useState(false)
  if (error == null)
    return <div data-element={`${dataElement}-slot`} style={{ height: STATUS_LINE_HEIGHT }} />
  return (
    <StatusLine
      tone="danger"
      dataElement={dataElement}
      title={`Export failed: ${error}`}
      action={
        <NoticeLayer
          open={open}
          onOpenChange={setOpen}
          side="bottom"
          align="end"
          dataElement={`${dataElement}-details`}
          trigger={
            <button
              type="button"
              data-action="export-error-details"
              aria-expanded={open}
              style={{ ...button('chip'), ...STATUS_LINE_CHIP }}
            >
              Details
            </button>
          }
        >
          <NoticeItem tone="danger" dataElement={`${dataElement}-detail`} title="Export failed">
            {error}
          </NoticeItem>
        </NoticeLayer>
      }
    >
      Export failed: {error}
    </StatusLine>
  )
}
