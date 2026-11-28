# The start dialog before the practice plan (captured on main at 0e87b5515)

Captured 2026-11-28 from a local dev server (port 3051) with Playwright's bundled Chromium,
light theme, signed in as the local admin (Family plan). The script lives outside the repo; it
was a throwaway.

- iPad: 1180×820 @2x → 2360×1640 PNGs (page shots, backdrop included).
- Phone: 390×844 @3x → 1170×2532 PNGs. Under 480px wide the modal goes **full-screen** (no
  backdrop, no radius).
- `*-full.png` = a tall capture of the modal element only. To get it, the settings panel's own
  620px `max-height` cap was lifted and the viewport grown until nothing scrolled; nothing else
  was restyled. Where no `-full` file exists, the modal fit without scrolling.
- `*-scroll-N.png` = the real viewport, the modal's content scrolled step by step (iPad's modal
  is capped at `100vh − 2rem` and scrolls internally).

## The three students (seeded with `seed:test-students`, ladder profiles)

| file prefix | student | why |
|---|---|---|
| `beginner-` | **Beginner** (🌱, L1.add.+3.direct) | Linear readiness = locked (Basic Skills 1 of 6 solid) → Linear segment shows 🔒 with a popover note. |
| `just-unlocked-` | **Advanced** (🌳, L2.add.+9.ten), default prefs | The only seed profile that is linear-ready (Basic Skills + Five Complements "ready"). Linear weight defaults to 0, so the **graduation banner** shows. |
| `middle-` | **the same Advanced student**, prefs set to linear ×1 and all 8 practice-approved games enabled | No other seed profile is linear-ready (checked Beginner, Intermediate, Upper Intermediate, Maintenance, High Volume, Fast Responder, slow twins: all "locked"). "Middle" therefore = all three kinds on, no banner. Prefs were written through the modal's own PUT `/api/curriculum/:id/session-preferences` (same result as tapping "Turn on number sentences" and enabling games on the Settings tab). |

Games: seeded students have **no break games enabled**, so Beginner and Just-unlocked show the
"No games enabled — configure in Settings tab" stub. The full game-break UI is only in the
`middle-*` shots.

## Files (same set in `ipad/` and `phone/` unless noted)

Per student:
- `initial` — as it first opens: collapsed summary card. (iPad: the ✕ close button has the
  focus ring Radix puts on first open.)
- `settings` — after tapping the summary ("expand-config"): Session Settings panel open, top of content.
- `settings-scroll-N` — scrolled down (iPad all three; phone just-unlocked/middle).
- `settings-full` — the whole expanded modal top to bottom (iPad all three; phone just-unlocked/middle — Beginner phone fits on screen).
- `section-duration`, `section-practice-modes`, `section-purpose` (Problem mix), `section-problem-length`, `section-game-break` — expanded, each section scrolled to centre.
- `purpose-info` — the "?" popover next to PROBLEM MIX open.
- `problem-length-tooltip` — the hover tooltip on the "NN% readiness · Reinforcing mastery ⓘ" line (hover; on a real phone this needs a long-press/tap).
- `beginner-linear-lock-note` — the locked Linear segment tapped: lock-reason popover.
- `just-unlocked-settings*` — the graduation banner sits **inside the expanded panel, between Duration and Practice Modes**; it is not visible in the collapsed `initial` view.

Middle only (game breaks):
- `middle-game-break-off` — game breaks toggled off (header reads "⏸️ Off").
- `middle-game-break-auto-start` — mode = 🚀 Auto-start (label changes DEFAULT → GAME, hint changes).
- `middle-game-break-game-select` — the default-game dropdown open.
- `middle-game-break-game-picked` — a game chosen (Matching Pairs): Easy/Medium/Hard presets + "▶ Customize ⚙️".
- `middle-game-break-game-customize` / `-full` — Customize open: per-game form (Match Type, Pairs).

Not captured: the duration upgrade hover card and the free-tier PlanIndicator (admin is on
Family, nothing locked); ErrorDisplay; StartButton's progress/"skipped part" states; the
tutorial variant (needs a student with an untaught next skill); "Skip tutorial — choose skills
manually" link (only when `!canSkipTutorial`); SessionFocusInfo's remediation/tutorial
variants; dark theme; the iPad landscape `max-height:500px` two-column grid.
Transient "Saving..." / "Saved" text appears next to SESSION SETTINGS in shots taken right
after a change (auto-start, game-picked, off) — that is the real debounced-save indicator.

## Every visible string, by region (verbatim)

Screen-reader only (Dialog title/description, not visible): `Start Practice Session`, `Mixed practice` (focusDescription).

**Close** (`StartPracticeModal.tsx`): `✕` (aria-label "Close")

**Session focus card** (`SessionFocusInfo.tsx`): `✨` `Working toward: +1 = +5 - 4` (Beginner) / `Working toward: +1 = +10 - 9` (Advanced) · `Building muscle memory before advancing`

