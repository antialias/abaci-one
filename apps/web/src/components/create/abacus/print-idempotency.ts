/**
 * Content-bound idempotency keys for abacus print submits.
 *
 * THH dedupes a submit on `(printerId, idempotencyKey)` ALONE — it never
 * compares the model or ticket (verified in the gateway: `find_idempotent`
 * matches the key and returns the existing job's view at HTTP 202, no payload
 * check). So a key is only safe to reuse for the *same logical print*: reusing
 * it after the design changed makes THH silently replay the OLD job while
 * reporting success, and the edit is lost.
 *
 * Binding the key to the panel's lifetime (mint once, reset on success) breaks
 * exactly this way: if a submit's 202 is lost in transit, the key survives, and
 * the next submit — with edited settings — is deduped onto the stale job.
 *
 * The fix here binds the key to a SIGNATURE of everything that determines the
 * print. An unchanged resubmit (the lost/ambiguous-response retry idempotency
 * exists for) keeps its key, so THH safely replays the one job. Any edit
 * rotates the key, so the edit becomes a new job instead of a silent no-op.
 */
import type { TicketStartPolicy, TicketStyle } from '@eink/print-dialog'
import type { ThhBedGeometry, ThhWipeTowerCapability } from '@/lib/abacus/print/filament-wire'
import { fnv1a32Hex } from '@/lib/fnv1a'
import { stableStringify } from '@/lib/stable-stringify'
import type { FilamentMap, Params } from './abacus-model'
import type { TwoStageVariant } from './two-stage-print'

/** A minted key paired with the content signature it was minted for. */
export interface IdempotencyToken {
  readonly sig: string
  readonly key: string
}

/** Which stage of a two-stage feet print (Gitea #38) a submit is, and which
 *  variant (Gitea #45) — the feet-only Stage A is a different job from the
 *  TPU-floor one off the same design. */
export type TwoStageSignature =
  | {
      readonly stage: 'A'
      readonly atZMm: number
      readonly feedFamily: string
      readonly variant: TwoStageVariant
    }
  | {
      readonly stage: 'B'
      readonly continuesJobId: string
      readonly variant: TwoStageVariant
      /** The Stage B attempt this one replaces, when an earlier one failed or was
       *  canceled (a clog, a knocked-off part). THH dedupes on the key ALONE, so a
       *  retry that reused the dead attempt's key would get the dead attempt's view
       *  back at 202 and never print. Absent while the first attempt is the only
       *  one — which is what keeps a lost-response resend a safe replay, since the
       *  record only learns an attempt's id once its submit returned. */
      readonly retryOf?: string
      /** The operator vouched for the plate (see TwoStageChain). A vouched submit is a
       *  different declaration from the one the service refused, so it is a different job. */
      readonly vouched?: true
      /** The submit asked the service to start Stage B itself once the external feed
       *  clears (see TwoStageChain.startWhenFeedClears). A ticket that may move the
       *  printer with no tap is a different declaration from one that waits for it. */
      readonly unattended?: true
    }

/** Everything a submit encodes that changes the physical artifact. `slotLabels`
 *  are the catalog spool names the model embeds; the rest are the user's knobs. */
export interface AbacusPrintSignatureInputs {
  readonly params: Params
  readonly filamentMap: FilamentMap
  readonly slotLabels: readonly string[]
  readonly style: TicketStyle
  readonly startPolicy: TicketStartPolicy
  /** The support-interface pick riding the ticket (THH#367) — `null` when
   *  supports are off or the interface prints in the model material. Changing
   *  the pick changes the physical print, so it must rotate the key. */
  readonly supportInterfaceSlotId: string | null
  /** Live layout constraints used to center the model and pack its tower. A THH profile refresh
   *  can change the emitted 3MF without a user edit, so it must rotate the key too. */
  readonly printerBed?: ThhBedGeometry
  readonly wipeTower?: ThhWipeTowerCapability | null
  /** The module kit's packed arrangement (Gitea #32) — `kitPlateSignature(layout)`,
   *  or absent on a one-piece print. The inputs above DERIVE the layout today, so
   *  this is belt-and-braces; it earns its place the moment the packer itself
   *  changes (a heuristic tweak, or the swap to `@eink/plate-packing`), because
   *  then the same design packs onto a different plate with none of the fields
   *  above moving — and reusing the key there would replay the old arrangement. */
  readonly kitLayout?: string
  /** Two-stage feet print (Gitea #38): Stage A and Stage B share every input
   *  above by design (THH's identity gate demands it), so without this they'd
   *  share a key and THH would replay Stage A at 202 instead of chaining B. */
  readonly twoStage?: TwoStageSignature | null
}

