# Implement positional tier lock player selection system — Full Court WNBA

**Type:** Feature · **Priority:** High · **Epic:** Player Selection & Lineup Rules

---

## Overview

Implement a descending tier lock system for the Full Court daily player selection flow. Replaces any previous unconstrained selection with slot-based tier rules that force roster diversity and reduce ties — with zero math required from the user.

---

## Background

Research found that a salary cap (while strategically rich) adds cognitive friction for casual fans. The positional tier lock achieves the same anti-stacking goal through slot rules alone: guard and post slots are restricted to elite/star players (Tier 1–2), while the flex slot is restricted to starter/value players (Tier 3–4). This guarantees every valid lineup contains at least one non-premium pick, creating meaningful differentiation across the leaderboard.

---

## Tier definitions

| Tier | Label | Criteria | Example players |
|------|-------|----------|-----------------|
| T1 | Elite | All-WNBA First Team / MVP contenders | A'ja Wilson, Napheesa Collier, Kelsey Mitchell |
| T2 | Star | All-Stars / All-WNBA Second Team | Sabrina Ionescu, Paige Bueckers, Breanna Stewart |
| T3 | Starter | Reliable starters, ~14–18 PPG | Caitlin Clark, Angel Reese, Aliyah Boston |
| T4 | Value | Role players / breakout candidates | Gabby Williams, Chelsea Gray, Ezi Magbegor |

Tiers are reviewed and updated weekly by the content/data team based on rolling 3-game performance and season averages.

---

## Slot rules

| Slot | Position | Allowed tiers | Blocked tiers |
|------|----------|---------------|---------------|
| Guard | Guards only | T1, T2 | T3, T4 |
| Post | Posts / forwards only | T1, T2 | T3, T4 |
| Flex | Any position | T3, T4 | T1, T2 |

Users must fill all 3 slots with players from different teams where possible (stretch goal — see future work).

---

## Acceptance criteria

- [ ] Player pool is tiered (T1–T4) and tier assignments are stored in the database with a `valid_from` / `valid_to` date range to support weekly updates
- [ ] Guard slot only displays guards; post slot only displays posts/forwards; flex slot displays all positions
- [ ] Guard and post slots reject T3/T4 selections at the UI and API level
- [ ] Flex slot rejects T1/T2 selections at the UI and API level
- [ ] Players already selected in one slot are greyed out / unavailable in other slots
- [ ] Slot focus auto-advances after each pick (guard → post → flex)
- [ ] Lock button is disabled until all 3 slots are filled with valid picks
- [ ] Lineup is validated server-side on submission — invalid tier/slot combos are rejected with a clear error
- [ ] Players with no game scheduled that day are marked inactive and unselectable
- [ ] UI surfaces the tier rule per slot ("T1 or T2 only") inline in the empty slot card

---

## UI specs

Reference the approved mockup (Full Court tier lock mockup, April 2026). Key details:

- Slot cards use distinct color coding: blue (guard), green (post), purple (flex)
- Player rows display: initials avatar, full name, key stat line (PPG · secondary stat · team), position tag
- Ineligible players for the active slot render at reduced opacity (locked-out state)
- Selected player rows highlight with the slot's accent color
- Game day strip at top shows today's matchups with live game indicator
- Lock button activates (green) only when lineup is complete and valid

---

## Out of scope for this ticket

- Tiebreaker / score prediction input (separate ticket)
- Salary cap system (parked — revisit post-launch)
- Ownership percentage display
- Notifications / reminders to set lineup

---

## Future work

- Add a "no duplicate team" rule to the flex slot to prevent stacking teammates
- Weekly tier update admin UI for the content team
- Expose tier history in player profile pages