**Plan indicator** (`PlanIndicator.tsx`): `Family Plan`

**Summary card, collapsed** (`SessionConfigSummary.tsx`): `10` `min` `•` `~44` `problems` `•` `🧮` `32` `🧠` `12` [`📝` `12` when linear on] `•` `🎮` `off` | `5m` (game break minutes when on) `▼`

**Settings header** (`StartPracticeModal.tsx`): `SESSION SETTINGS` [`Saving...` | `Saved` | `Save failed`] `▲` `Collapse`

**Duration** (`DurationSelector.tsx`): `DURATION` · `5m ~22` `10m ~44` `15m ~67` `20m ~90` (middle: `~20 ~41 ~63 ~84`)

**Graduation banner** (`LinearGraduationBanner.tsx`, rendered by PracticeModesSelector): `📝` `Ready for number sentences` · `Basic Skills and Five Complements (Addition) are automatic enough to practice as horizontal number sentences (e.g. 45 + 27 = ?).` (category names bold; "is"/"are" by count) · `Turn on number sentences` · `Not yet`

**Practice modes** (`PracticeModesSelector.tsx` → `ProportionBar.tsx`): `PRACTICE MODES` · segments `🧮 Abacus ×2` (badge `32`), `🧠 Visualize` (badge `12`), `🔒 Linear` (locked) / `📝 Linear` (off, with `+`) / `📝 Linear` badge `12` (on). Each enabled segment has a red `×` disable chip; disabled ones show `+`.

**Linear lock popover** (`LinearLockNote.tsx`): `Number sentences unlock when your Basic Skills are practiced and mastered. 1 of 6 there.` · `See what's needed` (→ `/practice/:id/dashboard?tab=skills#number-sentences`). Other copy in code: `You said 'not yet' to number sentences for {names}.` / `Number sentences are not available yet.`

**Problem mix** (`PurposeDistributionBar.tsx`): `PROBLEM MIX` `?` · `🎯 Focus ×3`, `💪 Reinforce` (iPad truncates to `Reinf...`), `🔄 Review`, `⭐ Challenge` (iPad `Chall...`) · `ORDER:` `Mixed` `In Order`

**Problem-mix popover**: `PROBLEM TYPES` · `🎯 Focus 50%` `Targets skills your child is actively working to master.` · `💪 Reinforce 17%` `Extra reps on skills flagged as not yet solid.` · `🔄 Review 17%` `Revisits one stale skill per problem to prevent forgetting.` · `⭐ Challenge 17%` `Hard problems combining multiple skills, no difficulty cap.`

**Problem length** (`MaxTermsSelector.tsx`, exported as ProblemLengthSelector): `PROBLEM LENGTH` · `Shorter` `Recommended` `Longer` · `🧮 Abacus 3–5 (30%) · 🧠 Viz 3–4 (30%)` [`· 💭 Linear 4–8 (100%)`] · `96% readiness · Reinforcing mastery ⓘ` (Advanced: `100% readiness`)

**Problem-length tooltip**: `Problem Length & Mastery` · `Abacus 30% · Viz 30% · Linear 100% — Highly fluent` · `2 terms` … `8 terms` (scale) · `Shorter` `🧮2–3 🧠2 💭3–6` `Abacus 2–3 · Viz 2 · Linear 3–6` · `Recommended` `🧮3–5 🧠3–4 💭4–8` `Abacus 3–5 · Viz 3–4 · Linear 4–8` · `Longer` `🧮3–6 🧠3–5 💭4–8` `Abacus 3–6 · Viz 3–5 · Linear 4–8` · `Reinforcing 18 skills. Readiness fully reflects mastery.` (Beginner: `Reinforcing 2 skills. …`)

**Game breaks** (`GameBreakSettings.tsx`, with `GameBreakDifficultyPresets.tsx`, `GameBreakCustomConfig.tsx`):
- no games: `GAME BREAKS` `No games enabled — configure in Settings tab`
- on: `GAME BREAKS` `🎮 On` · `2m` `3m` `5m` `10m` · `🚀 Auto-start` `🎯 Kid picks` · `DEFAULT` (Kid picks) / `GAME` (Auto-start) · select `✨ No default` `▼` · hint `Kid chooses from full list` / `This game will start automatically (kid can skip)` / `This game will be highlighted as suggested`
- off: `GAME BREAKS` `⏸️ Off`
- dropdown: `🎲 Random` `⚔️ Matching Pairs` `🎵 Note Match` `🌍 Know Your World` `🧠 Memory Lightning` `⌨️ Type Racer Jr.` `🔭 Math Discovery` `✨ No default` (No default only in Kid picks). 7 entries for 8 allow-listed names.
- game picked: `🌱 Easy` `🌿 Medium` `🌳 Hard` · `▶ Customize ⚙️` / `▼ Customize ⚙️`
- customize (Matching Pairs): `Match Type` `Abacus ↔ Number` `Complement Pairs` · `Pairs` `6` `8` `12` `15`
- single-game variant (code only, not captured): `Starts automatically between parts`, `More games coming soon!`

