'use client'

// FabricationRail — the studio's RIGHT docked rail (Gitea epic #5, full-bleed
// CP1a). It answers the studio's second and third questions: HOW is this design
// made, and WHAT am I committing my printer and myself to?
//   • the filament reconcile strip (how the designed colors land on the loaded
//     filaments), the printer profile and the printability verdict,
//   • "Print options" — infill, the modular joint's fit + coupon, and the two
//     slicer knobs (bead clearance, curve smoothness) behind "Advanced",
//   • the commitment: ONE primary action, and the files.
//
// NOTHING HERE MOVES ON ITS OWN. The rail is three regions (RailSlots.tsx): a
// pinned head with the title and the printer's one status line, this scrolling
// body of controls, and a pinned dock with the print button. Whatever the rail
// has to SAY goes in the head, in the dock, on the control it is about, or on a
// layer above — never in a box between two controls, where it would push
// everything under it each time the printer changed its mind.
// Mounted only on the 3D-print target, so the paper lane pays for none of it.
// The 3D model always shows the user's designed colors — the design→filament
// reconciliation is whispered by the strip, not a preview toggle.
//
// ONE PRIMARY ACTION. Paired with a print service, the cyan button is the
// PrintPanel's submit, in the dock, and the files wear the secondary style. With
// nothing to submit to, the main file (the 3MF, or the module kit) takes the
// cyan. Never two. The files keep ONE place in the rail either way — above the
// print-service section — so they do not jump when the printer comes or goes.
//
// The heavy renders stay bound to the three.js viewer; this rail calls the
// store's registered `requestExportParts()` (whole abacus + the ArUco marker
// part passes, one params snapshot) and assembles the 3MF from that bundle plus
// the store's live filamentMap/catalog. `exporterReady` gates the buttons while
// the viewer chunk is still loading.

import { useEffect, useMemo, useState } from 'react'
import { Disclosure } from '@/components/studio/Disclosure'
import { NoticeItem, NoticeLayer } from '@/components/studio/NoticeLayer'
import { RailHead } from '@/components/studio/RailSlots'
import { STATUS_LINE_HEIGHT, StatusLine } from '@/components/studio/StatusLine'
import { StudioSection } from '@/components/studio/StudioSection'
import { StudioSelect } from '@/components/studio/StudioSelect'
import { StudioSlider } from '@/components/studio/StudioSlider'
import { button, STUDIO } from '@/components/studio/theme'
import { useAbacusStudio } from './AbacusStudioContext'
import { buildAbacusThreeMf } from './abacus-3mf'
import { commitmentSummary } from './abacus-commitment'
import { isModular } from './abacus-model'
import { PRINTER_PROFILES } from './abacus-solver'
import { downloadBlob } from './download-blob'
import { FilamentPlanPanel } from './FilamentPlanPanel'
import { InfillControls } from './InfillControls'
import {
  ModularFitPanel,
  ModuleKitExport,
  type SeamBusy,
  type SeamBusyProps,
} from './ModularSeamPanel'
import { PrintCommitmentCard } from './PrintCommitmentCard'
import { PrintPanel } from './PrintPanel'
import { printerStatus } from './printer-status'

/** a button in the FILES row: an equal share of it, however long its label */
const EXPORT_ROW_BUTTON = { flex: '1 1 0', minWidth: 0 } as const

/**
 * ExportFiles — the "Files" section: what you can carry to a slicer yourself.
 * `primary` is true only when nothing else in the rail is the primary action
 * (i.e. no paired print service), and then the MAIN file — the 3MF, or the
 * module kit in modular mode — wears the cyan. The mono buttons are simply
 * absent in modular mode rather than shown disabled: the kit IS the file, and
 * the old "3MF is one piece — kit below" label only existed because the kit was
 * far away.
 */
