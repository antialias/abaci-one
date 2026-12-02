# The practice plan, readiness and the start screen

Status: **agreed by the owner, 2026-11-28** ("I'm ready to start building against this"). It is
written into `plan-of-record.md` as amendment A28, which carries the interfaces and replaces the
parts of §1.3, §5 and K6–K8 this contradicts (listed in §11). Where the two differ, A28 decides.

**Names (owner, 2026-11-28).** The three kinds a kid has today are **Abacus, Visualize and Linear**.
"Equations" is not a name in the app.

## The owner's direction

- Each kind has an entry rule shaped like Linear's. A kind's own results make that kind
  harder and nothing else.
- "The practice plan configuration stays with the kid: we keep using what was set until the teacher
  changes it."
- We align on how parts are added and removed, how a part's proportion of the practice time is
  expressed, and exactly how a part is configured when it needs special configuration.
- The start screen stays simple when the plan is simple and grows when the plan is complex. It may
  take more of the screen.

The first draft had the app choose each day's kinds (take turns, turn on by itself, fade out). That
is withdrawn. **The app never changes a kid's plan. It works out what it can and offers.**

## 1. The practice plan

One plan per kid, saved with the kid, used for every session until a grown-up changes it.

- **Parts, in order.** Each part is one kind of practice: Abacus, Visualize, Linear, Read the
  abacus, Flash, and later the others.
- **Each part has a share of the practice time** (§4), **may have a game after it** (§5), and **may
  have its own settings** (§6).
- **Every part runs in every session.**
- **The order is fixed**: on the abacus first, then in the head, then Linear. Inside each
  of those, the main kind comes first. There is no reordering.
- A kid's plan today is their current settings, read as a plan: Abacus ×2, Visualize ×1 becomes two
  parts with shares 2 and 1. Nothing changes for anyone until a grown-up changes something.

## 2. What the app works out

For one kid, each kind answers three questions from the kid's recorded tries. The answers are worked
out fresh each time, so a rule can change and every kid's standing follows.

| Question | Answer | What it does |
|---|---|---|
| **Can they do it yet?** | yes, or "not yet" with the reason and how far along | decides whether the kind can be added, and makes the "is ready" offer |
| **At what level?** | a step on the kind's own ladder | sets the difficulty inside the part (§7) |
| **Do they still need it?** | practising, or "looks mastered" | makes the "looks mastered" offer |

None of the three changes the plan.

### Entry rules

| Kind | Can be added when | Its problems use |
|---|---|---|
| Abacus | always | today's rule |
| Visualize | today's rule (a grown-up marks a skill ready for it) | unchanged |
| Linear | today's entry rule | unchanged |
| **Read the abacus** | always | columns from its level |
| **Flash** | the kid has skills that pass the test Linear already uses | only those skills |
| Set the abacus (sketch) | always; needs the camera | columns from its level |
| Friends of 5 and 10 (sketch) | the kid is learning a complement skill | those facts |
| Listening (sketch) | Flash has reached level 3 | the Flash skills |

**Per skill, never one bar for the kid.** Checked on the real kids (last 60 days, first tries): one
is at 79 % in Visualize and the other at 75 %. A rule of "80 % in Visualize" would lock both out, the
same mistake as the first Linear gate. Sessions aim at weak skills on purpose, so the average is
low while many single skills are solid. Flash reuses Linear's test as it is: one test, two
kinds, no second set of numbers to tune.

**Tested on real kids before it is switched on.** Each rule is a pure function of a kid's history.
Before a kind is released, its rule is run over every real kid and the owner sees who would be
offered what.

A kind that is not ready cannot be added, as Linear cannot today. The screen says why and how far
along the kid is.

## 3. Adding and removing

**Adding.** The plan ends with a **+ Add** tile. It lists every kind not in the plan:

- A ready kind has one line saying what it is and an **Add** button.
- A kind that is not ready says why, and how far along the kid is. It has no button.

A new part arrives with its kind's starting time (2 minutes for the short drills) and goes into its
place in the order.

**Removing.** The **×** on a part removes it, as today. The last part cannot be removed.

**Offers.** The app proposes; a grown-up decides. One offer shows at a time, on the start screen
before anything is opened:

- **"Flash is ready"**: Add to plan / Not yet. "Not yet" puts the offer away for five sessions. A
  second "Not yet" puts it away for good. The kind stays in the + Add list either way.
