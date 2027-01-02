# Editorial list layout (mixed modules)

Status: approved and implemented as the default `articleListLayout: "editorial"` (label "Editorial",
default since 2026-12-20; `src/utils/settings-schema.js`).

Related: `docs/design/READER_ACTION_HIERARCHY.md` (touch-first tiers: frequency x thumb reach x
reversibility; keyboard is never a tier), `docs/NEWSFLUX_DESIGN_DIRECTION_V1.md` (tokens, opaque
content), `docs/NEWSFLUX_HOME_VISUAL_01.md` (Home keeps its own composition).

## Why the current layouts feel insufficient

`column` (rows) and `card` (grid) are both uniform: every item gets the same weight, size and image
treatment.

- No hierarchy: nothing tells the eye where to start; the newest headline looks like the 40th.
- No rhythm: the same block repeats, so long sessions blur and the thumb has no landmarks.
- Wrong density for the moment: cards waste a phone screen on one story; rows are flat.
- Images are all-or-nothing: shown wherever a cover exists (a 120 px logo gets the same frame as a
  2000 px photo) or hidden everywhere.
- Already-read items keep full weight and compete with what is new.
- Nothing groups items: no day boundaries, no "this is the same story" signal in the list.

Apple News solves this with a small vocabulary of modules chosen per item. The editorial layout
does the same, deterministically, from data the list already has.

## Module vocabulary

| Module    | Used for                                                 | Content                                                                                  | Image                                                       |
| --------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `section` | First item of each day (by the active sort field)        | Day label: "Today", "Yesterday", or the localized date. `h2`.                            | none                                                        |
| `lead`    | A section's top story; periodic feature on narrow widths | Source, time, ⋯; headline (`--nf-type-title-l`); dek (two lines; wide: up to four)       | Strong image, 16:9 reserved frame (wide: 3:2, left)         |
| `pair`    | Periodic feature on wide widths: two tiles side by side  | Per tile: source, time, ⋯; headline (`--nf-type-card-title`, 3 lines); dek when no image | 16:9 reserved frame on tiles with a strong image; else text |
| `row`     | Default for unread items                                 | Source · time, ⋯; headline (3 lines). The existing compact row.                          | 76 px trailing square only if the item has a usable image   |
| `brief`   | Items that were already read when first laid out         | One meta line (source · time), headline (2 lines, `--nf-type-label`), ⋯                  | none                                                        |

Story clusters: the list keeps the existing duplicate projection (`removeDuplicates`, URL by
default). A grouped item carries its "Also in N sources" button inside whatever module it gets.
Home/Essentials keeps "+N sources" from #370; it is not reused here because Home's grouping
reorders items, which would break list stability.

All, Today and the list of one source or one folder show these modules as a magazine: the same rules
choose each story's size, and `FEED_MAGAZINE.md` how it looks. Saved, History and searches show them
as drawn here.

No module shows an empty image placeholder. "Usable" and "strong" are decided before render, so an
item never changes module because an image loaded.

## Assignment rules

Inputs per item, read once when the item is first laid out (then frozen for the scope):
prominence score and components, image class, unread state, day key. Plus the width class of the
list pane.

Image class (from `coverCardCandidates`, first candidate, falling back to `coverCandidates` /
`coverSource`):

- Size inputs: the `width`/`height` attributes, the srcset width descriptor (`resolutionHint`; the
  extractor ranks the largest one first) and a size hinted by the URL when the markup has none:
  WordPress resized copies (`photo-1200x675.jpg`) and image CDN parameters (`resize=W,H`,
  `fit=W,H`, `w=`/`width=`, `h=`/`height=`). Query parameters win over the filename.
- `strong`: known aspect (markup first, then URL) in 1.15..2.4 and largest known width
  (attribute, srcset or URL) >= 560; or unknown aspect with a largest known width >= 560; or
  unknown size (no dimension from any source) on the entry's own primary image (`content-image`,
  `figure-image`, `picture-source`, `image-enclosure`) or a feed-preferred image, unless it shows a
  small sign: an icon / logo / avatar / emoji / tracking-pixel hint in its URL path or alt text, or
  a GIF. Feeds rarely size their images (WordPress often drops the attributes, Miniflux enclosures
  carry none), so an unsized primary image is trusted rather than demoted.
- `thumb`: any other accepted candidate (the extractor already rejects decorative and < 64 px),
  including a known small width or height, a square/tall/strip aspect, a video poster of unknown
  size.
- `none`: no candidate.

Each unsealed page is split in display order into blocks of eight. Day changes close
the current block. Only unread, scored entries that are news (not-news.md) qualify.
Stable descending score selects one lead if the top candidate meets its source gate
(or the gate is off). The next two eligible stories become mediums. If the gate
fails, the best two become mediums. Text alone can lead. Other unread stories
remain rows and read stories become briefs. Search and history supply no scores.
Wide panes pair adjacent mediums within a block.

Constants live in `EDITORIAL_RULES` in `src/utils/editorial-layout.js`; changing them is an owner
decision, not a refactor.

### Stability

