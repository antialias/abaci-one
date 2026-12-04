/**
 * Whether a key event's target is a place the kid types text into (an
 * input, a textarea, a select or an editable region): a practice view's
 * document-level key listener leaves those keys alone, and so does the
 * answer pad's keyboard latch (`answerPadVisibility.ts`). One copy for
 * every kind (the answer pad, plan of record A40).
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (
    target.isContentEditable ||
    target.closest('[contenteditable]:not([contenteditable="false"])')
  )
    return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}