- **"Read the abacus looks mastered"** (the top level held for three sessions): Remove from plan /
  Keep. "Keep" puts the offer away for good.

Today's "Turn on number sentences" banner becomes the first kind of offer, and moves from inside the
settings to the start screen.

## 4. Share of the practice time

- **The session length is chosen as today**: 5, 10, 15 or 20 minutes, saved with the kid.
- **Each part shows its minutes at that length.** A part's width in the plan follows its minutes.
- **Changing a part's time**: tap the part; its panel has **−** and **+**, one minute a press.
  **A minute moves between this part and the longest other part.** The session length does not
  change.
- **The same rule covers adding and removing**: a new part's minutes come from the longest other
  part, and a removed part's minutes go back to it.
- **Changing the session length keeps the shares.** Every part's minutes follow.
- **A part is never shorter than 2 minutes.** If a session is too short to give every part 2
  minutes, the smallest parts sit out at that length, shown dimmed with "too short at 10 min", and
  return when the length does. The plan itself is not changed.

Underneath, a share is a plain number and a part's time is its share of the total, which is how
today's ×1 and ×2 already work.

## 5. Games

- A game falls **between two parts** when the first is marked "game after". There is none after the
  last part, as today.
- **A part added beside its relative joins it with no game between**: Read the abacus beside
  Abacus, Flash beside Visualize. More parts do not mean more games. This is the owner's
  half-and-half decision for Linear, used everywhere.
- Tapping the gap between two parts adds or removes a game there.
- The Game Breaks card (on or off, length, which game) is unchanged.

## 6. A part's own settings

Tapping a part opens **that part's panel** directly under the plan. Tapping it again closes it. The
panel always has, in this order:

1. The kind's name and one sentence on what it is.
2. **Time**: the − and + of §4.
3. **The kind's own settings**, only if it has any.

