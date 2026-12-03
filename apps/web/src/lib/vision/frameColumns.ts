/**
 * The column count a phone frame carries (Gitea #68). No imports: the socket relay, the phone and
 * the laptop all read it.
 *
 * A cropped frame with `columns` was cut on the Studio abacus's slots at that count
 * (slotCut.ts): the picture is the slot canvas for that count, and the laptop cuts each column
 * on its slot. A frame without it is today's 300 × 400 cut, split evenly at the laptop's
 * column-count setting.
 */

export const MIN_COLUMNS = 3
export const MAX_COLUMNS = 21

/** Where the count came from: the phone counted it from the picture, or it is the laptop's setting. */
export type FrameColumnsBy = 'counted' | 'setting'

export function isColumnCount(value: unknown): value is number {
  return (
    Number.isInteger(value) && (value as number) >= MIN_COLUMNS && (value as number) <= MAX_COLUMNS
  )
}

export function isColumnsBy(value: unknown): value is FrameColumnsBy {
  return value === 'counted' || value === 'setting'
}

/** The count fields of a frame as the relay passes them on: both valid, or neither. */
export function frameColumnFields(
  columns: unknown,
  columnsBy: unknown
): { columns?: number; columnsBy?: FrameColumnsBy } {
  return isColumnCount(columns) && isColumnsBy(columnsBy) ? { columns, columnsBy } : {}
}
