/**
 * The focus light's layers (A45), the first child of each kind's problem
 * container: one layer per look, each drawn once, and the levels cross-fade
 * by opacity alone (`FocusLight.css` shows the look the practice shell's
 * `data-light` / `data-stalled` name). Nothing else ever transitions, so a
 * step or a slow cooling repaints nothing while the kid works.
 *
 * The rays reach past the problem's box without adding to the card's scroll
 * range: they are drawn inside an SVG `foreignObject` that overflows its
 * SVG, which is ink overflow (a box with a negative inset would make the
 * card scrollable).
 */
export function FocusLightLayers() {
  return (
    <span data-focus-light="" aria-hidden="true">
      <span data-fl-look="0" />
      <span data-fl-look="1" />
      <span data-fl-look="2" />
      <span data-fl-look="3" />
      <svg data-fl-look="rays" focusable="false" aria-hidden="true">
        <foreignObject x="0" y="0" width="100%" height="100%">
          <div data-fl-rays-box="">
            <div data-fl-rays="" />
          </div>
        </foreignObject>
      </svg>
      <span data-fl-look="halo" />
    </span>
  )
}
