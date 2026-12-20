'use client'

// Modular columns (Gitea #30), split across the studio's three questions.
//
// THE MODEL. The studio asks three questions, in order, and every control
// belongs to exactly one of them:
//   1. WHAT IS IT — the design rail. True of the abacus whatever the output.
//   2. HOW IS IT MADE — the print rail. FDM-only, and invisible in the object.
//   3. WHAT AM I COMMITTING TO — the bottom of the print rail: the files and
//      the one submit. One primary action, never two.
// Mono-vs-modular is question 1 and lives in the design rail (ConstructionControl):
// it is a geometry Param — it widens the footprint by a web per seam and closes
// four engraving slots — so it changes what the thing IS, not merely how it is
// produced. What modular costs a PRINTER is question 2 (ModularFitPanel: the
// verdict, the fit knob, the coupon), and the kit itself is question 3
// (ModuleKitExport, in the Files section beside the 3MF).
//
// THE FLOW IT SELLS: print the seam COUPON first (one small plate, twice),
// tune `joint_fit` until the pair clicks shut flush with no seam gap, then cut
// the module KIT at that fit — the fit rides both filenames so a reprint after
// tuning is attributable. The kit IS the modular export; the whole-abacus 3MF
// isn't offered in modular mode at all, because a fused monolith with dead
// sockets is a footgun, not a print.
//
// Verdicts come from `seamFit` — the TS mirror of every scad assert the seam
// geometry can trip — so a bad design is reported HERE with the knob that
// fixes it, instead of aborting inside a render the user already paid for.
//
// NOT FLAG-GATED. The construction choice is a per-design choice the user makes,
// not a rollout stage. It spent a short while behind `abacus.modular_columns`,
// which hid the feature from everyone including the person who asked for it;
// that flag is gone (migration 0144 drops the row and its overrides).

import { useState } from 'react'
import { NoticeItem, NoticeLayer } from '@/components/studio/NoticeLayer'
import { STATUS_LINE_HEIGHT, StatusLine } from '@/components/studio/StatusLine'
import { StudioSlider } from '@/components/studio/StudioSlider'
import { button, STUDIO } from '@/components/studio/theme'
import { useAbacusStudio } from './AbacusStudioContext'
import { derived, isModular, type Params, SLIDING_FIT_VALUES, seamFit } from './abacus-model'
import { buildModuleKit, moduleKitPlan } from './abacus-module-kit'
import { downloadBlob } from './download-blob'

// The rail's buttons come from theme.ts: `button('secondary')` is every
// download that is NOT the single primary action of the moment, and
// `button('primary')` is the one cyan-gradient control the rail may show at a
// time (with a paired print service that is PrintPanel's submit; without one it
// is the main file download). Two cyan buttons is two primaries, which is the
// bug that rule exists to prevent.

/** One render at a time. The coupon and the kit now sit in different sections of
 *  the rail, so the interlock they always had rides as a prop from their common
 *  owner; each component keeps its own state when mounted alone (tests, stories). */
export type SeamBusy = 'coupon' | 'kit' | null
export interface SeamBusyProps {
  busy?: SeamBusy
  onBusy?: (b: SeamBusy) => void
}

const useBusy = ({ busy, onBusy }: SeamBusyProps): [SeamBusy, (b: SeamBusy) => void] => {
  const [own, setOwn] = useState<SeamBusy>(null)
  return [busy !== undefined ? busy : own, onBusy ?? setOwn]
}

/** The line under an export button, always there: a failed render says so in
 *  it, and an empty one keeps its room, so nothing after the button moves. */
function ExportErrorSlot({ error, dataElement }: { error: string | null; dataElement: string }) {
  return error != null ? (
    <StatusLine tone="danger" dataElement={dataElement} title={`Export failed: ${error}`}>
      Export failed: {error}
    </StatusLine>
  ) : (
    <div data-element={`${dataElement}-slot`} style={{ height: STATUS_LINE_HEIGHT }} />
  )
}

/**
 * ModularFitPanel — question 2 for a modular design: what this joint asks of
 * the printer. The verdict, the one tuning knob, and the coupon that tunes it.
 * Rendered in the print rail's "Print options" section, only in modular mode.
 */
