# Catch up — implementation spec (v2: the magazine)

## v2: a magazine you leaf through

Owner feedback on v1: it looked good but one story at a time, for someone with many sources, made
the reader anxious. Catch up is now a magazine: a page of several stories at once, turned like a
page. The one-card triage (Skip / Save / Open, swipe-to-skip, single-card keys, MorningActionBar)
is gone, with its copy and tests.

### Decisions (owner, fixed)

1. The magazine **replaces** the one-card mode. There is no toggle back.
2. **Turning a page forward marks that page's stories read**, except saved ones, with Undo for a
   few seconds. Turning back marks nothing.

Dark theme is the primary target. All copy is time-neutral.

### Pages

- The unread queue (oldest first, up to 250) is grouped by folder into **sections**, in the app's
  folder order; queue order is kept inside a section. A page never mixes sections.
- The section chips (`All` + one per section with its unread count) are a table of contents: a chip
  jumps to the section's first page; `All` jumps to page 1. Jumping never marks anything. The outer
  screen shows the same list as a pill (`<select>`).
- A page holds only whole cards: nothing is cut above the pager and no headline is cut. A pure layout
  function (`src/utils/magazine-layout.js`, `computePageLayout`) turns the measured page area and
  posture into a composition and a slot count, the most a page holds. The cards are then measured,
  unseen, at the page's own width (`MagazineMeasure`, `useWholeCardPages`), and
  `src/utils/magazine-pages.js` cuts the sections into pages of the most that fit; the rest go to the
  next page and the page count follows. On the open book the narrower page decides. Only a card taller
  than the page on its own (very large text) scrolls.
- Where the lead lies across the page, long headlines cost as few stories as possible: the
  secondaries share the whole row, so fewer of them are wider and shorter and leave no hole, and the
  lead's excerpt gives way before a story does (`fitPage`, `columnsFor`).
- Only the screen, the text and the stories cut the pages. The footer has the height of the longest
  "Section · n / N" on every page, and the undo toast lies over it without a height of its own; a new
  measurement (a late font, a rotation, a refresh) keeps the last whole pages until every card has a
  height again, so the page on show keeps its focus and scroll. A story whose headline, excerpt,
  picture or label changed is measured again (`AUDIT-READER-16`).
- Lead = the first story on the page with an image, else the first story (a text lead with the feed
  mark). Order is stable for the session: stories read in it keep their place, dimmed, with a "Read"
  tag; a refresh only appends.
- Headlines wrap in full. The wide lead uses `line-height: 1.2` because `1.14` caused 2px of vertical overflow in the 1280×800 Chromium regression test.

| Posture (window)                     | Composition                                             | Stories, at most |
| ------------------------------------ | ------------------------------------------------------- | ---------------- |
| Inner landscape 951×669              | `wide`: lead with image beside, tinted card, 4 cards    | 5                |
| Outer landscape 678×466              | `short`: smaller lead, 3 cards                          | 4                |
| Outer portrait 466×678               | `portrait`: lead with image on top, 3 compact rows      | 4                |
| Inner portrait 669×951               | `portrait`, up to 6 rows                                | up to 7          |
| Book (vertical fold), each segment   | spread of two `portrait` pages, nothing in the hinge    | 5 per page       |
| Book, beside an open story           | one `portrait` page on the left, the page of that story | 5 per page       |
| Desk (horizontal fold or the toggle) | `band`: the lead and the cards in one row on top        | 4 (inner)        |

### Turning

- Swipe (≥64px, mostly horizontal; slide/peel ≤300 ms, a crossfade under reduced motion),
  `←`/`→`, `J`/`K`, `PageUp`/`PageDown`, and ‹ › buttons (≥44×44) in a footer showing
  "Section · n / N". The keys follow the app's rules (hotkeys-schema.js): `J` advances and `K`
  goes back in every browsing direction, and the arrows and swipes swap when
  `contentBrowsingDirection` is RTL. A spread turns two pages at a time.
- A forward turn sends **one** batch `updateEntriesStatus` PUT with the page's unread, unsaved
  stories (Catch up is a read-through mode, so this holds whatever `markReadBy` says for the
  lists) and shows the undo toast "5 marked read · Undo" in the footer. Undo (button, `Z`, ⌘Z)
  restores them with one batch PUT and returns to that page. If Miniflux refuses, the stories stay
  unread (optimistic rollback), an error toast says so, and the reader stays on the page turned to.