function ExportFiles({ primary, ...busyProps }: { primary: boolean } & SeamBusyProps) {
  const {
    params,
    profile,
    catalog,
    filamentMap,
    servicePlan,
    exportBlocked,
    exporterReady,
    requestExportStl,
    requestExportParts,
  } = useAbacusStudio()

  // A failed export render (e.g. a marker part pass) now REJECTS instead of
  // hanging — surfaced inline under the button. Silently swallowing it would
  // recreate the markerless-print bug in UX form (Gitea #12).
  const [exportError, setExportError] = useState<string | null>(null)

  const modular = isModular(params)
  const canExport = exporterReady && !exportBlocked
  const summary = useMemo(
    () =>
      commitmentSummary({
        params,
        filamentMap,
        catalog,
        plan: servicePlan ?? null,
        printer: { kind: 'unpaired' },
      }),
    [params, filamentMap, catalog, servicePlan]
  )

  // the multi-material 3MF — the print projection's colors baked in as one
  // co-registered body per filament slot (#9), plus the ArUco corner marker
  // bodies from their own part renders (#12). Falls back to the raw colorless
  // STL for anyone whose slicer wants that.
  const onExport3mf = async () => {
    setExportError(null)
    try {
      const parts = await requestExportParts()
      const { bytes } = buildAbacusThreeMf({
        ...parts, // stl + marker/feet part renders + the params snapshot they rendered from
        filamentMap,
        slotLabels: catalog.spools.map((s) => s.name),
      })
      downloadBlob(
        new Blob([bytes as BlobPart], { type: 'model/3mf' }),
        `abacus-${params.cols}col-x${params.scale_factor}.3mf`
      )
    } catch (err) {
      setExportError(String((err as Error)?.message ?? err))
    }
  }

  const onExportPlainStl = async () => {
    setExportError(null)
    try {
      const stl = await requestExportStl()
      downloadBlob(
        new Blob([stl], { type: 'model/stl' }),
        `abacus-${params.cols}col-x${params.scale_factor}.stl`
      )
    } catch (err) {
      setExportError(String((err as Error)?.message ?? err))
    }
  }

  return (
    <StudioSection label="Files" dataElement="abacus-section-files">
      {primary && <PrintCommitmentCard summary={summary} />}
      {modular ? (
        <>
          <ModuleKitExport primary={primary} {...busyProps} />
          <div data-element="modular-kit-caveat" style={{ ...STUDIO.type.note, fontSize: 10 }}>
            End modules carry engraved marker pockets, not printed markers. Words on the top/bottom
            rails and front/back walls print on the one-piece abacus only.
          </div>
        </>
      ) : (
        // the FILES row: the two files side by side, equal widths
        <div data-element="abacus-studio-export-row" style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            data-action="export-3mf"
            onClick={onExport3mf}
            disabled={!canExport}
            title={
              exportBlocked
                ? `Fix the errors above to print on ${profile.label}`
                : exporterReady
                  ? 'Download a print-ready multi-material 3MF'
                  : 'Preparing the 3D exporter…'
            }
            style={{
              ...(primary
                ? button('primary', { disabled: !canExport })
                : button('secondary', { disabled: !canExport })),
              ...EXPORT_ROW_BUTTON,
            }}
          >
            ⬇ 3MF
          </button>
          <button
            type="button"
            data-action="export-stl"
            onClick={onExportPlainStl}
            disabled={!canExport}
            style={{ ...button('secondary', { disabled: !canExport }), ...EXPORT_ROW_BUTTON }}
          >
            ⬇ plain STL
          </button>
        </div>
      )}
      {/* The line under the buttons is always there, so a failed export can say
          so without pushing the print section down. */}
      {exportError != null ? (
        <StatusLine
          tone="danger"
          dataElement="abacus-studio-export-error"
          title={`Export failed: ${exportError}`}
        >
          Export failed: {exportError}
        </StatusLine>
      ) : (
        <div
          data-element="abacus-studio-export-error-slot"
          style={{ height: STATUS_LINE_HEIGHT }}
        />
      )}
    </StudioSection>
  )
}

