# Editorial list layout (mixed modules)

Status: proposed, implemented as the opt-in `articleListLayout: "editorial"` (label "Editorial").
The default stays `column`; switching the default is an owner decision.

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

| Module    | Used for                                                 | Content                                                                                  | Image                                                                                                                 |
| --------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `section` | First item of each day (by the active sort field)        | Day label: "Today", "Yesterday", or the localized date. `h2`.                            | none                                                                                                                  |
| `lead`    | A section's top story; periodic feature on narrow widths | Source, time, ⋯; headline (`--nf-type-title-l`); dek (two lines, best sentence)          | Strong image, 16:9 reserved frame (wide: 3:2, left); text-only lead (section opener without a strong image): no frame |
| `pair`    | Periodic feature on wide widths: two tiles side by side  | Per tile: source, time, ⋯; headline (`--nf-type-card-title`, 3 lines); dek when no image | 16:9 reserved frame on tiles with a strong image; else text                                                           |
| `row`     | Default for unread items                                 | Source · time, ⋯; headline (3 lines). The existing compact row.                          | 76 px trailing square only if the item has a usable image                                                             |
| `brief`   | Items that were already read when first laid out         | One meta line (source · time), headline (2 lines, `--nf-type-label`), ⋯                  | none                                                                                                                  |

Story clusters: the list keeps the existing duplicate projection (`removeDuplicates`, URL by
default). A grouped item keeps its "Show N duplicates" control under whatever module it gets.
Home/Essentials keeps "+N sources" from #370; it is not reused here because Home's grouping
reorders items, which would break list stability.

No module shows an empty image placeholder. "Usable" and "strong" are decided before render, so an
item never changes module because an image loaded.

## Assignment rules

Inputs per item, read once when the item is first laid out (then frozen for the scope):
position in the displayed list, image class, unread state, day key. Plus the width class of the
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

Fold over the items in display order (a left fold, so each decision only depends on items before
it):

1. Day key differs from the current section: emit a `section` header, open a new section.
2. A pending pair takes this item as its second tile if it is in the same section (whatever its
   read state or image; a read tile keeps read styling). A section break closes the pair with one
   tile, which then spans the row.
3. Lead: no lead yet in this section, item is among the first 3 of the section, unread, `strong`.
   Text-only lead: no lead yet in this section, item is the 3rd of the section (the last position
   of the lead window), unread, any image class. This is how "no strong image in the window" is
   decided without lookahead: the items before it were all seen. If that item is read the section
   has no lead; a later strong image is still featured by rule 4. A text-only lead renders without
   an image frame (big headline + dek) and, like any lead, resets the feature interval.
4. Feature: at least N standard items since the last lead/pair (narrow N = 6, wide N = 4), unread,
   `strong`. Narrow: `lead`. Wide: opens a `pair`. A new section counts as "feature due", so a
   section whose first 3 items have no strong image still features its first strong one.
5. Read: `brief`.
6. Otherwise: `row` (thumb iff image class is not `none`).

Constants live in `EDITORIAL_RULES` in `src/utils/editorial-layout.js`; changing them is an owner
decision, not a refactor.

### Stability

- Prefix-stable: the fold never looks ahead, so appending a page never changes earlier modules.
  The only allowed change is the last pair row receiving its second tile when the next page arrives.
- Frozen per scope: once an item has a module it keeps it while the scope lasts, even if it is
  marked read on scroll, starred or swiped (styling changes, geometry does not). Removing an item
  (mute, filter) removes its row and leaves the others alone.
- A scope ends (full reassignment) when the list snapshot changes (source, filter, sort, search,
  refresh), when the width class changes (fold/unfold, split view), or when the layout changes.
  The existing anchor restore keeps the first visible item in place.
- Text-only leads follow the same fold: the decision for the 3rd item only reads the items before
  it, so it is prefix-stable and frozen like any other module.
- Reserved geometry: lead and tile media use `aspect-ratio` boxes, thumbs are fixed 76 px, so image
  load never changes height. If every candidate of a lead or tile fails to load, the media frame
  stays as a neutral surface (no collapse). A row whose thumbnail fails drops the thumbnail (same
  as the column layout); the row keeps its module.

## Width classes and breakpoints

The width class comes from the measured list pane (the same measurement as the card grid), not the
window, so a split view or a sidebar is accounted for.

| Device / project   | List pane    | Class    | Composition                                                                                        |
| ------------------ | ------------ | -------- | -------------------------------------------------------------------------------------------------- |
| PHONE 390x844      | ~390         | narrow   | Full-bleed, single column, leads full width                                                        |
| Duo closed 466x678 | ~466         | narrow   | Same as phone                                                                                      |
| FOLD_OPEN 884x1104 | ~800+        | wide     | Centered column, max 760 px; split lead; pairs                                                     |
| Duo open 951x669   | ~860+ (full) | wide     | Same as FOLD_OPEN; with the reader beside it (#371) the pane can be narrow and the list follows it |
| Desktop            | any          | by width | Same rules; max width 760 px keeps a readable measure                                              |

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

Duo open / FOLD_OPEN (wide, centered max 760 px):

```
+------------------------------------------------------------+
| TODAY                                                (h2)  |
| +------------------------------+  Source · 2h          ⋯   |
| |                              |  Big headline in title-l   |
| |      lead image 3:2          |  over up to three lines    |
| |                              |  Dek, two lines…           |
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
- Lead headline: `--nf-type-title-l` (22/28); dek `--nf-type-body` at 15/22 equivalent, two lines,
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
- Swipe (#367) for read/unread and star works on `row`, `brief` and `lead`; tiles in a `pair` also
  swipe, the indicator is clipped to the tile. Undo is the same toast.
- Mutes (#373) remove items from the displayed list; remaining items keep their modules (frozen
  scope), so muting never reshuffles the screen.
- Selection mode renders every module as the existing selection row (checkbox + link), like the
  other layouts.

## Out of scope

- Home/Essentials (keeps its own composition and story grouping).
- Changing the default layout.
- Server-side ranking; the list order is the existing date sort.
