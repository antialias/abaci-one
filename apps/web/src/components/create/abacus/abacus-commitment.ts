import type { FilamentPlanResponseV1 } from '@eink/print-dialog'
import type { FilamentCatalog } from './abacus-catalog'
import { INFILL_OPTIONS, type InfillLevel, infillOption, resolveInfill } from './abacus-infill'
import {
  bumperLabel,
  type FilamentMap,
  frameW,
  isModular,
  matchBumper,
  outerD,
  type Params,
} from './abacus-model'
import { moduleKitPlan } from './abacus-module-kit'
import { type PrintPlan, roleShifted } from './abacus-plan'
import type { FeetSupportGate } from './abacus-print-panel-state'

export type CommitmentKey =
  | 'pieces'
  | 'filaments'
  | 'supports'
  | 'feet'
  | 'infill'
  | 'jobs'
  | 'time'
export const COMMITMENT_ORDER: readonly CommitmentKey[] = [
  'pieces',
  'filaments',
  'supports',
  'feet',
  'infill',
  'jobs',
  'time',
]
export const COMMITMENT_LABELS: Record<CommitmentKey, string> = {
  pieces: 'pieces',
  filaments: 'filaments',
  supports: 'supports',
  feet: 'feet',
  infill: 'infill',
  jobs: 'jobs',
  time: 'time',
}
/** One thing a row can say: its value, and the note under it. */
export interface CommitmentFace {
  value: string
  note?: string
}
export interface CommitmentLine extends CommitmentFace {
  /** Every OTHER face this row can come to show WITHOUT the user doing anything
   *  — the printer's answer swaps them (a re-pack, a spool swap, a plan). The
   *  card stacks them, unseen, with the face that shows, so the row is always as
   *  tall as its tallest face and the rows and controls under it never move on
   *  their own. Value and note are held together: "one job" and the two-job
   *  sentence are different heights. Faces that follow only the user's own
   *  choices are not listed: a click may move what it changes. */
  heldAs?: readonly CommitmentFace[]
}
export type CommitmentSummary = Record<CommitmentKey, CommitmentLine>
export interface FilamentPlanFacts {
  loaded: number
  used: number
  shifted: number
}
export type CommitmentPlan = FilamentPlanResponseV1 | PrintPlan

const isMaterialized = (plan: CommitmentPlan): plan is PrintPlan => 'catalogSource' in plan

export function filamentPlanFacts(
  catalog: FilamentCatalog,
  plan: CommitmentPlan | null
): FilamentPlanFacts {
  if (!plan) return { loaded: catalog.spools.length, used: 0, shifted: 0 }
  if (isMaterialized(plan)) {
    return {
      loaded: catalog.spools.length,
      used: new Set(plan.assignments.filter((a) => a.spoolIndex >= 0).map((a) => a.spoolId)).size,
      shifted: plan.assignments.filter(
        (a) => ['frame', 'bead', 'text'].includes(a.role.kind) && roleShifted(a)
      ).length,
    }
  }
  return {
    loaded: catalog.spools.length,
    used: new Set(
      plan.assignments
        .flatMap((a) =>
          a.filament ? [a.filament.slotId ?? (a.filament.external ? 'external' : '')] : []
        )
        .filter(Boolean)
    ).size,
    shifted: plan.assignments.filter(
      (a) => /^(frame|bead-|text-)/.test(a.paletteId) && a.deltaE00 !== null && a.deltaE00 > 10
    ).length,
  }
}

export type CommitmentPrinter =
  | { kind: 'unpaired' }
  | {
      kind: 'paired'
      bedMm: { x: number; y: number } | null
      monochromeExternal: boolean
      supports: { enabled: boolean; interface: string | null }
      feetGate: FeetSupportGate
      /** `feetOnly`: the experimental variant (Gitea #45) — Stage A prints only
       *  the feet, Stage B prints PLA supports around them. */
      twoStage: {
        on: boolean
        feetSpool: string | null
        feetOnly?: boolean
        /** the user turned two-stage on — `on` also needs the printer's feet
         *  tray, which can change under them */
        wanted?: boolean
      }
      kit: 'none' | 'pending' | 'fits' | 'spills'
    }
export interface CommitmentInput {
  params: Params
  filamentMap: FilamentMap
  catalog: FilamentCatalog
  plan: CommitmentPlan | null
  printer: CommitmentPrinter
}