**Timing notice** (`TimingDataNotice.tsx`): `⏱` `Review timing data →` (shows because these seeded histories carry unresolved flagged timings)

**Start** (`StartButton.tsx`): `Let's Go!` `→`

## What each control changes and where it is stored

All of the settings below live in **one per-student row**, `player_session_preferences.config`
(JSON, type `PlayerSessionPreferencesConfig`), saved through
`PUT /api/curriculum/:playerId/session-preferences` 1 s after the last change (flushed on
close/start). They are read once when the modal mounts (the modal renders nothing until prefs
and linear readiness load). The session itself gets them when "Let's Go!" builds the plan.

| control | effect | stored as |
|---|---|---|
| Summary card / Collapse | open/close the settings panel | not stored (local state) |
| Duration 5/10/15/20 | target minutes; `~N` = estimated problems | `durationMinutes` (fallback: existing plan's duration, else 10) |
| Practice-mode segment tap | weight 0→1, 1→2, 2→1 (no-op if sole active) | `partWeights.{abacus,visualization,linear}` (default 2/1/0) |
| Segment `×` | weight → 0 (not the last one) | same |
| Locked Linear | opens the why-note; cannot be enabled; effective weight forced to 0 | readiness is derived server-side (`/api/curriculum/:id/linear-veto`), gated by feature flag `linear_readiness.enabled` (gate config: minAccuracy 0.85, window 15, min 20 opportunities) |
| Banner "Turn on number sentences" | linear 0→1 | `partWeights.linear` |
| Banner "Not yet" | per-category veto, banner gone | `POST /api/curriculum/:id/linear-veto` per ready category (reason `graduation-banner-not-yet`); reversible per category in the skill manager |
| Problem-mix segment / `×` | same cycle/disable rules | `purposeWeights.{focus,reinforce,review,challenge}` (default 3/1/1/1) |
| Order Mixed / In Order | shuffle purposes or not | `shufflePurposes` (default true) |
| Problem length | shifts term-count ranges vs. per-mode comfort | `problemLengthPreference` (`shorter`/`recommended`/`longer`) |
| Game breaks header toggle | on/off | `gameBreakEnabled` |
| 2/3/5/10m | max break length | `gameBreakMinutes` |
| Auto-start / Kid picks | how the break game is chosen | `gameBreakSelectionMode` (`auto-start`/`kid-chooses`) |
| Default/Game select | which game (or random/none) | `gameBreakSelectedGame` |
| Easy/Medium/Hard | preset for that game | `gameBreakDifficultyPreset` |
| Customize + form | custom game settings | `gameBreakShowCustomize`, `gameBreakCustomConfig` |
| (which games appear) | allow-list ∩ code whitelist `PRACTICE_APPROVED_GAMES` ∩ manifest `practiceBreakReady` | `gameBreakEnabledGames` — edited on the dashboard Settings tab, not in the modal |
| Duration locks, plan pill | tier limits | account tier via `useEffectiveTier` (Family here) |
| Review timing data → | navigates to the timing review page | — |
| Let's Go! | flush prefs, build/start the session plan (or run the skill tutorial first) | creates the session plan |

## Look (Panda + inline styles)

- **Type:** Panda `fonts.body/heading` = `var(--font-inter), Inter, -apple-system, …` — no `--font-inter` is defined in the root layout, so it renders in Inter if installed, else the system UI font (what the shots show). Section labels: 0.75rem (0.625rem under 480px), 600, uppercase, letter-spacing 0.05em, gray.500. Start button 1.0625rem bold.
- **Surfaces:** modal background `linear-gradient(150deg, #ffffff 0%, #f8fafc 60%, #f0f9ff 100%)` (dark: `#1a1a2e → #16213e → #0f3460`); overlay `rgba(0,0,0,.5)` + 8px blur; shadow `0 20px 50px -12px rgba(0,0,0,.4)`. Settings card `rgba(0,0,0,.03)` fill, `1px rgba(0,0,0,.06)` border.
- **Accents:** practice modes green (`#16a34a`, tints `rgba(22,163,74,.08/.15)`); duration selection blue; Recommended pill purple; game breaks violet (`rgba(139,92,246,.2)` border + glow) with cyan text (`#0891b2`); banner Panda `green.50` bg / `green.300` border / `green.800` title / `green.600` button; Start `linear-gradient(135deg, #22c55e, #16a34a)` with `0 6px 20px rgba(34,197,94,.35)`.
- **Radii:** modal 20px (0 when full-screen), cards 12px, game-break box 10px, banner buttons 8px, collapse button 4px, close button 50% (32px; 24px on phone).
- **Width:** max 360px on iPad (min-width 360 ≥480px); full-screen below 480px wide or 700px tall.
