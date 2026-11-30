/**
 * Configuration for NumericKeypad (react-simple-keyboard)
 * Separated to avoid Panda CSS parser warnings for special key patterns
 */

/**
 * Width of the landscape keypad, the right-hand column of a phone held
 * sideways; the practice shell ends at its left edge (PracticeClient)
 */
export const LANDSCAPE_KEYPAD_WIDTH = 100

// Special key identifiers for react-simple-keyboard
export const BKSP_KEY = '{bksp}'
export const ENTER_KEY = '{enter}'

/**
 * Portrait layout: single row at bottom
 */
export function getPortraitLayout(showSubmitButton: boolean, digitsOnly = false) {
  if (digitsOnly) return { default: ['1 2 3 4 5 6 7 8 9 0'] }
  return {
    default: showSubmitButton
      ? [`1 2 3 4 5 6 7 8 9 0 ${BKSP_KEY} ${ENTER_KEY}`]
      : [`1 2 3 4 5 6 7 8 9 0 ${BKSP_KEY}`],
  }
}

/**
 * Landscape layout: two columns on right
 */
export function getLandscapeLayout(showSubmitButton: boolean, digitsOnly = false) {
  if (digitsOnly) return { default: ['1 6', '2 7', '3 8', '4 9', '5 0'] }
  return {
    default: showSubmitButton
      ? ['1 6', '2 7', '3 8', '4 9', '5 0', `${BKSP_KEY} ${ENTER_KEY}`]
      : ['1 6', '2 7', '3 8', '4 9', '5 0', BKSP_KEY],
  }
}

/**
 * Display mapping for special keys
 */
export const keypadDisplay = {
  [BKSP_KEY]: '⌫',
  [ENTER_KEY]: '✓',
}