- Appending a page never changes earlier modules, including a short final block.
- Frozen per scope: once an item has a module it keeps it while the scope lasts, even if it is
  marked read on scroll, saved or swiped (styling changes, geometry does not). Removing an item
  (mute, filter) removes its row and leaves the others alone.
- A scope ends (full reassignment) when the list snapshot changes (source, filter, sort, search,
  refresh), when the width class changes (fold/unfold, split view), or when the layout changes.
  The existing anchor restore keeps the first visible item in place.
- Marking the lead read or muting it never promotes another item. Later coverage updates
  leave stored scores and explanations intact.
- Reserved geometry: lead and tile media use `aspect-ratio` boxes, thumbs are fixed 76 px, so image
  load never changes height. If every candidate of a lead or tile fails to load, the media frame
  stays as a neutral surface (no collapse). A row whose thumbnail fails drops the thumbnail (same
  as the column layout); the row keeps its module.

## The open iPhone Duo

Across the crease every row is as wide as a phone's, and the list is laid out in pages of two columns,
each about one screen high (`src/utils/fold-pages.js`): down the left one, then down the right one.
The order never changes. A day label goes with the story under it, in the column where that falls, and
never ends a column.

- **Both columns end together.** A row's height is estimated before it is drawn
  (`src/utils/fold-heights.js`): its kind, whether it has a photo, the length of its headline and of
  its source's name, the width of the column (the right one is narrower) and the size of the text.
  Nothing is measured first. The page turns where the two columns come closest.
- **What is left goes to the photos**, up to 160 px at the usual size of text and more in proportion
  with larger text, where the stories are taller. First to the leads (from 16:9 up to 4:3,
  so that the headline stays on the first screen), then to the mediums (up to 2:3), and the rest
  evenly under the stories. The picture stays `cover`; text is never stretched. CSS deals out what is really missing, so an estimate one line off does not show.
- **The last page may end uneven**, shorter on the right.
- **Stories keep page and side** while the list is open: read, saved, a late photo, more stories
  loaded. New ones complete the right column of a short last page, without moving the ones there, or
  start other pages. A story that the reader takes away (muted, "Not news") leaves the others in their
  column and its room empty, and one that comes back takes its place and its shape again. A new
  scope, other page widths or another text size lay the list out again. A text-size change also
  recalculates the cuts when the app returns to the screen at the same width. Back at the same
  widths and text size, the stories are where they were.
- **Stories that arrive among the others** ("This is news", a source restored after a refresh) join
  the column of the story before them. If that leaves the page uneven or too tall, it is laid out
  again, with as few of the pages after it as it takes to end level; the rest stays. So is a short
  last page when more stories follow it, and a page that the app itself took stories from: the
  repeated ones it folds into one, a moment after a long list opens. Nobody asked for that room.
- **"Outside the news"**, once open, follows the same rules under its own row: its first right column
  starts level with it.

The magazine has pages of its own (`FEED_MAGAZINE.md`).

## Width classes and breakpoints

The width class comes from the measured list pane (the same measurement as the card grid), not the
window, so a split view or a sidebar is accounted for.