export function FabricationRail() {
  const {
    params,
    set,
    profileId,
    setProfileId,
    profile,
    overrides,
    setOverrides,
    design,
    thhFilaments,
    connections,
    printerExpected,
    selectedConnectionId,
    selectConnection,
    catalog,
    servicePlan,
    unpinnedServicePlan,
    servicePlanUnavailable,
    servicePlanUnavailableDetail,
    planPending,
    planIsEarlier,
    printerNotAnswering,
    rosterNotAnswering,
    planNotAnswering,
    recheckPrinter,
    printerRechecking,
    unplacedRoles,
    filamentMap,
    solveResult,
    errors,
    warnings,
    exportBlocked,
    scaleFix,
    clearanceFix,
    requestExportParts,
    requestExportModuleParts,
    setRevealIntrinsic,
    setHighlightRole,
    modelPick,
    playerId,
  } = useAbacusStudio()

  // Modular columns (Gitea #30): the whole-abacus exports would print a
  // fused-seam monolith with dead sockets, so in modular mode the Files section
  // offers the kit instead. The print-service panel does NOT switch away: it
  // submits the kit (Gitea #32), packing every module onto one bed, and refuses
  // only when the modules genuinely don't fit one plate.
  const modular = isModular(params)

  // One render at a time across the two seam downloads — they sit in different
  // sections now (fit/coupon in Print options, kit in Files), so the interlock
  // they always had lives here, in their common owner.
  const [seamBusy, setSeamBusy] = useState<SeamBusy>(null)

  // Rebuilt only when the requestor identity changes, so the panel's submit
  // mutation isn't handed a fresh object every render.
  const kitPrint = useMemo(() => ({ requestExportModuleParts }), [requestExportModuleParts])

  // why the print service has no answer at all, if it has none (the roster read
  // wins; the plan read never fires without a roster)
  const unavailable = thhFilaments.unavailable ?? servicePlanUnavailable

  // The single primary action. When the panel can actually offer a submit, that
  // is the point of the rail and the files are a fallback; otherwise there is
  // nothing to submit to, so the file IS the commitment and takes the cyan —
  // and the commitment card with it. "Paired" is not enough: a paired printer
  // whose service is unreachable, or whose roster is empty, leaves the
  // download as the only real action, and it must not hide below a dead panel.
  // Loading is not a degrade — the panel is about to offer the submit. Nor is
  // not knowing yet: `printerExpected` answers from what this browser saw last
  // time until the connections read lands, so the files do not change their look
  // a moment after the page opens.
  const submitOffered = printerExpected && unavailable == null && !thhFilaments.rosterEmpty
  const files = <ExportFiles primary={!submitOffered} busy={seamBusy} onBusy={setSeamBusy} />

  // The printer stopped answering, and the rail is still standing on what it said
  // last (the hooks keep it — see `not-answering.ts`). Shown only while there IS
  // something on screen to explain: when nothing earlier is in hand the print
  // panel's own "unreachable" state says it instead.
  const showNotAnswering = printerNotAnswering && unavailable == null
  // The printer's one status line, in the rail's head. It is always there and
  // always one line: asking, answering, not answering — the words change, the
  // rail under them does not.
  const status = printerStatus({
    unavailable,
    rosterLoading: thhFilaments.isLoading,
    planPending,
    notAnswering: showNotAnswering,
    rosterNotAnswering,
    rosterReadAt: thhFilaments.rosterReadAt,
    rosterEmpty: thhFilaments.rosterEmpty,
    externalUnprintable: thhFilaments.externalUnprintable,
  })
  // The mapping has no rows of its own until the printer's first answer. While
  // one may still come — the first read is in flight, or it went unanswered and
  // is being asked again — the list draws every part as waiting, so it has its
  // full height from the first paint. A settled "no" (nothing paired, a refusal)
  // waits for nothing.
  const awaitingFirstAnswer =
    printerExpected &&
    (thhFilaments.isLoading ||
      planPending ||
      unavailable === 'unreachable' ||
      unavailable === 'error')

  // The printability verdict's layer: closed for good once the design prints.
  const [verdictOpen, setVerdictOpen] = useState(false)
  const hasReasons = solveResult.reasons.length > 0
  useEffect(() => {
    if (!hasReasons) setVerdictOpen(false)
  }, [hasReasons])

  return (
    <div
      data-component="fabrication-rail"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: STUDIO.space.rail,
        // the head above carries its own top spacing
        padding: '4px 16px 16px',
        color: STUDIO.color.text,
        fontSize: 12,
      }}
    >
      <RailHead>
        <div
          data-element="fabrication-rail-head"
          style={{
            // the rule under the head is inset like every section rule in the
            // rail, so the padding sits on a wrapper and the rule on this box
            margin: '0 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            padding: '14px 0 10px',
            borderBottom: `1px solid ${STUDIO.color.border}`,
            color: STUDIO.color.text,
            fontSize: 12,
          }}
        >
          <div style={{ ...STUDIO.type.heading, letterSpacing: '0.02em' }}>3D print</div>
          <StatusLine
            tone={status.tone}
            // good news is told quietly: a green dot beside plain muted words
            ink={status.tone === 'ok' ? STUDIO.color.muted : undefined}
            title={status.title}
            dataElement="printer-status"
            action={
              status.retry ? (
                <button
                  type="button"
                  data-action="recheck-printer"
                  disabled={printerRechecking}
                  onClick={recheckPrinter}
                  style={{
                    ...button('chip', { disabled: printerRechecking }),
                    // small enough to sit inside the line's own height
                    padding: '1px 10px',
                    lineHeight: '16px',
                    fontWeight: 500,
                    borderRadius: STUDIO.radius.notice,
                    background: 'transparent',
                    // the label swaps to "Checking…": hold one width for both
                    minWidth: 78,
                    cursor: printerRechecking ? 'progress' : 'pointer',
                  }}
                >
                  {printerRechecking ? 'Checking…' : 'Try again'}
                </button>
              ) : undefined
            }
          >
            {status.text}
          </StatusLine>
        </div>
      </RailHead>

      {/* the single part-aware filament↔color list (Gitea #17): one row per abacus
          part, each with a thumbnail + a flecked tile of the filament it prints on.
          Hovering a row highlights that part on the 3D hero (onHighlightRole);
          hovering its tile flips the hero to the designed colors (onRevealIntrinsic).
          The reverse binding (#18): clicking a part on the hero opens its row here
          (modelPick, emitted by the viewer's raycaster). */}
      <FilamentPlanPanel
        design={design}
        catalog={catalog}
        overrides={overrides}
        servicePlan={servicePlan}
        unpinnedServicePlan={unpinnedServicePlan}
        planIsEarlier={planIsEarlier}
        notAnswering={showNotAnswering}
        awaitingFirstAnswer={awaitingFirstAnswer}
        onOverridesChange={setOverrides}
        onRevealIntrinsic={setRevealIntrinsic}
        onHighlightRole={setHighlightRole}
        modelPick={modelPick}
      />

      {/* printer profile — a first-class print setting. Its printability verdict
          (red errors block the export, amber warnings only inform) rides on the
          select's own label line and opens on a layer: it recomputes on every
          step of the bead-clearance drag further down, and as a box in the flow
          it moved the very slider that was changing it. */}
      <StudioSelect
        label="printer profile"
        value={profileId}
        options={PRINTER_PROFILES.map((p) => ({ value: p.id, label: p.label }))}
        onChange={setProfileId}
        dataElement="abacus-studio-profile"
        dataAction="select-profile"
        aside={
          hasReasons ? (
            <NoticeLayer
              open={verdictOpen}
              onOpenChange={setVerdictOpen}
              side="bottom"
              align="end"
              dataElement="abacus-studio-solver-reasons"
              trigger={
                <button
                  type="button"
                  data-action="toggle-solver-reasons"
                  data-verdict={errors.length > 0 ? 'errors' : 'warnings'}
                  aria-expanded={verdictOpen}
                  style={{
                    ...button('chip'),
                    padding: '1px 9px',
                    color: errors.length > 0 ? STUDIO.color.dangerInline : STUDIO.color.warnInline,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {errors.length > 0 ? 'Won’t print — why?' : 'Heads up'}
                </button>
              }
            >
              {errors.length > 0 && (
                <NoticeItem
                  tone="danger"
                  dataElement="abacus-studio-solver-errors"
                  title={<>Won&apos;t print on {profile.label}</>}
                  actions={
                    scaleFix != null || clearanceFix != null ? (
                      <>
                        {scaleFix != null && (
                          <button
                            type="button"
                            data-action="apply-solver-fix"
                            onClick={() => set('scale_factor', scaleFix)}
                            style={button('fix')}
                          >
                            ⤢ Scale up to {scaleFix}×
                          </button>
                        )}
                        {clearanceFix != null && (
                          <button
                            type="button"
                            data-action="apply-solver-fix"
                            onClick={() => set('clearance', clearanceFix)}
                            style={button('fix')}
                          >
                            ↕ Raise bead clearance to {clearanceFix.toFixed(2)} mm
                          </button>
                        )}
                      </>
                    ) : undefined
                  }
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {errors.map((r) => (
                      <div key={r.dim}>{r.message}</div>
                    ))}
                  </div>
                </NoticeItem>
              )}
              {warnings.length > 0 && (
                <NoticeItem
                  tone="warn"
                  dataElement="abacus-studio-solver-warnings"
                  title="Heads up"
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {warnings.map((r) => (
                      <div key={r.dim}>{r.message}</div>
                    ))}
                  </div>
                </NoticeItem>
              )}
            </NoticeLayer>
          ) : undefined
        }
      />

      {/* HOW it's made. Everything here is invisible in the finished design and
          meaningless on paper: density, the joint's tuning, and the two slicer
          knobs that used to sit in the design rail. */}
      <StudioSection label="Print options" dataElement="abacus-section-print-options">
        <InfillControls />
        {modular && <ModularFitPanel busy={seamBusy} onBusy={setSeamBusy} />}
        {/* Two real knobs that almost nobody should touch: one is a printer's
            tolerance, the other is preview/slice cost. Collapsed, not removed. */}
        <Disclosure
          label="Advanced"
          dataElement="abacus-print-advanced"
          dataAction="toggle-print-advanced"
        >
          <StudioSlider
            label="bead clearance (mm)"
            value={params.clearance}
            min={0.1}
            max={0.8}
            step={0.01}
            onChange={(v) => set('clearance', v)}
            formatValue={(v) => v.toFixed(2)}
          />
          <div data-element="abacus-clearance-note" style={STUDIO.type.note}>
            Gap between each bead and its rod. Raise it if beads bind on your printer.
          </div>
          <StudioSlider
            label="curve smoothness"
            value={params.fn}
            min={8}
            max={64}
            step={1}
            onChange={(v) => set('fn', v)}
          />
          <div data-element="abacus-fn-note" style={STUDIO.type.note}>
            Facets per curve. Higher is smoother, and slower to preview and slice.
          </div>
        </Disclosure>
      </StudioSection>

      {/* The files, in their one place: before the print-service section, whose
          content arrives on its own and would otherwise push them. */}
      {files}

      {/* which paired print service this design prints to. Only shown once the
          user has more than one — with a single connection there's nothing to
          choose and the proxy resolves it implicitly. Switching re-reads the
          printer, filament roster, capabilities, and job list for that service. */}
      {connections.length > 1 && (
        <StudioSelect
          label="print service"
          value={selectedConnectionId ?? ''}
          options={connections.map((c) => ({ value: c.id, label: c.name }))}
          onChange={selectConnection}
          dataElement="abacus-studio-print-connection"
          dataAction="select-print-connection"
        />
      )}

      {/* print-service panel (Gitea #9) — embedded (normal flow) in the rail.
          One panel, two shapes of print: in modular mode `kit` switches the
          submit onto the packed module plate (Gitea #32) instead of the
          one-piece abacus, which in modular mode would be the same footgun the
          whole-abacus download buttons are. Everything else — settings, jobs,
          filament roster — is the same abacus and is shared verbatim. */}
      <PrintPanel
        embedded
        visible={true}
        paired={printerExpected}
        params={params}
        filamentMap={filamentMap}
        catalog={catalog}
        servicePlan={servicePlan}
        overrides={overrides}
        profileId={profileId}
        printerId={thhFilaments.printerId}
        printerMultiMaterial={thhFilaments.printerMultiMaterial}
        printerBed={thhFilaments.printerBed}
        wipeTower={thhFilaments.wipeTower}
        printerBedCheckActive={thhFilaments.printerBedCheckActive}
        amsPresent={thhFilaments.amsPresent}
        externalUnprintable={thhFilaments.externalUnprintable}
        rosterEmpty={thhFilaments.rosterEmpty}
        isLoading={thhFilaments.isLoading}
        isFetching={thhFilaments.isFetching}
        connectionId={selectedConnectionId}
        // The roster read wins: when it fails the plan read never fires (an empty
        // rosterSignature disables it), so this `??` is belt-and-braces, not a
        // precedence rule anyone should rely on. The detail rides unconditionally
        // because only the PLAN hook can produce 'refused', and the panel shows
        // the detail only under that reason — so a catalog failure can never wear
        // the planner's words.
        unavailable={unavailable}
        unavailableDetail={servicePlanUnavailableDetail}
        planNotAnswering={planNotAnswering}
        planPending={planPending}
        exportBlocked={exportBlocked}
        unplacedRoles={unplacedRoles}
        requestExportParts={requestExportParts}
        playerId={playerId}
        kit={modular ? kitPrint : undefined}
      />
    </div>
  )
}
