# NF-E08 Learned source affinity

- Status: IN_PROGRESS. NF-0901 (this document and [ADR 0002](./adr/0002-reading-signals-service.md)), NF-0902 (#326), NF-0903 (#327, #328, #339) and NF-0904 (#330, "Your reading" page) are merged; NF-0905 is partial (the `learned` weight in `scoreHomeStory` is wired since #370 when "Learn from my reading" is on; the Home tools switch and card explanations are built, and owner validation after at least 14 days remains open). The owner accepted ADR 0002 on 2026-11-27. Each later story still needs its own PR and gate.
- Date: 2026-11-27
- Owner direction: learning runs server-side on the owner's OMV host, in its own service; Home stays the only personalized surface.
- Unblocks: §3.9 "User-controlled learned relevance", §3.14 STATS-03 (behavioral analytics), the NF-E06 "telemetry-gated relevance review" and part of DISC-03 (similar-feed suggestions).

## Problem

NewsFlux should learn which sources the owner values from how they read, then use that to qualify the Home, suggest similar sources and flag sources that are never read. Personalization must stay explicit, explainable and reversible.

## Evidence: Miniflux read timestamps are not enough

A read-only measurement on 2026-11-27 (60 days, 93 reading sessions, 88 feeds) tested three rules built only on Miniflux `changed_at`:

| Rule | Idea                                                                               | Result                                                                                                                                                                                       |
| ---- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Mean position of each item inside its reading session; batch actions count as last | Penalized high-volume sources the owner values                                                                                                                                               |
| 2    | Order in which each source is first reached in a session                           | Ranked categories in sidebar order. The owner confirmed they follow the sidebar out of convenience, not priority: it measures navigation, not preference                                     |
| 3    | Open rate among items seen (batch size separates open, scroll, bulk)               | About 90% of items become read in requests of 16+ items. "Mark all as read" after glancing at a list hides how many titles were seen, so high-volume sources look more clicked than they are |

What held: absolute opened items per source, and the bulk-cleared share as a noise signal. The missing piece is **exposure**: only the client knows which cards were actually on screen and how far an article was read. Generalist news sources were also confirmed as wanted for a **panorama** of local, national and world events, not as thematic preference.

## Goals

1. Measure exposure, opens and reading depth per source, with the owner's opt-in.
2. Derive a per-source affinity that does not depend on volume or navigation order, with a transparent table the owner can check against intuition before it influences anything.
3. Use affinity only on Home: a bounded, explained weight with an off switch.
4. Separate a Home **panorama** band (local, national, world) chosen by multi-outlet coverage, not by affinity.
5. Suggest similar sources and flag never-read sources, suggest-only.

## Non-goals

- No ranking, hiding or reordering in All, Unread, categories, feeds, search or Smart Views.
- No Miniflux mutation of any kind (read, star, feed, category, rules) from learning.
- No storage of titles, URLs, article text or per-entry history on the server.
- No remote model or third-party analytics. No cross-user learning.
- No change to the owner's reading habits as a prerequisite.

## Signals

| Signal              | Definition (client)                                                                                                                        | Use                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| Impression          | A list or Home card at least 50% visible for at least 1 s, counted once per entry per device per 7 days                                    | Exposure denominator                                    |
| Open                | Reader opened for the entry                                                                                                                | Primary positive signal                                 |
| Read to end         | Reader body scrolled to at least 85% with dwell at least 30% of the estimated reading time (reuses the reading-continuity scroll tracking) | Strong positive signal                                  |
| Star                | Existing Miniflux star toggled on in NewsFlux                                                                                              | Explicit positive signal                                |
| Explicit preference | More/Less of a source or category in Home tools, [kept on the device](./HOME_PREFERENCES_STORAGE.md) (NF-0502)                             | Overrides learned weight                                |
| Unseen bulk read    | Marked read with no impression                                                                                                             | No signal. An unseen item says nothing about the source |

Impressions reuse the `IntersectionObserver` pattern of `useReadOnScroll`; read depth reuses `useReaderContinuity`. The client aggregates locally and sends **per-source daily counters** only (see ADR 0002).

## Model

- Per source and day, store counts: impressions, opens, read-to-end, stars.
- Affinity = smoothed open rate: `(opens + k·p) / (impressions + k)`, where `p` is the open rate of the account's _other_ sources (leave-one-out: a source is never compared with a rate its own opens helped set) and `k = 20`, over a 30-day half-life exponential decay. This is the mean of a Beta posterior; the labels use its 90% credible interval (see the service README), not the point estimate. Read-to-end rate is reported alongside and enters the weight as a secondary term after the NF-0904 validation.
- Minimum evidence: a source needs at least 20 decayed impressions before it can be "neutral". Below that it is "learning" and gets no weight, unless the credible interval already excludes the account rate by the label thresholds.
- Folders marked for Panorama keep their learned weight in Essentials. The Panorama band itself never uses affinity.
- Explicit preferences always win over learned weight.

## Home use

- **Essentials (NF-0905, partial)** uses the existing bounded learned term of the Home score (#370). Home tools shows "Move up the sources I open most" only while learning is on. The switch defaults on and travels in settings backups. Turning it off restores the selection with no learned term and skips the Home reading-affinity request. Reading totals still accumulate and sync. Sources and Your reading keep their own requests.
- "Why this story?" shows the boosted sentence from Your reading only for a positive learned value and a higher position or a new place in the five compared with the same snapshot without learning. The balancing sentence comes first when both apply. A neutral source can have a positive weight if its lower bound is above the comparison rate but below the preferred threshold.
- Owner validation after at least 14 days of data and separate approval of ranking scope are still pending. Synthetic tests cannot close that gate.
- **Panorama:** a separate band per panorama scope (local, national, world) that shows the stories covered by the most distinct outlets in the window, using NF-E05 Story Groups. No affinity weight.

## Transparency and control

- Setting "Learn from my reading", **off by default**. Off means no impression tracking and no requests.
- "Your reading" page: per source, seen, opened, read to end, affinity, state (learning, neutral, boosted, rarely opened), window, and the exact reason text used on Home.
- Pause learning, reset learning (deletes all server aggregates for the account) and export (JSON of the aggregates).

## Client delivery notes (NF-0903)

- No build flag: the client calls the same-origin path `/api/reading-signals`. Turning the setting on first checks `GET /api/reading-signals/healthz` for `{"status": "ok"}`; on any other answer (including the app shell when the route does not exist) the setting stays off. The check carries the account key like every other call: the service does not ask for it there, but a proxy in front of the server may refuse `/api` calls without one, and learning could then never be turned on from outside. When nobody answers, the message says so, not that the service is missing.
- While off, nothing is observed, recorded or sent. Turning it off discards unsent local counters; turning it on starts from an empty local state.
- Pending counters live in `localStorage` (`reading-signals-v1`) under the SHA-256 account fingerprint used by reading continuity, and are flushed after 30 s or when the page is hidden (`keepalive`). Only the current day's entry IDs are kept, to count each entry once, and are dropped at the next day.
- The setting is excluded from settings backups, so an import never turns learning on.

## Client delivery notes (NF-0907)

- The Sources page makes one `GET /api/reading-signals/v1/affinity` on open, only while learning is on (shared hook with Home's learned weight). Off, empty or failed before any answer: no chip, no note, no layout change. The last answer of the session is kept in memory (never stored), so the chip is there when the page opens instead of pushing the list down. The `rarely_opened` rows come from the same validated payload as the "Your reading" page (`rarelyOpenedByFeed`).
- The "Rarely opened" chip sits after "Error", is neutral (no tone, no icon) and renders only above zero. Pressed, the list shows those sources grouped by category with "Opened X of Y recent stories" as the row meta and one note above the groups; it combines with search, and if the count falls to zero the page derives "All" during render. Suggest-only: no writes to Miniflux, no new storage, no change to ranking, Home or the row menu.

## Client delivery notes (NF-0702)

- With "Rarely opened" pressed, a second line on each source says how many of its stories of the last day other sources also ran: "Last 24 h: 9 of 12 also in others". A source that is rarely opened and mostly repeated is the one to review; a source that is rarely opened and has stories of its own may be worth keeping. The page draws no conclusion and suggests nothing.
- The number comes from the headlines Home keeps on the device for the panorama, matched by the same rule as the Home stories. Two feeds of one site are one outlet. No request, no storage, no writes. The number is close, not exact: a story told in quite other words is missed, and now and then two stories with alike headlines count as one. One other source is enough here, and the owner's gate measured groups of three or more; pairs were counted in its second round only (1 of 19 wrong), before the last three corrections of the match, and not again.
- No line when there is nothing honest to say: "Home panorama" or "Group stories" off, Home not visited yet, the newest stored headline older than three hours, a day of 2,500 headlines or more (the device keeps only its newest part, and notes when that happened: `cutAt` in the stored value), or fewer than three stories of the source in the day.
- The headlines are compared once per press, when the browser is idle (about 25 ms for 1,750 headlines on the development Mac, 80 ms the first time). Until then the line keeps its place, unseen, so the list does not move when the number arrives. The sentence is short to stay on one line on the closed phones (416 px and wider) in both languages; at 360 px it takes two.

## Client delivery notes (NF-0906)

- The band is "Panorama", after Essentials and before Highlights, with up to five stories of the last 24 hours that three or more outlets covered. Two feeds of one site are one outlet.
- The reader can split it: "Local, national and world" in Settings, under "Home panorama", marks each folder as Local, National, World or None (`panoramaScopes`, `{ [category id]: scope }`). It is kept on the device and travels in the settings backup. Nothing marked: the single list above, unchanged. The app never guesses a scope.
- With a folder marked, a story goes to the scope most of its distinct outlets are in; a tie goes to the nearer one (local, then national). Outlets of unmarked folders count toward the three, not toward the scope, and a story found only in unmarked folders leaves the band and stays in the rest of Home. Each scope shows up to three stories under its own heading; an empty scope has no heading; one event is never in two scopes. A mute decides the scope again with the outlets that stay.
- A mark changes the band only. NF-0905 keeps marked folders eligible for learned weighting in Essentials, even when the reader marks every folder.
- Groups come from the local rule only (the one the owner's review measured), never from the story ranker. A group linked to one already shown is left out, not merged, so one event does not appear twice. No affinity weight.
- The entries loaded for Home cover far less than a day, so the band reads its own window from Miniflux: the first load fetches the day, later loads (at most one every five minutes) only what is newer, and a visit in between asks only which stories are still unread. With the browser's data saver on it uses only what is already on the device.
- The day's headlines, without article content, stay in `localStorage` (`nf-home-panorama-v1`) for one account and are removed on sign-out. Nothing is sent anywhere, and nothing is written to Miniflux.
- "Home panorama" in Settings, under "Group stories", turns the band off; Home is then the same as before, makes no extra request and removes the stored headlines on the next visit.

## Stories

| ID      | Story                                                                                                                                                                                      | Depends on          | Material gate                                                                                                                              |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| NF-0901 | Epic and ADR 0002 (docs only)                                                                                                                                                              | —                   | Owner accepts ADR 0002                                                                                                                     |
| NF-0902 | `reading_signals` service: SQLite aggregate store, Miniflux-token auth reuse, counters/affinity/reset/export API, tests, image, compose profile off by default, outside release governance | 0901                | Unit tests; no entry-level fields accepted; reset/export verified                                                                          |
| NF-0903 | Client instrumentation: opt-in setting, impression/open/read-to-end capture, local daily aggregation and batched flush, pause/reset                                                        | 0902                | E2E: no requests when off; no Miniflux mutations; All/Unread order unchanged; counts match fixtures on narrow, wide and foldable viewports |
| NF-0904 | "Your reading" transparency page                                                                                                                                                           | 0903                | **Owner validation:** after at least 14 days of data the table matches intuition, or the rule is adjusted before any ranking               |
| NF-0905 | Home weighting (partial, weight wired in #370, Home tools switch and lifted-card reason built, owner validation pending)                                                                   | 0904                | Bounded weight, reason on every lifted card, off restores the unweighted selection, 14-day owner validation                                |
| NF-0906 | Home panorama band                                                                                                                                                                         | NF-E05 Story Groups | Deterministic; expand every source; no affinity weight                                                                                     |
| NF-0907 | Source suggestions and "rarely opened" health hints                                                                                                                                        | 0904                | Suggest-only; links to existing Add feed and FILTER-RULES-01; no silent unsubscribe or pause                                               |

Each story is a separate PR with one purpose.

## Risks

- Impression accuracy on foldable and dual-screen layouts: covered by viewport cases in NF-0903.
- Several devices count the same entry: per-device daily deduplication can inflate impressions slightly; open rate is affected in both terms and stays comparable.
- Feed deletion or server change: aggregates are keyed by account digest and Miniflux feed ID; orphaned feed IDs are purged on reconciliation (ADR 0002).
- Read-on-scroll users: impressions come from visibility, not from read state, so read-on-scroll does not change the signal.