| Device / project   | List pane    | Class    | Composition                                                                                    |
| ------------------ | ------------ | -------- | ---------------------------------------------------------------------------------------------- |
| PHONE 390x844      | ~390         | narrow   | Full-bleed, single column, leads full width                                                    |
| Duo closed 466x678 | ~466         | narrow   | Same as phone                                                                                  |
| FOLD_OPEN 884x1104 | ~800+        | wide     | Centered column, max 760 px; split lead; pairs                                                 |
| Duo open 951x669   | ~860+ (full) | narrow   | Two pages, one on each side of the crease; with the reader beside it (#371) one page, the left |
| Desktop            | any          | by width | Same rules; max width 760 px keeps a readable measure                                          |

`wide` = the list pane fits two 300 px columns (>= 612 px), the same threshold the card grid uses.

## Wireframes

Phone / Duo closed (narrow):

```
+--------------------------------------+
| TODAY                          (h2)  |
| +----------------------------------+ |
| |                                  | |
| |        lead image 16:9           | |
| |                                  | |
| +----------------------------------+ |
| Source · 2h                       ⋯  |
| Big headline across two or three     |
| lines in title-l                     |
| Dek: first meaningful sentence,      |
| two lines max…                       |
|--------------------------------------|
| Source · 3h                ⋯ +-----+ |
| Row headline up to three     | 76  | |
| lines                        +-----+ |
|--------------------------------------|
| Source · 3h                       ⋯  |
| Text-only row headline (no thumb)    |
|--------------------------------------|
| Source · 4h  (read)               ⋯  |
| Brief headline, two lines max        |
|--------------------------------------|
| ... 6 standard items later, a feature|
| renders as another lead              |
| YESTERDAY                      (h2)  |
+--------------------------------------+
```

FOLD_OPEN (wide, centered max 760 px):

```
+------------------------------------------------------------+
| TODAY                                                (h2)  |
| +------------------------------+  Source · 2h          ⋯   |
| |                              |  Big headline in title-l   |
| |      lead image 3:2          |  over up to three lines    |
| |                              |  Dek, up to four lines…    |
| +------------------------------+                            |
|------------------------------------------------------------|
| Source · 3h                                  ⋯  +-------+  |
| Row headline up to three lines                  |  76   |  |
|                                                 +-------+  |
|------------------------------------------------------------|
| +-------------------------+  +-------------------------+   |
| |  tile image 16:9        |  |  tile image 16:9        |   |
| +-------------------------+  +-------------------------+   |
| Source · 4h            ⋯     Source · 5h            ⋯      |
| Tile headline, 3 lines       Tile headline, 3 lines        |
|------------------------------------------------------------|
| Source · 6h (read)                                    ⋯    |
| Brief headline                                             |
+------------------------------------------------------------+
```

## Typography and spacing (existing tokens only)

- Section: `--nf-type-group` (12/16, 600), uppercase tracking 0.04em, `--nf-text-tertiary`;
  24 px above (16 px for the first), 8 px below.
- Lead headline: `--nf-type-title-l` (22/28); dek `--nf-type-body` at 15/22 equivalent, two lines (up
  to four beside the photo of a wide lead, where the column is narrow),
  `--nf-text-secondary`; meta `--nf-type-meta`, `--nf-text-tertiary`.
- Tile headline and row headline: `--nf-type-card-title` (17/22), three lines.
- Brief headline: `--nf-type-label` (14/20, 500), two lines; read color `--nf-text-secondary`.
- Insets: 16 px horizontal on narrow (full bleed, like compact rows); rows 12 px vertical; lead
  16 px gap between media and copy; pair gap 12 px. Hairline separators `--nf-separator-subtle`.
- Media radius `--nf-radius-card`; surfaces stay opaque (`--nf-surface-content`), no glass in the
  list. Media placeholder surface `--nf-surface-media`.

## Light, dark, motion

- All colors come from `--nf-*` tokens, so light and dark need no module-specific overrides.
  Unread dot uses `--nf-status-unread`; read items use `--nf-text-secondary` (never muted) so they
  stay above WCAG AA.
- No module animates position. Image fade-in reuses the card grid's opacity transition, which is
  removed under `prefers-reduced-motion: reduce`. Swipe feedback follows #367's rules.

## Accessibility

- One link per item: the existing `ArticleEntry` shell (single `<a>` with the accessible title,
  `aria-describedby` source) wraps every module; the ⋯ button is a sibling, not nested.
- Headings: page `h1` (existing), section `h2`, item headline `h3`. Sections never skip levels.
- Section headers are `listitem`s of the list so the list keeps valid children.
- Targets: whole module is the link; ⋯ is 44x44 under `pointer: coarse`; brief rows are at least
  44 px tall.
- Read state is not conveyed by size alone: unread rows keep the dot and the "Unread" label in the
  accessible name.

## Actions on every module (#367, #373)

Every module renders through `ArticleEntry` in the card shell, so the same interaction contract
applies to all of them:

- ⋯ button opens the row menu (Tier 2 for the list) with the same items as the column layout.
- Long-press opens the same menu (Tier 3 accelerator; nothing is long-press-only).
- Swipe (#367) for read/unread and save works on `row`, `brief` and `lead`; tiles in a `pair` also
  swipe, the indicator is clipped to the tile. Undo is the same toast.
- Mutes (#373) remove items from the displayed list; remaining items keep their modules (frozen
  scope), so muting never reshuffles the screen.
- Selection mode renders every module as the existing selection row (checkbox + link), like the
  other layouts.

## Out of scope

- Home/Essentials (keeps its own composition and story grouping).
- Changing the default layout (later changed to `editorial` by the 2026-12-20 owner decision).
- Server-side ranking; the list order is the existing date sort.

### Home Panorama (NF-0906)

Right after Essentials, Home shows a "Panorama" band: up to five stories that three or more
different outlets published in the last 24 hours, most outlets first, each with every article one
tap away. It reads its own data — the last day's headline rows (no text, no image) kept on the
device — because Home's newest 100 entries hold almost no story of three outlets. The band is a
section of its own in the Essentials look, without the number column; a story the Essentials
already shows never repeats there, and with no story nothing is rendered. Mutes apply at render
time; the stored rows are never filtered.

### Home Latest

In the editorial layout Latest uses the feed's lead and narrow medium; every other story keeps
Home's compact row. Which stories appear, and their order, never change.

- **Blocks** of eight displayed stories, after grouping, whatever their date; a short last block
  closes at once. Stories already sized separate the runs of new ones.
- **Lead:** at or above the 70th percentile of all the entries Home has loaded, across sources. It
  never touches another lead: beside one, it becomes one of the block's two mediums.
- **Sizes stay** while Home keeps its session: opening a story, marking it read, loading more and the
  refresh on returning to the app do not change them. A new Home session starts over.
- **Two columns** (the open Fold, the open Duo, desktop): a large story keeps to one column, so
  nothing crosses the fold. The lead stands beside three compact rows (two under 800px) in reading
  order, and its image takes the height they leave.