export function ModularFitPanel(props: SeamBusyProps = {}) {
  const { params, set, requestExportPass, exporterReady } = useAbacusStudio()
  const [busy, setBusy] = useBusy(props)
  const [error, setError] = useState<string | null>(null)
  const [whyOpen, setWhyOpen] = useState(false)

  const sliding = params.joint_type === 'sliding_dovetail'
  const jointSlug = sliding ? 'sliding-dovetail' : 'vertical-snap'

  // The seam's own guards, run against THIS design — every row mirrors a scad
  // assert, so a failing row means the coupon/module renders would ABORT.
  const fit = seamFit(params)
  const failing = fit.verdicts.filter((v) => !v.ok)
  // Coupon passes contain no feet. The sliding coupon also carries all three
  // calibrated compensations regardless of the currently selected kit fit.
  const couponFitOk = fit.verdicts
    .filter(
      (v) =>
        !['module_feet', 'feet_bumper', 'feet_socket', 'feet_crossbar'].includes(v.code) &&
        !(sliding && v.code === 'sliding_fit')
    )
    .every((v) => v.ok)

  const couponReady = exporterReady && couponFitOk && busy === null

  const downloadCoupon = async () => {
    setError(null)
    setBusy('coupon')
    try {
      // The live-params single-pass escape hatch: one coupon plate, printed
      // twice, IS the snap pair — the thing under test is the seam between
      // the two copies.
      const stl = await requestExportPass({ only: 'seam_coupon' })
      downloadBlob(
        new Blob([stl], { type: 'model/stl' }),
        `abacus-seam-coupon-${jointSlug}-fit${params.joint_fit}-x${params.scale_factor}.stl`
      )
    } catch (err) {
      setError(String((err as Error)?.message ?? err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div
      data-element="modular-fit-panel"
      style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
    >
      <span style={STUDIO.type.label}>Module joint fit</span>

      {/* The seam's verdict, ONE line above the slider that drives it: it
          recomputes on every step of the drag, so a box here would grow and
          shrink under the pointer. The failing rows — each naming the knob that
          fixes it, because these mirror scad asserts — open on a layer. */}
      {fit.ok ? (
        <StatusLine
          tone="ok"
          icon="check"
          dataElement="modular-seam-verdict-ok"
          title={
            sliding
              ? `Sliding joint fit OK — detent strain ${fit.strainPct.toFixed(2)}% (wood-PLA gate 1.0%); the ~1.9° seat taper is self-holding.`
              : `Vertical snap joint fit OK — snap-clip strain ${fit.strainPct.toFixed(2)}% (wood-PLA gate 1.0%).`
          }
        >
          {`Fit OK · strain ${fit.strainPct.toFixed(2)}% of 1.0%`}
        </StatusLine>
      ) : (
        <StatusLine
          tone="danger"
          dataElement="modular-seam-verdict-bad"
          action={
            <NoticeLayer
              open={whyOpen}
              onOpenChange={setWhyOpen}
              side="bottom"
              align="end"
              dataElement="modular-seam-verdict-reasons"
              trigger={
                <button
                  type="button"
                  data-action="toggle-seam-verdict"
                  aria-expanded={whyOpen}
                  style={{
                    ...button('chip'),
                    padding: '1px 9px',
                    lineHeight: '16px',
                    // a fixed width: the label never changes, nor does its place
                    minWidth: 52,
                    color: STUDIO.color.dangerInline,
                    whiteSpace: 'nowrap',
                  }}
                >
                  Why?
                </button>
              }
            >
              <NoticeItem tone="danger" dataElement="modular-seam-verdict-failures">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {failing.map((v) => (
                    <div key={v.code}>
                      {v.message} <em style={{ opacity: 0.8 }}>({v.knob})</em>
                    </div>
                  ))}
                </div>
              </NoticeItem>
            </NoticeLayer>
          }
        >
          Joint won’t fit
        </StatusLine>
      )}

      <div data-element="modular-joint-fit-control">
        <StudioSlider
          label={sliding ? 'dovetail compensation (mm)' : 'joint fit (mm)'}
          value={params.joint_fit}
          min={sliding ? SLIDING_FIT_VALUES[0] : -0.1}
          max={sliding ? SLIDING_FIT_VALUES[SLIDING_FIT_VALUES.length - 1] : 0.3}
          step={sliding ? 0.01 : 0.01}
          formatValue={(v) => `${v.toFixed(2)} mm`}
          onChange={(v) => set('joint_fit', v)}
        />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <button
          type="button"
          data-action="download-seam-coupon"
          disabled={!couponReady}
          onClick={downloadCoupon}
          title={
            couponFitOk
              ? exporterReady
                ? 'Download the seam-fit test coupon'
                : 'Preparing the 3D exporter…'
              : 'Fix the coupon geometry problems above'
          }
          style={button('secondary', { disabled: !couponReady })}
        >
          {busy === 'coupon' ? 'Rendering…' : '⬇ Seam coupon (STL)'}
        </button>
        <div data-element="modular-seam-coupon-instructions" style={STUDIO.type.note}>
          {sliding
            ? 'One bounded plate contains 0.10, 0.11, and 0.12 mm samples. Slide pairs together from the rear mouth: reject any that bind before the front stop or will not release with a firm tug; choose the loosest sample with no seated play, then regenerate the kit at that value.'
            : 'One small plate — print it twice; the pair is the vertical snap test. Tune joint fit until the copies click shut flush with no seam wiggle, then generate the kit at that fit.'}
        </div>
      </div>

      <ExportErrorSlot error={error} dataElement="modular-seam-coupon-error" />
    </div>
  )
}

/**
 * ModuleKitExport — question 3 for a modular design: the deliverable. Lives in
 * the print rail's "Files" section beside (in mono mode, instead of) the
 * whole-abacus 3MF, because a kit zip and a 3MF are the same kind of act.
 */
export function ModuleKitExport({
  primary = false,
  ...busyProps
}: SeamBusyProps & { primary?: boolean }) {
  const { params, requestExportModuleParts, exporterReady, filamentMap, catalog } =
    useAbacusStudio()
  const [busy, setBusy] = useBusy(busyProps)
  const [error, setError] = useState<string | null>(null)

  const on = isModular(params)
  const fit = seamFit(params)

  // What the kit would contain, from the same plan the build uses. Only
  // meaningful in modular mode (the kit build throws on a mono design).
  const plan = on ? moduleKitPlan(params, filamentMap) : null

  const kitReady = exporterReady && fit.ok && on && busy === null

  const downloadKit = async () => {
    setError(null)
    setBusy('kit')
    try {
      // Snapshot-once bundle: all six module passes render from ONE params
      // value inside the viewer, and the kit builds from that exact snapshot.
      const parts = await requestExportModuleParts()
      const kit = buildModuleKit({
        parts,
        filamentMap,
        slotLabels: catalog.spools.map((s) => s.name),
      })
      downloadBlob(new Blob([kit.bytes as BlobPart], { type: 'application/zip' }), kit.filename)
    } catch (err) {
      setError(String((err as Error)?.message ?? err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div
      data-element="module-kit-export"
      style={{ display: 'flex', flexDirection: 'column', gap: 3 }}
    >
      <button
        type="button"
        data-action="download-module-kit"
        disabled={!kitReady}
        onClick={downloadKit}
        title={
          on
            ? fit.ok
              ? exporterReady
                ? 'Download one multi-material 3MF per module'
                : 'Preparing the 3D exporter…'
              : 'Fix the seam-fit problems above'
            : 'Switch to modular columns first'
        }
        style={
          primary
            ? button('primary', { disabled: !kitReady })
            : button('secondary', { disabled: !kitReady })
        }
      >
        {busy === 'kit' ? 'Rendering module passes…' : '⬇ Module print kit (.zip)'}
      </button>
      <div style={STUDIO.type.note}>
        {plan
          ? 'One 3MF per bead-color variant; print counts are in the filenames and the README.'
          : 'One 3MF per module variant, with print counts and assembly notes in a README.'}
      </div>

      <ExportErrorSlot error={error} dataElement="modular-seam-export-error" />
    </div>
  )
}

/** Exported for the story/test seam: the size delta is pure in `params`, so it
 *  is derivable without mounting anything — one derived() chain, evaluated at
 *  each mode. Returns [frameW, outerD] pairs. Read by ConstructionControl, which
 *  quotes it beside the construction choice it explains. */
export const modularSizeDelta = (
  p: Params
): { mono: [number, number]; modular: [number, number] } => {
  const a = derived({ ...p, seam_mode: 'mono' })
  const b = derived({ ...p, seam_mode: 'modular' })
  return { mono: [a.frameW, a.outerD], modular: [b.frameW, b.outerD] }
}
