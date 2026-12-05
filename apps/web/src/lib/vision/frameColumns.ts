/**
 * The column count a phone frame carries (Gitea #68). No imports: the socket relay, the phone and
 * the laptop all read it.
 *
 * A cropped frame with `columns` was cut on the Studio abacus's slots at that count
 * (slotCut.ts): the picture is the slot canvas for that count, and the laptop cuts each column
 * on its slot. A frame without it is today's 300 × 400 cut, split evenly at the laptop's
 * column-count setting.
 *
 * The counts run from a Studio abacus's 3 to a soroban's 27 (Gitea #70: a soroban is cut on the
 * Studio layout at its count, on a virtual quad through its rods).
 */

export const MIN_COLUMNS = 3
export const MAX_COLUMNS = 27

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

/**
 * The column count when the account has no physical-abacus setting: the desk camera reads at it,
 * and the camera setup draws its grid at it. One value everywhere (it is what the dock has always
 * been given, and the database's default).
 */
export const DEFAULT_ABACUS_COLUMNS = 4

/**
 * Whether the phone counted this frame's columns from the picture. On the phone path only such a
 * frame is read: before the counter has a settled count the laptop reads nothing (no even split
 * at the setting), and shows that it is still looking.
 */
export function isCountedFrame(frame: { columns?: number; columnsBy?: FrameColumnsBy }): boolean {
  return isColumnCount(frame.columns) && (frame.columnsBy ?? 'counted') === 'counted'
}
