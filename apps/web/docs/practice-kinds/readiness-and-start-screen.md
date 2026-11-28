# Readiness, levels and the start screen (proposal)

Status: **proposal, 2026-11-28. Not agreed, nothing built.** Once agreed it becomes amendment A28 of
`plan-of-record.md` and replaces the parts of §1.3, §5 and K6–K8 it contradicts (listed at the end).

The owner's direction (2026-11-28): each kind has an entry rule shaped like the equations one; a kind's
own results make that kind harder and nothing else; a kind that becomes ready turns itself on.

## 1. Three questions every kind answers

For one kid, today, each kind answers three questions. The session builder and the start screen ask
the same ones and show the same answers.

| Question | Answer | Where it shows |
|---|---|---|
| **Can they do it yet?** | yes, or "not yet" with the reason and how far along | start screen row; the plan's trace |
| **At what level?** | a step on the kind's own ladder, in plain words | start screen row; summary |
| **Do they still need it?** | practising, or "mastered: back now and then" | start screen row |

All three are worked out from the kid's recorded tries each time a session is built. Nothing new is
stored about the kid, so a rule can be changed and every kid's standing follows at once.

## 2. Can they do it yet (entry)

| Kind | Opens when | Its problems use |
|---|---|---|
| Abacus | always | today's rule |
| Visualization | today's rule (a grown-up marks a skill ready for it) | unchanged |
| Equations | today's entry rule | unchanged |
| **Read the abacus** | always | columns from its level |
| **Flash** | by the test Equations already uses, so it opens when Equations does (a skill is practised enough, known well, and right 80 % of the last 15 times; the first group of skills has to pass) | only the skills that pass |
| Set the abacus (sketch) | always; needs the camera | columns from its level |
| Friends of 5 and 10 (sketch) | the kid is learning a complement skill | those facts |
| Listening (sketch) | Flash has reached level 3 | the Flash skills |

**Per skill, never one bar for the kid.** Checked on the real kids (last 60 days, first tries):
Sonia is at 79 % in Visualization and Fern at 75 %. A rule of "80 % in Visualization" would lock both
out, the same mistake as the first equations gate. Sessions aim at weak skills on purpose, so the
average is low while many single skills are solid. The equations test is per skill and was tuned on
these kids (September: 27 skills for Sonia, 9 for Fern; not re-run today). Flash reuses it as it is:
one test, two kinds, no second set of numbers to tune.

**Tested on real kids before it is switched on.** Each rule is a pure function of a kid's history.
Before a kind is turned on, the rule is run over every real kid and the owner sees who gets what.

## 3. At what level (a kind's own ladder)

A kind lists its levels in order. One shared rule moves a kid along any ladder:

- **Up** when 9 of the last 10 first tries at this level were right.
- **Down** when 5 or fewer of the last 10 were right.
- The level changes **between sessions**, never inside a part (a part's problems are chosen before it
  starts).
- **Placement, not a climb from zero.** A kind starts a kid where their other practice already puts
  them. Read the abacus starts at the widest number the kid works with.
- A grown-up can nudge it: **Easier / Harder** on the start screen.
- Every try records the level it was asked at, so the level is read from the tries.

| Kind | Ladder |
|---|---|
| Read the abacus | 1, 2, 3, 4 columns; then a glimpse: the picture hides after 2 s, then 1 s |
| Flash | how many numbers (2 → 3 → 5 → 7) and how fast (1.5 s → 1.0 s → 0.7 s per number). Which facts appear comes from the kid's skills, not the ladder |
| Set the abacus (sketch) | 1 to 4 columns, then against a clock |
| Friends (sketch) | no clock → 5 s → 3 s |
| Listening (sketch) | Flash's ladder, spoken |

Results stay inside the kind: they are recorded and shown, and the main skill model does not read them.

## 4. Do they still need it (fading out)

A kid who passes a ladder's top level has **mastered** that kind. It stops taking turns and comes
back for one short review about every fifth session. If the review goes badly it returns to regular
practice. Flash and Listening have long ladders and do not fade. Friends fades when the complement
skills are mastered in the main skill model.

## 5. What goes into today's session

