---
name: BDL UTC date mismatch
description: BallDontLie filters games by UTC date; WNBA evening games (≥ 8 pm ET) fall on the next UTC calendar day and are missed if you only query the ET date.
---

BDL stores game start times in UTC. The `date` field on a BDL game and the `start_date`/`end_date` filter params both use UTC calendar dates.

WNBA games starting at 8 PM ET or later cross midnight UTC:
- 8 PM EDT = 00:00 UTC next day → BDL labels as D+1
- 10 PM EDT = 02:00 UTC next day → BDL labels as D+1

**Why this matters:** Querying BDL for ET date D only returns games BDL labels as UTC date D — i.e., last night's late-ET games (labeled D by BDL), while tonight's late-ET games (labeled D+1 by BDL) are silently skipped.

**Fix (in `balldontlie.ts`):** `fetchWnbaGamesByDate(date)` queries `start_date=date&end_date=date+1_UTC_day`, then filters results by converting each game's BDL UTC timestamp back to ET using `Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" })`. Only games whose ET date matches the requested date are returned.

**How to apply:** Any code that fetches WNBA games by ET date must use this two-day window + ET-filter pattern. Do not query BDL with only `start_date=date&end_date=date`.