- `aria-live` announces each arrival: "Page 4 of 12, Technology. 5 marked read."
- After the last page: the caught-up page (stories marked read this session, saved count, "Open
  Saved list", "Done"). Nothing unread at entry: the same page with "Nothing new right now".

### Per story

- Tap / Enter opens the reader (and marks that story read); back returns to the same page.
- Save toggle labelled "Save" (saved stories are never marked by a turn).
- Long-press (500 ms) or the lead's Summarize button (`S`) opens the SummarySheet, labelled
  "Summary". A card keeps its headline and source in the sheet. In the reader they are hidden visually,
  and the headline still names the group for assistive technology.
- The result starts with the text at the default reading size. Empty sections are omitted and the
  engine is credited at the end. The loading message says whether the phone or server is writing.
- The sheet's buttons ("Read the article", "Save") stay whole at its foot on every screen, side by
  side where both labels fit; only the text above them scrolls.
- When opened over a story whose `content_fingerprint` matches the story on screen (rebuilt from
  the stored HTML with the service's paragraph rule), each point whose first cited paragraph is
  unambiguously found on screen among leaf `p`, `li` and `blockquote` elements (matching folded
  text only when the screen count equals the service block count) ends with a quiet 44×44
  right-arrow button ("Go to this part of the story" plus the point text). Tapping it resolves the
  target again at tap time, closes the sheet, scrolls that element to a quarter of the screen from
  the top (keeping the open Duo's scroll inside the story pane) with focus and a 2-second accent
  tint (instant under reduced motion), saves the reading place, and keeps the sheet's scroll
  position when reopened (Catch up summaries always reopen at the top). Points whose story changed,
  whose text count differs on screen (such as text repeated inside an `aside`) or whose element is
  missing show no link and no error.

### Desk mode

Posture detection, the toggle and the dark deck stay. Top: the page as one band. Deck keys:
Previous page, **Next page** (primary, wider, focused; marks read like a turn), Undo (disabled when
there is nothing to undo), Summarize (the lead). Keys are ≥150px tall on the inner screen.

### Copy (`morning_edition.*`)

"Page %{page} of %{total}, %{section}" · "%{section} · %{page} / %{total}" · "%{smart_count} marked
read" · "Undo" · "Previous page" · "Next page" · "Read" · "Save" · "Summarize" · "Sections" ·
"That's the last page" · "Nothing new right now" · "Couldn't mark this page as read. Its stories
are still unread."

### Tests

Unit (`node --test`): `magazine-pages.test.js` (sections, pages, lead, stable order, turn set),
`magazine-layout.test.js` (slots per posture, fit, one-pixel fallbacks), `desk-posture.test.js`
(vertical fold). E2E: `MAGAZINE-*` in `e2e/morning-edition.spec.js`, `MORNING-DESK-*` in
`e2e/morning-desk.spec.js`; the mock's "morning" dataset has 22 invented unread stories in three
folders.

---

The sections below are v1, kept for history (the Update section and the original spec).

## v1 update: renamed to Catch up, time-neutral, and a reader Summarize button

The owner reads NewsFlux mostly at night; the morning was only the first example. The view is now
**Catch up** and says nothing about the time of day.

- Name: sidebar/rail label and view title "Catch up" (`sidebar.morning`, `morning_edition.title`).
  Internal identifiers (components, files, i18n keys, store keys) keep the `morning` names. Rail and
  sidebar icon: a book (the check circle means "Mark as read").
- Route: `/catch-up` is canonical. `/morning` and `/morning/*` redirect to the same path under
  `/catch-up` in place (history replace), keeping the query and hash (`src/pages/CatchUpRedirect.jsx`).
- Copy: "{n} new"; Caught-up "{n} stories triaged · {m} saved"; empty "Nothing new right
  now"; loading "Gathering new stories…"; error "New stories could not be loaded." No "overnight",
  "this morning" or "last night" anywhere.
- Queue: unchanged and already time-neutral: unread entries, oldest first, no time window.
- Night use: in the dark theme the desk deck's Open key is a warm dark key with a cream label (the
  accent ring still marks it primary) instead of a large cream slab.
- One summary surface: the summary sheet (`SummarySheet`). The reader's inline summary box is gone,
  and nothing is summarized, sent or shown when an article opens (automatic summaries on open were
  removed).
- Consent: **the tap on Summarize is the consent; nothing is sent without a tap.** Summarize (the
  reader's button, a held press, a Catch up card's Summarize or `S`) opens the sheet and sends at
  once; the sheet shows the summary loading, then the result, with no second tap. The one exception
  is the iOS Shortcut engine opened by a held press or from Catch up: iOS opens another app only from
  inside a tap, so the sheet shows its Summarize button and waits for that tap
  (`startsSummaryOnOpen`).
- Reader Summarize button: the reader always offers a visible **Summarize** button that opens the
  summary sheet, as the hold does. It is shown only while
  the article can be summarized (`canSummarize` and the body is not pending). Wide windows: an icon
  button (thunderbolt, as on the deck) before Save in the top bar. Compact windows: the thumb bar gets
  a sixth slot before More (every slot is 64×48 at 466px), and Summarize is the first row of the More
  sheet. Closing the sheet with Esc stays in the article and returns focus to the button.
  Hold-to-summarize is unchanged (it yields to text selection and fires only on blank space).
- The reader's hold follows the same rule as the button: it listens only while the article can be
  summarized (`isReaderHoldEnabled`). With AI off, or an account without a provisioned key, a held
  finger does nothing: no ripple, no sheet (READER-HOLD-9).

The sections below are the original spec, kept for history.

Design source: `.superdesign/design-system.md` (v2). Reference drafts (canvas, read-only):
inner `ff42ab88…`, outer `0d45f3b4…`, laptop `0f073768…`, reader hold `2b352aac…`, summary sheet `2f285b35…`.
Maturity: L1 (token layer `--nf-*` in code + design-system.md; no Figma library). All new values below
are tokens declared once in a new `src/components/MorningEdition/morning-edition.css` `:root`/theme block
and reused; no hex inside component rules.

## Job and outcome

_When I wake up and open NewsFlux on my Duo, I want to decide on last night's stories one at a time,
fast, so I reach "caught up" before my coffee is done._ Outcome: ≤3 s per decision, session ends on
the Caught-up card. Pattern precedent: card-at-a-time triage inbox (keep / skip / open), with undo and
an explicit end.

## Mechanics (contract)

| Action    | Button (always visible)        | Accelerator                  | Effect on Miniflux                                                                                                                         |
| --------- | ------------------------------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Skip      | `Skip` (×)                     | swipe left, `←`/`J`          | mark entry **read**, advance                                                                                                               |
| Save      | `Save` (bookmark)              | swipe right, `→`/`L`         | **save** entry (+ mark read), advance                                                                                                      |
| Open      | `Open` (primary)               | tap card, `Enter`/`O`        | open in the existing reader (ArticleDetail); on return, entry counts as decided (read)                                                     |
| Summarize | `Summarize`                    | long-press card ≥500 ms, `S` | open SummarySheet using the existing `useArticleSummary` / article-intelligence-summary path; the gesture is the consent and sends at once |
| Undo      | toast `Skipped “…” · Undo` 5 s | `Z`/`⌘Z`                     | revert last decision (unread / unsaved) and restore card                                                                                   |

Buttons are the contract; gestures and keys are accelerators. Every action announces via an
`aria-live="polite"` region. Reduced-motion: no fling animation, cross-fade only.

## Queue

- Source: **unread** entries, oldest-overnight first (published_at ascending within the unread set),
  scoped by the folder filter. Reuse the existing entries fetching/store; no new API.
- Folder filter = Miniflux **categories**, as a horizontal chip row: `All · N` + one chip per category
  with its unread count (hide categories with 0). Persist the last chip in local settings.
- Progress: `7 of 42` (tabular-nums) + thin progress bar. End: **Caught-up card** ("You're caught up ·
  42 stories this morning · 9 saved") with buttons `Open Saved list` (→ /starred) and `Done`.
- Empty at entry → the same Caught-up card ("Nothing new since last night").

## Entry point / route

- New route `/morning` (lazy), sidebar/rail item "Morning" (icon: coffee/sunrise) placed after Today.
  Not the default home. Settings toggle not required in v1.

## StoryCard (landscape-first)

- Layout when `w > h`: hero image on the **left** (40% inner, 42% outer), text column right:
  source · age (uppercase eyebrow), headline (Source Serif, 3 lines max, clamp 22–30px by width),
  excerpt (system UI, 3–5 lines by height), meta row (read time · folder chip).
- When `h ≥ w` (portrait, either screen): image on top (38% of card height), text below.
- No image → full-bleed tinted panel with the source favicon large, headline bigger.
- **Card tint**: derive from the hero image's key colour. Try a same-origin/CORS-enabled canvas
  sample (downscale to 24×24, pick dominant non-grey bucket) in a tiny util; on taint/CORS failure
  fall back to the feed favicon colour if already computed, else a stable hash(feed_id) hue. Clamp in
  OKLCH: L 0.22–0.30, C ≤ 0.06 (dark tint; the text column is on the tint). `--card-on-tint` text
  must meet 4.5:1 (unit-test the clamp + contrast function).
- Gradient from image edge into tint (no hard seam). Radius 24.

## Postures (window classes from `src/utils/window-class.js`; no new detection in stage 1)

- Inner landscape (≈951×669): header (title "Morning Edition", date, count) / chip row / card / ActionBar.
- Outer landscape (≈678×466): compact header with the folder as a dropdown pill (`All · 42 ▾`), card,
  ActionBar 48px.
- Portrait (669×951, 466×678): image-on-top card, same ActionBar.
- ActionBar: 4 buttons, height 56 (48 on outer), Skip `--me-skip-bg #E6DACA / text #3B2F25`,
  Save `#D2AD62 / #17120E`, Open `--nf-accent` filled, Summarize soft AI gradient. ≥4.5:1 each.
  Dark theme: Skip `#2A231D/#EDE6DD`, Save same brass, Open accent, Summarize gradient 28%.

## Stage 2 — Desk (laptop) mode

- Detect fold: `@media (vertical-viewport-segments: 2)` and `window.viewport?.segments` where available;
  otherwise a persisted header toggle "Desk mode" (icon: laptop).
- Top segment: compact card (image left, headline 2 lines, 1-line excerpt). Bottom segment: control deck
  of 4 DeckButtons (≥200×150 inner, icon 32 + label + accelerator hint), undo toast above the deck,
  progress line. Open = focused/primary (wider).
- Nothing interactive across the hinge band.

## Stage 3 — Reader hold-to-summarize

- In ArticleDetail's reading column: press-and-hold ≥ 550 ms without moving >10px and without a text
  selection starting → ripple rings at the touch point + progress arc; at 1.2 s total, open the
  SummarySheet (bottom sheet, `role="dialog"`, close button, "Read the article"/"Save"). Release early →
  cancel silently. Must not break text selection, link taps, scroll, or the existing reader gestures.
  Keyboard/a11y path: the existing Summarize command remains.
- Provenance: one quiet line at the end of the summary, naming who wrote it: the model that answered
  "through your server" (it may run elsewhere), the phone's model or the reader's Shortcut. A server summary never says "Apple Intelligence"/"on-device".

## Copy (en-US locale keys under `morning_edition.*`)

Title "Morning Edition"; "{n} new overnight"; "{i} of {n}"; Skip / Save / Open / Summarize;
"Skipped “{title}”" / "Saved “{title}” · "Undo"; Caught-up strings above. Use polyglot
`smart_count` plurals.

## Tests (TDD, Playwright with the existing Miniflux mocks; viewports 951×669, 678×466, 669×951, 466×678, touch)

1. Queue shows one card; counter; Skip marks read + advances; Save marks saved + advances; Undo restores.
2. Folder chip filters the queue and counts.
3. Caught-up card after the last decision; empty state.
4. Landscape: image box is left of the text box; portrait: image above text.
5. ActionBar buttons ≥44px, all visible, labels unclipped at all four viewports.
6. Unit: tint clamp + contrast; dominant-colour picker on a synthetic pixel array; queue reducer (decide/undo).
   Register every new scenario ID in `e2e/scenario-contract.js` and `scripts/e2e-stability.test.js`.

## Gaps (new components, approved by the owner's "develop" request)

StoryCard, FolderChipRow, MorningActionBar, UndoToast (check for an existing toast first), CaughtUpCard,
SummarySheet (reuse ArticleSummaryResult content), HoldRipple, DeckButton.