export const TIME_BAND: Record<InfillLevel, string> = {
  light: 'Quick print — light infill is the fastest frame.',
  standard: 'Baseline print time.',
  sturdy: 'Longer print — a sturdy frame adds roughly a quarter.',
  solid: 'Long print — a solid frame roughly doubles the baseline.',
}
void INFILL_OPTIONS

const SPILLS_NOTE = 'The plate preview below says which modules spill.'
const MONOCHROME_NOTE = 'Your multi-color design collapses to one filament.'
const FEET_ONLY_SUPPORTS_NOTE =
  'Experimental: nothing but the feet is TPU on the plate — the supports pop off and the feet peel.'
// the floor's plate contact is a sparse comb (two-stage-print.ts), which is why
// it comes off the plate at all — worth one line here since the paragraph that
// used to say so is gone
const TWO_STAGE_SUPPORTS_NOTE =
  'Its floor is a sparse comb against the plate, so it peels off instead of bonding.'

type PairedPrinter = Extract<CommitmentPrinter, { kind: 'paired' }>

/** `shown`, keeping room for whichever of `others` differ from it. */
function holding(shown: CommitmentFace, others: readonly CommitmentFace[]): CommitmentLine {
  const key = (face: CommitmentFace) => `${face.value}\n${face.note ?? ''}`
  const seen = new Set([key(shown)])
  const heldAs = others.filter((face) => {
    if (seen.has(key(face))) return false
    seen.add(key(face))
    return true
  })
  return heldAs.length > 0 ? { ...shown, heldAs } : { ...shown }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function kitPiecesFace(modules: number, kit: PairedPrinter['kit'], files: number): CommitmentFace {
  if (kit === 'fits') return { value: `${plural(modules, 'module')} on one plate` }
  if (kit === 'pending') return { value: `${plural(modules, 'module')} · fitting the plate…` }
  if (kit === 'spills')
    return { value: `${plural(modules, 'module')} · more than one plate`, note: SPILLS_NOTE }
  return { value: `${plural(modules, 'module')} · ${plural(files, 'file')}` }
}

const amsFilamentsFace = (loaded: number, shifted: number): CommitmentFace => ({
  value: `${plural(loaded, 'filament')} loaded · ${shifted === 0 ? 'prints true' : `${plural(shifted, 'color')} shift`}`,
})

/** The supports row for a paired printer, with two-stage `on` or not. */
function supportsFace(
  printer: PairedPrinter,
  on: boolean,
  feetOnly: boolean,
  feetSpool: string | null = printer.twoStage.feetSpool
): CommitmentFace {
  if (printer.feetGate.blocked) return { value: 'off — needed for printed feet' }
  if (!printer.supports.enabled) return { value: 'off' }
  if (on && feetOnly)
    return {
      value: `on · PLA from the frame spool, printed in the body stage around the standing feet${printer.supports.interface ? `, interface in ${printer.supports.interface}` : ''}`,
      note: FEET_ONLY_SUPPORTS_NOTE,
    }
  if (on)
    return {
      value: `on · interface in the feet filament${feetSpool ? ` (${feetSpool})` : ''}, printed in the feet stage`,
      note: TWO_STAGE_SUPPORTS_NOTE,
    }
  return {
    value: printer.supports.interface
      ? `on · interface in ${printer.supports.interface}`
      : 'on · same filament as the model',
    ...(printer.feetGate.missing.includes('support_on_build_plate_only')
      ? { note: 'Allowed to touch the model — see below.' }
      : {}),
  }
}

const jobsFace = (on: boolean, feetOnly: boolean): CommitmentFace => ({
  value:
    on && feetOnly
      ? 'two jobs · only the feet from the external spool, then supports and the body after a spool swap'
      : on
        ? 'two jobs · feet first from the external spool, then the body after a spool swap'
        : 'one job',
})

export function commitmentSummary({
  params,
  filamentMap,
  catalog,
  plan,
  printer,
}: CommitmentInput): CommitmentSummary {
  const modular = isModular(params)
  const kitPlan = modular ? moduleKitPlan(params, filamentMap) : []
  const modules = kitPlan.reduce((total, entry) => total + entry.count, 0)
  const facts = filamentPlanFacts(catalog, plan)

  let piecesLine: CommitmentLine
  if (!modular) {
    let pieces = `One piece · ${frameW(params).toFixed(1)} × ${outerD(params).toFixed(1)} mm`
    if (printer.kind === 'paired' && printer.bedMm)
      pieces += ` on a ${printer.bedMm.x} × ${printer.bedMm.y} mm bed`
    piecesLine = { value: pieces }
  } else if (printer.kind === 'unpaired') {
    piecesLine = kitPiecesFace(modules, 'none', kitPlan.length)
  } else {
    // the packer answers on its own (and again on every re-pack): the row keeps
    // room for each thing it can come to say
    piecesLine = holding(
      kitPiecesFace(modules, printer.kit, kitPlan.length),
      (['pending', 'fits', 'spills'] as const).map((kit) =>
        kitPiecesFace(modules, kit, kitPlan.length)
      )
    )
  }

  let filaments: CommitmentLine
  if (printer.kind === 'unpaired')
    filaments = {
      value: plural(plan ? facts.used : facts.loaded, 'filament'),
      note: 'Load them in your slicer.',
    }
  else if (printer.monochromeExternal)
    // NOT held: the one-external-spool note follows the printer's hardware (an
    // AMS or none), which is known before this card is drawn and changes only
    // when somebody changes the printer.
    filaments = {
      value: `No AMS · one color: ${catalog.spools[0]?.name ?? 'the loaded spool'}`,
      note: MONOCHROME_NOTE,
    }
  // the printer's plan flips "prints true" and "N colors shift" by itself
  else
    filaments = holding(amsFilamentsFace(facts.loaded, facts.shifted), [
      amsFilamentsFace(facts.loaded, 0),
      amsFilamentsFace(facts.loaded, Math.max(facts.shifted, 2)),
    ])

  // Two-stage is the user's choice, but whether it is ON also takes the
  // printer's feet tray — a spool swap or a recheck flips it under them, and
  // with it the supports, jobs and time rows. Once they ask for it, each of
  // those rows keeps room for what it says with two-stage on (either variant)
  // and off.
  const twoStage =
    printer.kind === 'paired'
      ? { on: printer.twoStage.on, feetOnly: !!printer.twoStage.feetOnly }
      : { on: false, feetOnly: false }
  const flips: readonly (readonly [boolean, boolean])[] =
    printer.kind === 'paired' && printer.twoStage.wanted
      ? [
          [true, false],
          [true, true],
          [false, false],
        ]
      : []

  const heldFeetSpool =
    filamentMap.feet !== undefined ? (catalog.spools[filamentMap.feet]?.name ?? null) : null
  const supports: CommitmentLine =
    printer.kind === 'unpaired'
      ? {
          value: 'set in your slicer',
          ...(params.feet_mode === 'printed' && params.show_frame
            ? {
                note: 'Printed feet stand the abacus off the bed, so the bottom face needs supports.',
              }
            : {}),
        }
      : holding(
          supportsFace(printer, twoStage.on, twoStage.feetOnly),
          // while two-stage is off nobody names its feet spool; the room is held
          // for the spool the feet are on, which is the one it would name
          flips.map(([on, feetOnly]) =>
            supportsFace(printer, on, feetOnly, printer.twoStage.feetSpool ?? heldFeetSpool)
          )
        )

  let feet = 'none'
  if (params.show_frame && params.feet_mode === 'printed') feet = 'printed TPU feet · always solid'
  else if (params.show_frame && params.feet_mode === 'adhesive')
    feet = `pockets for ${matchBumper(params) ? bumperLabel(matchBumper(params)!) : 'stick-on bumpers'}`

  const infill = resolveInfill(params)
  let infillLine: CommitmentLine
  if (params.infill_linked)
    infillLine = { value: `${infillOption(infill.frame).label} — frame and beads` }
  else if (params.color_scheme === 'monochrome')
    infillLine = {
      value: `frame ${infillOption(infill.frame).label} · beads follow the frame`,
      note: "One filament means one body, so the beads take the frame's infill.",
    }
  else
    infillLine = {
      value: `frame ${infillOption(infill.frame).label} · beads ${infillOption(infill.beads).label}`,
    }

  const jobs: CommitmentLine =
    printer.kind === 'unpaired'
      ? { value: 'set in your slicer' }
      : holding(
          jobsFace(twoStage.on, twoStage.feetOnly),
          flips.map(([on, feetOnly]) => jobsFace(on, feetOnly))
        )
  const timeFace = (on: boolean): CommitmentFace => ({
    value:
      TIME_BAND[infill.frame] +
      (modular ? ' Many small pieces add travel.' : '') +
      (on ? ' Two jobs, with a spool swap between.' : ''),
  })
  const time = holding(
    timeFace(twoStage.on),
    flips.map(([on]) => timeFace(on))
  )
  return {
    pieces: piecesLine,
    filaments,
    supports,
    feet: { value: feet },
    infill: infillLine,
    jobs,
    time,
  }
}