| Part | Its own settings |
|---|---|
| Abacus | Problem mix, order and problem length (today's controls, moved here) |
| Visualize | the same three |
| Linear | **Abacus**: Automatic, With the abacus, Without it, Half-and-half; then the same three |
| Read the abacus | Level, with Easier and Harder |
| Flash | Level, with Easier and Harder |

Problem mix, order and problem length stay one setting shared by Abacus, Visualize and Linear, as
today; the panel says so. They do not apply to Flash or Read the abacus.

Each kind brings its own settings panel and its own check of what may be saved. A new kind adds
nothing to the dialog itself.

## 7. Levels

A kind lists its levels in order. One shared rule moves a kid along any ladder:

- **Up** when 9 of the last 10 first tries at this level were right.
- **Down** when 5 or fewer of the last 10 were right.
- The level changes **between sessions**, never inside a part.
- **Placement, not a climb from zero.** A kind starts a kid where their other practice already puts
  them. Read the abacus starts at the widest number the kid works with.
- A grown-up's **Easier / Harder** is saved with the part, and the ladder carries on from there.
- Every try records the level it was asked at, so the level is read from the tries.

| Kind | Ladder |
|---|---|
| Read the abacus | 1, 2, 3, 4 columns; then a glimpse: the beads hide after 3 s, then 2.5, 2, 1.5 and 1 s (plan of record A38.3) |
| Flash | how many numbers (2 → 3 → 5 → 7) and how fast (1.5 s → 1.0 s → 0.7 s per number). Which facts appear comes from the kid's skills |
| Set the abacus (sketch) | 1 to 4 columns, then against a clock |
| Friends (sketch) | no clock → 5 s → 3 s |
| Listening (sketch) | Flash's ladder, spoken |

The level adapting by itself is the one thing here that moves without a grown-up. It is the same
kind of thing as today's problem difficulty following the kid's skills. **Confirmed by the owner,
2026-11-28.**

Results stay inside the kind: they are recorded and shown, and the main skill model does not read
them.

## 8. The start screen

Pictures: `design/start-screen/` (drawn over screenshots of today's dialog).

| Picture | State |
|---|---|
| `1-start.jpg` | First open, a three-part plan, and one offer |
| `2-settings.jpg` | Settings open, the same plan |
| `3-part.jpg` | Linear tapped: time, the abacus choice, the problem settings |
| `4-add.jpg` | + Add tapped: what can be added, and what cannot yet and why |
| `5-bigger-plan.jpg` | A five-part plan in a wider dialog, Flash tapped |
| `6-start-bigger-plan.jpg` | First open with the five-part plan |

The pictures are concepts, not screenshots. Three drawing slips to ignore: in picture 5 Linear is
drawn narrower than Visualize though both are 5 minutes; pictures 3 and 4 show the dialog a little
wider than it will be; in picture 4 part of the Listening line is in italics.

**First open.** Length, problems and games in one row; the plan as a strip, one pill per part; at
most one offer; Let's Go. A grown-up with nothing to change taps once.

**Settings open.** Three things: the length, the plan, the games. That is less than today, because
problem mix, order and length have moved into the parts they belong to.

**It grows only by what is in the plan and what is tapped.**

- More parts: a longer strip and a longer plan line.
- A tapped part: its panel.
- On an iPad or a laptop the dialog is 400 px wide for up to three parts (40 more than today, so three
  parts, two games and + Add fit on one line) and widens with each extra
  part, up to about 720 px, so the plan stays on one line. In a wide dialog a panel sets its
  settings side by side.
- On a phone the dialog fills the screen as today, and a long plan wraps at its game marks.

## 9. What a session does with the plan

1. Minutes: each part's share of the session length, never under 2 minutes (§4).
2. A part whose kind cannot run today (for example the camera is missing) sits out. The start screen
   says so before the session starts.
3. Each part's kind chooses its problems at the kid's level.
4. A game follows a part only where the plan says so.
5. The plan of each session keeps the trace: every part, its minutes, its level, and anything that
   sat out and why. The same readout is offered over MCP per kid.

## 10. Interfaces (to be completed in A28)

```ts
// Saved with the kid, inside player_session_preferences.config.
interface PracticePlan { parts: PlanPart[] }      // in session order

interface PlanPart {
  id: string              // stable inside the plan
  kind: string            // 'arithmetic' | 'read_abacus' | …
  presentation: string    // 'abacus' | 'visualization' | 'linear' | 'flash' | 'static' | …
  share: number           // > 0; minutes = share / Σ shares × durationMinutes
  gameAfter: boolean      // ignored on the last part
  settings?: unknown      // the kind's own, checked by the kind
}
```

- **No migration.** A kid without `plan` gets one derived from `partWeights` each time it is read
  (weight 0 = not in the plan, `share` = the weight, `gameAfter` true). It is written on the first
  change.
- **A kind adds, per presentation**: its family (abacus, head, sentences), its starting minutes, its
  standing for a kid (`ready`, `not-yet` with reason and progress, `looks-mastered`), its level and
  ladder, and optionally a settings schema with defaults (server) and a settings panel (browser).
- **`GET /api/curriculum/:playerId/offers`** returns, for every kind: name, emoji, family, the one
  sentence, whether it is in the plan, standing, level, starting minutes, and whether it has
  settings. The start screen draws from this alone.
- **A stored session part gains `gameAfter`.** A stored part without it means true, which is today.
- Half-and-half Linear is one plan part that becomes two session parts with no game between.

## 11. What this changes in the plan of record

- §1.3: `selectOffers`, rotation over the cap and `maxParts: 3` go. The composer takes the kid's
  plan. `minPartMinutes: 2` stays.
- §5 S5: an offer's weight becomes the plan part's share.
- §7 Q3 stands as decided: a new kind is off until a grown-up adds it.
- R5: a game no longer follows every change of part; it follows a part marked `gameAfter`.
- K6b: the start screen draws the plan and the + Add list from `/offers`, not chips.
- K7 and K8 swap: Read the abacus is built first, Flash second.
- Unchanged: one recorder, the server as the only judge, the kind folders, the three registries.

## 12. Order of work, once agreed

1. Write this up as A28 with the interfaces complete; one independent review.
2. Server: the saved plan, minutes by share, `gameAfter` in the session flow, `/offers`, the trace.
   Sessions for a plan of today's three kinds stay byte-identical.
3. The start screen, from the accepted pictures.
4. Read the abacus, with the shared ladder rule.
5. Flash.
6. Set the abacus, Friends, Listening: each with its own short spec first.

## 13. Small rules, accepted by the owner 2026-11-28

- A minute moves to and from the longest other part.
- No part under 2 minutes; the smallest sit out when a session is too short.
- No reordering.
- A kind that is not ready cannot be added.
- "Not yet" twice puts an offer away for good.