/** The content signature: identical inputs → identical string, any change → a
 *  different string. Err toward including anything the user can edit — an extra
 *  rotation only costs a safe replay; a missed field risks a silent stale print. */
export function abacusPrintSignature(inputs: AbacusPrintSignatureInputs): string {
  return stableStringify({
    params: inputs.params,
    filamentMap: inputs.filamentMap,
    slotLabels: inputs.slotLabels,
    style: inputs.style,
    startPolicy: inputs.startPolicy,
    supportInterfaceSlotId: inputs.supportInterfaceSlotId,
    printerBed: inputs.printerBed,
    wipeTower: inputs.wipeTower,
    kitLayout: inputs.kitLayout,
    twoStage: inputs.twoStage ?? null,
  })
}

/**
 * The filename the 3MF is uploaded under — content-bound, for the same reason
 * the idempotency key is.
 *
 * THH derives a model's IDENTITY from its filename: `normalizeModelKey` takes
 * the basename, strips the extension, a trailing Bambu `_plate_N` suffix and a
 * trailing copy counter, then lowercases. That key addresses the cached mesh its
 * ghost/orbit viewer renders. A constant name like `abacus-13col.3mf` therefore
 * collapses EVERY 13-column design onto one model, and the viewer shows whichever
 * abacus THH cached first no matter what we just sent. (THH treating a filename
 * as content identity is its own bug, tracked separately — this keeps us honest
 * regardless of when that lands.)
 *
 * Binding the name to the same signature the idempotency key uses gives distinct
 * designs distinct models, and an unchanged resubmit the same one.
 *
 * The `h` prefix on the hash is load-bearing: THH's copy-counter rule strips a
 * trailing `-<digits>`, and an all-digit hex hash (~2.3% of them) would be eaten
 * right back off, silently restoring the collision we are fixing.
 *
 * `kind: 'kit'` names a packed module plate (Gitea #32). The hash already parts
 * the two — a kit's params carry a modular `seam_mode` — so this is for the
 * human reading the job list, who otherwise can't tell a one-piece 13-column
 * abacus from the 13 modules that assemble into one.
 */
/** What the USER has set for a print: the design, its pins, the profile and
 *  settings, and which kind of print it is. */
export interface AbacusPrintSubjectInputs {
  readonly params: Params
  readonly overrides: Readonly<Record<string, string>>
  readonly profileId: string | null | undefined
  readonly style: TicketStyle | null | undefined
  /** the two-stage variant in force, or null for a single print */
  readonly twoStage: TwoStageVariant | null
  readonly kit: boolean
  readonly printerId: string | null | undefined
}

/**
 * One string for the print a submit's RESULT is about. The dock shows "That
 * print didn't go through" / "Job submitted" only while this is unchanged since
 * the submit: once the user edits the print, the dock says what holds it now.
 *
 * Deliberately narrower than `abacusPrintSignature`: it has none of the
 * printer's side (the roster, the mapping it gave, its bed), which re-reads on
 * a timer. A result that vanished because the printer re-answered would vanish
 * under the reader, with nothing they did to explain it. And it is by content,
 * so a settings re-read that returns the same values leaves the result alone.
 */
export function abacusPrintSubject(inputs: AbacusPrintSubjectInputs): string {
  return stableStringify({
    params: inputs.params,
    overrides: inputs.overrides,
    profileId: inputs.profileId ?? null,
    style: inputs.style ?? null,
    twoStage: inputs.twoStage,
    kit: inputs.kit,
    printerId: inputs.printerId ?? null,
  })
}

export function abacusModelFileName(
  cols: number,
  sig: string,
  kind: 'abacus' | 'kit' = 'abacus'
): string {
  const stem = kind === 'kit' ? 'abacus-kit' : 'abacus'
  return `${stem}-${cols}col-h${fnv1a32Hex(sig)}.3mf`
}

/**
 * Resolve the idempotency token for a submit whose content hashes to `sig`.
 * Reuses `prev` iff it was minted for the same signature; otherwise mints a
 * fresh key via `mint`. Pure — the panel keeps the returned token in a ref and
 * clears it to `null` on success so the next print (even an identical one) is a
 * new job.
 */
export function resolveIdempotencyKey(
  prev: IdempotencyToken | null,
  sig: string,
  mint: () => string
): IdempotencyToken {
  return prev && prev.sig === sig ? prev : { sig, key: mint() }
}