The session keeps today's rhythm and today's length: **three practice blocks, a game after each,
then the song.** A block is one family of kinds:

| Block | Main kind | Extra kinds |
|---|---|---|
| On the abacus | Abacus | Read the abacus, Set the abacus, Friends |
| In your head | Visualization | Flash, Listening |
| Number sentences | Equations | (with the abacus / without it / half-and-half) |

1. **A block has two seats when it is at least 5 minutes long** (15- and 20-minute sessions),
   otherwise one. Both real kids practise 20 minutes almost every time.
2. **The main kind keeps the first seat.** Nothing the kids do today is dropped.
3. **The extra kinds take turns for the second seat**, least recently practised first. The two kinds
   run back to back with a short "Next: Flash" screen and **no game between them**: the half-and-half
   equations choice, used for every block.
4. With one seat (short sessions) the main kind and the extras alternate, session by session.
5. **One new thing at a time.** At most one never-practised kind per session.
6. The second seat is short: 2 minutes, about ten quick problems. It comes out of that block's main
   kind. At 20 minutes: Abacus about 4½ min + Read the abacus 2; Visualization 4½ + Flash 2;
   Equations 6½.

A beginner has only the first block. Read the abacus takes its second seat from day one.

## 6. Turning on by itself

- A kind is **automatic** until a grown-up says otherwise: on from the day the kid is ready.
- The first session shows it marked **New** on the start screen, and the kid's first part of it opens
  with a how-to card.
- A grown-up's **Off** sticks. So does turning it back on.
- A level-up is told to the kid at the end of the part. A level-down is not announced to the kid; the
  grown-up sees it on the start screen and the summary.

## 7. The start screen

Concepts: `design/start-screen/` (drawn over screenshots of today's dialog; the dialog keeps its
width, its top card, its other settings and its Let's Go button).

- **Nothing to decide by default** (`1-start.png`). The summary card shows the minutes, the problem
  count and the game length as today. Under them, a strip shows today's session: one pill per block
  with each kind's emoji and problem count, and a small game controller between the pills. Then
  "New today: Flash" and "Next time: Friends of 5 and 10" when there is something to say.
- **Session settings** (`2-settings.png`). PRACTICE MODES becomes PRACTICE: one row per block, in
  order, with a "game" divider between them. A row is the block's name and a bar of today's kinds,
  drawn as today's segments are (emoji, name, count badge, the x that turns it off). Under a bar,
  one quiet line names the block's other kinds: "Next time: …", "Mastered: …", "Not yet: …".
- **A kind's own note** opens from its segment or its name, the way the equations lock note opens
  today:
  - what the kind is, in one sentence, with its on/off switch;
  - its level in plain words, with **Easier** and **Harder** (`3-flash.png`);
  - for Equations, the abacus choice: Automatic, With the abacus, Without it, Half-and-half
    (`4-equations.png`);
  - for a kind that is not open yet, why, how far along, and "See what's needed"
    (`5-beginner.png`).
- No separate list of kinds and no new screen: everything hangs off the three rows.
- Still to settle when it is built: the dialog is 360 px wide, the concepts drew it a little wider,
  so the quiet line may wrap; a segment's width should follow its minutes.

## 8. Where an agent looks

The plan of each session keeps the trace: every kind's answer to the three questions and why it was
in or out today. The same readout is offered over MCP per kid.

## 9. What this changes in the plan of record

- §1.3 rotation over a cap of three parts → blocks with seats (the cap stays three **blocks**).
- §7 Q3 "a new kind is off until turned on" → automatic.
- K7 and K8 swap: Read the abacus is built first, Flash second.
- `Offer` gains the family, the level, the progress toward ready and the standing; the stored part
  gains its block, so the flow machine knows where the games go.
- Unchanged: one recorder, the server as the only judge, the kind folders, the three registries.

## 10. Order of work, once agreed

1. Write this up as A28 with the interfaces; one independent review.
2. The builder of sessions: blocks, seats, the three answers (server), with today's sessions
   byte-identical while no new kind is on.
3. The start screen, from the accepted mockups.
4. Read the abacus, with the shared ladder rule.
5. Flash.
6. Set the abacus, Friends, Listening: each with its own short spec first.
