# Article list views

How the article list looks in its Column and Card appearances, and the chrome they share. The
List and Editorial appearances only take the shared chrome; their rows are described in
[EDITORIAL_LIST_LAYOUT.md](EDITORIAL_LIST_LAYOUT.md).

## Principles

- **Read at night first.** Dark is the primary target: a warm, neutral near-black with no blue cast,
  cards one quiet step above the page, hairlines that are barely there.
- **Many stories above the fold.** A row is a title, a meta line and a small trailing thumbnail. On
  the open dual-screen pane (951×669) six or more rows show at once (before: one and a half).
- **Controls float, content flows.** On wide landscape panes the list's controls sit in a vertical
  rail of round glass buttons on the trailing edge; the list keeps a gutter for it, so no card is
  ever under a button.
- **Nothing important by colour alone.** The unread dot comes with heavier title weight and an
  "Unread" name for assistive tech; media labels have an icon and a word.
- **Same layout rules everywhere.** Breakpoints are pure functions in `src/utils/list-views.js`
  (tested in `list-views.test.js`); CSS only paints.

## Shared chrome

- **Hide unread numbers.** Lists can hide totals in headers, the picker, folder chips,
  Sources and the sidebar. The bar and rail announce unread stories with a dot and a numberless
  accessible name. Search results and explicit actions keep their counts. In the phone apps it also
  hides unread numbers in widgets and the digest notification, while the app icon badge, Android's
  Unread count widget, new-story group counts, Shortcuts count action and Statistics keep theirs.
- **Title.** The view's name, 32px / 800 on wide panes (28px on short ones, 26px on phones), with a
  chevron, then a muted count ("26 unread", or "26" for All) and a quiet "Updated just now" at the
  end of the line.
- **Folder and source picker.** The title is a button (`aria-haspopup="dialog"`). On compact widths
  it opens a bottom sheet titled "Go to" (`HomeSheet`); on wider windows a glass popover, 360px wide,
  anchored to the title and on its own side of an open Duo's or Fold's crease. In order: the
  bottom-bar destinations hidden from the bar (compact widths only), "Pinned" with the reader's
  pinned sources, "All folders", then every folder, each with its unread count and a check on the
  current place. A folder with sources to show also has a 44px down arrow that opens them in place:
  the folder's row still goes to its list. The folder of what is on screen starts open (so does an
  only folder), nothing is remembered, and the current row is in sight when the picker opens. With
  more than 12 folders and sources a search field comes first, never focused on touch; case and
  accents do not matter, folders come before sources, pinned sources before the others, and each
  source shows its folder on a second line. A sheet with sources keeps one height, so that the field
  stays above the phone's keyboard while typing and opening a folder moves nothing that was tapped.
  Every source row ends with a 44px pin; the
  source menus have the same action first. An unpinned source keeps its row until the picker opens
  again. With two or more pinned sources, the "Pinned" heading offers a "Reorder" toggle that
  switches pinned rows to 44px ↑ / ↓ ordering controls (same as "My views"), changing the order
  immediately while keeping the picker open and in place (`ListTitlePicker.jsx`,
  `ListTitlePickerContent.jsx`, the `pinnedSources` setting).
- **Next page.** Loading belongs to the current list, account session and loaded snapshot. A page
  still in flight when another list opens cannot block or append to that list.
- **The next source** [owner, 2026-12-29]. Where a source or folder ends, a pill names the next one with
  unread stories, in the order of Sources: "Next: Pantry Dispatch · 5 unread" (the name alone with
  "Hide unread numbers"). It is under the last story, and first in the notice of a list with nothing
  unread, where "Show all" becomes the quiet second choice and "You're all caught up" is only said
  when no other source has anything. Only a tap goes there, never the end of the scroll. Not in All
  or Today, in a search, a date or Saved, nor while selecting. The name takes the lines it needs; on
  an open book the pill is on the left page (`NextSource.jsx`, `EmptyListNotice.jsx`,
  `useNextSource.js`).
- **Mark all read and go** [owner, 2027-01-01]. While the list that ends there still has unread
  stories, a second pill of the same width stands under "Next". Neither is filled. It is Mark all as
  read itself (same rules, same question when that is on, same Undo and error), and once the server
  has taken everything it goes to the source "Next" names, once, also with "Jump to next unread" on.
  "Next" alone marks nothing. While it runs it shows it is working and neither pill acts. With nothing
  left to mark only "Next" is there (`NEXT-SOURCE-1`, `-3`, `-7`).
- **The counter line after a bulk mark** (DESIGN.md §5.3): the count's place says "5 read in Pantry
  Dispatch" or "5 unread again in Pantry Dispatch" (`useListLine.js`).
- **Status pills.** The existing status radiogroup (`ArticleStatusFilter`, `variant="pills"`) as
  44px pills: the selected one filled with the accent, icon and label; the others icon-only, round,
  44×44, with the label kept for assistive tech and shown as a tooltip. Order is unchanged (Saved
  first in folder and feed views, then Unread, All). The pills show and change the status of the
  list now: during a search that is the search's own status, and the query stays; without a search
  it is the saved setting.
- **Hero (folder and feed views; not in Editorial, whose first story carries the photo: Cover,
  below).** The newest story's image fills the top of the column and fades
  into the page with a mask gradient; over it sit a glass folder icon (or the feed's favicon), the
  name with the picker, and "%{smart_count} article |||| %{smart_count} articles". No image: the
  plain surface. In a source's hero and in its phone header, the plate round the favicon wears the
  source's colour (`SourceHeaderMark`, DESIGN.md §2.3). The hero scrolls away with the list; the pill bar under it
  sticks to the top edge (glass, opaque under `prefers-reduced-transparency`).
- **The list's name stays (`PinnedListName.jsx`).** From the moment the hero is gone, the pill bar shows
  the name with the source's icon or a folder. It is never cut: it takes the lines it needs, or a line
  of its own when its longest word does not fit beside the pills, and the bar grows over the stories
  without moving them. On an open book with the list on both pages it heads the right page. In a list
  up to 460px wide the selected pill gives its word to the name. Over a cover photo the name has its
  own card surface. A tap goes back to the top ("Back to the top of %{title}"). Phones keep the name
  in their floating header. A story opened from two pages stands 8px under the bar as it is once the
  name is in it (`src/utils/pinned-bar.js`), never behind it; the first story of the list keeps the
  top of the list, with the header whole.
- **Control rail (MEDIUM and DESKTOP window classes, list column only).** Round 44px glass
  buttons, 8px apart, vertically centred on the trailing edge of the list column, never over the
  navigation rail: search, date filter, sort, select; a hairline; mark older as read, refresh, and
  mark all as read (the one accent-filled button, and only while there is something to mark: with
  nothing it goes dim and `aria-disabled` in its place, by the same rule as on phones,
  `AUDIT-LISTS-8`). The list reserves `--list-gutter-end` (72px).
  Group name: "List actions". All keyboard shortcuts are unchanged.
  - **Words** [lead, 2026-12-30]. Under each button stands its name: Search, Dates, Sort, Select,
    Mark older, Refresh, More, Mark all, Undo. A button with its word is one cell of 64 × 74px
    (`RailActionCell`, the reader's rail too): the 44px button, the word at 12px on up to two lines,
    never cut, and the whole cell takes the tap. A dim button dims its word, which keeps 3:1. The
    accessible name begins with or holds the written word. A tooltip stays only where it says more
    than the word. The rail counts its buttons against its height before painting
    (`useListRailFit`): 8px between cells, else 4px, else no word at all and the plain rail of 48px
    buttons. It never shows some words and not others, and never scrolls.
  - **Owner-chosen buttons.** The owner picks which buttons stay in the rail (Settings ›
    Look and bars › List buttons, default Search and Mark all as read, an empty pick valid); the rail
    renders them in the canonical order above. The choice is the setting `listTools`; the older
    `listRailButtons` is only read once, and counts as a choice when it is not the old default of all
    seven. When at least one applicable button is hidden, a More button (same size
    and look) closes the FIRST group, so Mark all stays last; an empty second group shows no
    hairline. More opens the list options menu with only the hidden actions (same labels, icons,
    values and enabled state as on phones), plus Search when it is hidden, and last "Choose
    buttons", which opens Settings on Look and bars. An active search or date filter whose button is
    hidden keeps More's active look. A button that does not apply to the list today (date, older,
    mark all on History) appears neither in the rail nor in More.
  - **Beside an open story.** In a desktop split the rail stays whole. On an open book it is not
    drawn: the list has its normal 12px gutter, and More, Mark all as read and Undo stand at the end
    of the pinned bar of the filters, 8px apart, whatever the owner chose for the rail. They keep the
    first line; the selected filter gives its word to the list's name, and a name that does not fit
    beside them takes a line of its own. More has everything else the rail would have. Mark all as
    read is dim with nothing to mark, Undo with nothing to undo, and neither moves. Selection takes
    the bar over. Closing the story brings the rail back with the focus on the same button (or on the
    rail's first, if the owner keeps that one in More). A bulk mark that is running, its question and
    the "older than" dialog go on. In both, mark all as read acts on the list and leaves the story
    open.
  - **Undo.** The last button, directly under mark all as read, in every list (History and an empty
    pick included), dim and `aria-disabled` when there is nothing to undo (DESIGN.md §5.3). Under
    520px of height the plain rail takes 44px buttons with 4px gaps; under 400px Undo is not mounted
    and a fresh offer falls back to the snackbar.
- **Phones held upright (COMPACT).** The glass header overlay stays: title with picker and count,
  then round 44px glass Search and More buttons 8px apart; pills and "Updated" on the second row,
  which folds away on scroll as before. Mark all as read and Undo close that row, 44px each, in the
  columns of Search and More; both stay in place, dim when they have nothing to do, and an offer
  only lights Undo up (it also unfolds the header). Mark all as read also waits, dim, while a bulk
  mark or its Undo runs and for a moment after the jump to the next source, in the rail too
  (`MOBILE-LIST-27`). History has no Mark all as read.
  - **What gives way.** The count keeps the same word as the wide header ("18 unread", "1 não
    lido"). From ten thousand it reads, for example, "12k unread". Spacing gives way first, then
    "Updated 44 min ago" becomes "44 min ago", "44 min", and disappears. The number then takes the
    line above its word, within the same row. The word is the last to go: before it does, the
    selected pill gives up its own word to make room, and only where not even that is enough does
    the number stand alone. Under 356px (371px in Portuguese) Mark all as read leaves the row and
    stays in More. Refresh in More shows the age of the last completed update (`LIST-WORDS-A`,
    `MOBILE-LIST-26`, `AUDIT-LISTS-2`).
  - Everything else stays in More, with "Mark all as read" right after Refresh too (not in History):
    it is there while the second row is folded. Nothing floats over the stories but the bottom bar.
- **Cover (All, Today, one source or one folder, Editorial).** The photo of the first story shown opens the
  list: it reaches the top edge of the screen, behind the clock and the header, and dissolves into
  its own colour under its headline. On phones it takes about 64% of the screen's height; on wide
  windows, the left column of the first page. At least 84px of photo stay clear between the header
  and the headline. It is not repeated in the list, and it is still the story: a tap, a swipe and
  the opening transition work on it. The first day's heading stays for assistive tech only. The
  stories under it: `FEED_MAGAZINE.md`.
  - **When there is none.** The first story has no large photo (`strong`, see
    EDITORIAL_LIST_LAYOUT.md) or was already read when the list was laid out; a search; every other
    list (Saved, History). The list then opens as before: no enlarged icon and no source
    colour in its place. A later story's photo is never promoted (`src/utils/feed-magazine.js`).
  - **Header.** Over the photo it has no glass, only a veil of the surface's own colour, dense enough
    for 4.5:1 on the counts over any photo in every theme. It turns back to glass when the headline
    reaches it, with the search open and while selecting (`useListCoverEdge.js`, `ListCover.css`).
    On wide windows it keeps to the cover's width.
  - **Notices over it** (stories hidden by mutes, stories that failed to load, an open view) bring
    their own surface: small text with links never leans on the photo.
  - **Photo that fails.** The frame keeps its size and shows the source's glow; nothing moves.
- **Source named once (COMPACT, one source).** The favicon (28px) stands beside the name in the
  header, and the stories drop their icon and name, in every appearance. The time starts the line in
  their place. The name still describes each story to assistive tech. In folders both stay.
- **What loads late.** The calendar, the contents of the list title's picker and Home's briefing are
  fetched when the browser is idle, or at a tap made before that, never to draw the closed button. A
  first tap on the date opens the popup at once, with a loading line in it.
- **Date filter.** The calendar's foot offers five shortcuts, Today, Yesterday, 3, 7 and 30 days,
  then Clear. A period counts whole days with today included, as the day sections do; Yesterday is
  the whole local day before today, whatever its length. In force, the filter is
  named by a removable pill ("Last 7 days ×", or "Dec 20" for one day): beside the status pills in
  the rail windows, under them on phones, where it folds away with that row. An open view shows its
  date among its own chips instead.
- **Search in force.** The list names what was searched in the same kind of pill, before the date's:
  a magnifier, the words and a cross. The words open the search with them inside; the cross clears
  it and brings the list back. Two targets of 44px. Only a query longer than the row is shortened,
  by an ellipsis, and its accessible name keeps it whole. An open view already names its query among
  its own chips, so there the pill does not show (`AUDIT-LISTS-3` to `-5`).
  A search looks at all stories of the place, read or not: it starts at All with its own status and
  never touches the saved filter, and changing the status never throws the query away. An empty
  search result offers one button: "Search all stories" when the search's status is not All, else
  "Clear search" (the notice names the query). An empty date under Unread offers "Show read stories
  too", which changes the saved filter as "Show all" does.
- **Search dialog (rail windows).** The field comes first and nothing else is in the way: "My views"
  shows once there is something to save or a view exists. On an open book the dialog stays on the
  left page, the list's, clear of the crease; elsewhere it is centred. Cancel and Search are 44px
  high, and the phone keyboard shows its search key and submits (`AUDIT-LISTS-6`, `-7`).

- **Folding keeps the place** [2027-01-01]. When the phone folds or unfolds, the first story whose
  headline was whole below the pinned bar is still whole below it, at the same height where the
  layout allows it, and back at exactly that height when folded back. On two columns another story
  may stand beside or above it. The place holds through fold after fold until the list is scrolled,
  which ends it at once.
  The top of the list stays the top, and an open story keeps its own rules (`src/utils/fold-place.js`).
- **Each tab keeps its place** [lead, 2027-01-02]. Leaving Home, Today, All, Saved, History,
  Highlights, Sources, a source or a folder and coming back in the same session puts the story that
  was at the top of the reading area back at the same height below the pinned bar, on the same list
  (same stories, filters, order and columns), with nothing asked of the server. It is there from the
  first frame that is seen: rows measured afterwards do not move it. The bar itself may
  come back open. A list left at its top is asked for again, and shows what is new; Home there keeps
  its edition while it is not old. A tab starts at its top instead once a list was marked read as a
  whole or refreshed by the reader, the filter or order changed, Home began another edition, the reader signed
  out or changed account, or 30 minutes went by. Places are in memory only, eight at most; Catch up
  keeps none (`src/utils/tab-place.js`, `src/hooks/useTabPlace.js`).
- **A tap on the tab one is on** [lead, 2027-01-02] (bar, rail and sidebar) closes an open story and
  keeps the list's place. With no story open it takes the destination's own page to its top at once,
  without animation, a history entry, a refresh or a change of filter, and the top is the place kept.
  On a page below the destination (a source inside Sources) it goes to the destination. The first tap
  on the minimized bar only opens it.

## Column

`ArticleRowCard.jsx` / `ArticleRowCard.css`.

- A rounded card per story: radius 20, 16px padding (22px on the leading side for the unread dot),
  12px between cards.
- Text column: optional media label, title 18/24 (17/22 on phones) at 700 when unread and 500 in
  the secondary colour when read, clamped to three lines; an excerpt of up to two lines beside a
  photo, only when the text column is at least 560px wide (CSS container query), and two lines at any
  width without one (DESIGN.md §5.1: each source can be given its own number); meta 13/18: favicon, source, a thin
  "|" divider, relative time, reading time, star icon.
- Thumbnail: trailing, 104px square (88px on phones), radius 16, lazy. No image, no placeholder.
- Unread: an 8px accent dot in the leading gutter, level with the first title line.
- Columns: two once the list is at least 840px wide, otherwise one (max-width 760, centred). On a
  spanned dual screen, one column per screen half, aligned to the viewport segments.

## Card

`ArticleTileCard.jsx` / `ArticleTileCard.css`.

- Tiles at least 240px wide, up to three per row: three at 951, two at 678 and on each fold half,
  one at 466. Radius 20, 12px gaps.
- Image 16:10, `object-fit: cover`, lazy. Under it the body takes the image's tint
  (`useCardTint` shares samples by story and image, keeping the 300 most recently used): OKLCH-clamped deep tint in dark, a pale tint
  (L 0.955, C ≤ 0.03) in light.
- Body padding 14/16/16/22: media label, title (three lines), excerpt (two lines, inside the
  padding), meta at the bottom.
- No image: a taller text tile on the feed's tint with a 22/28 title up to five lines; never a flat
  placeholder.

## Row actions

The always-visible "⋯" is gone. Actions stay reachable by right-click, touch long-press, swipe,
and keyboard: focus a row, then Shift+F10 or the ContextMenu key opens the menu with focus on the
first item. The row's button is named "More actions for {title}" and appears in the card's corner
on hover (fine pointers), on keyboard focus within the card, and while its menu is open. Selection
mode works as before.

A story hidden as a copy is listed in the sheet of the "Also in N sources" button of the card that stands
for it, or in "Other versions" of that card's menu when every copy is from the same source. The button is
outside the story's link, 24 px high with a 44 px target, and takes no height from the card. The list also
asks the ranker's index about the stories on screen, by id only, and copies in other sources that pass the
rule of `utils/same-story/rule.js` join the same button and sheet, loaded or not. A source that ran several
matching stories days apart is covering a subject, not repeating a story: it gives no copy. The sheet shows every line
at once and fills in what is unread as it arrives, without moving a line. With no answer the list is as it
was; nothing here changes what is read.

## Tokens

Dark (`body[arco-theme="dark"]`), before → after:

| Token                                    | Before                | After                        |
| ---------------------------------------- | --------------------- | ---------------------------- |
| `--nf-canvas`                            | `#0b0d10`             | `#0f0f10`                    |
| `--nf-surface-content`                   | `#101317`             | `#121212`                    |
| `--nf-surface-elevated`                  | `#15191e`             | `#18181a`                    |
| `--nf-surface-raised`                    | `#1e2329`             | `#1c1c1e`                    |
| `--nf-text-primary`                      | `#f4f6f8`             | `#f5f5f4` (15.6:1 on raised) |
| `--nf-text-secondary`                    | `#c0c8d0`             | `#c9c7c3` (10.1:1)           |
| `--nf-text-tertiary` / `--nf-text-muted` | `#8f99a4`             | `#aeaba6` (7.43:1)           |
| `--nf-reader-text`                       | `#d9dee3`             | `#dddbd7`                    |
| `--nf-separator-subtle` / `-strong`      | `#2a3037` / `#6b7480` | `#2a2a2c` / `#6e6c69`        |
| `--nf-glass-fill`                        | `rgb(14 17 21 / 62%)` | `rgb(14 14 15 / 62%)`        |
| `--nf-glass-fill-solid`                  | `#15191e`             | `#1c1c1e`                    |

The accent is unchanged (`#5b8cff`, 5.4:1 on raised). Light: canvas `#f2f3f5` → `#f1f1ee`.

New tokens (light / dark): `--nf-surface-list` (`#f6f6f3` / content), `--nf-surface-card`
(`#fff` / raised), `--nf-card-border`, `--nf-card-shadow`, `--nf-card-shadow-hover` (none in dark),
`--nf-radius-row` 20, `--nf-radius-thumb` 16, `--nf-radius-group` 24 (for grouped settings-style
surfaces: inset 24px cards on `#1c1c1e` over `#121212`), `--nf-media-podcast` (`#7a3fd1` /
`#c4a1ff`), `--nf-media-video` (`#c2362b` / `#ff8a7a`). `src/theme-contrast.test.js` checks every
text and media token at ≥ 4.5:1 on the list page and on cards in both themes.

## Accessibility

- Targets: pills, rail buttons, header buttons and the title button are at least 44×44.
- Focus: visible rings on the title button, pills and rail buttons; row focus reveals the row's
  action button.
- Motion: transitions are off under `prefers-reduced-motion`; under
  `prefers-reduced-transparency` the hero image stops fading through the title and the pill bar is
  opaque.
- Status: the unread dot is paired with title weight and the link's "Unread" name; media labels
  pair colour with an icon and a word.

## Tests

`e2e/modern-list-views.spec.js` (`MODERN-LIST-*`) covers columns per width and on the fold,
card radius and thumbnail size, rows above the fold, hidden-at-rest row actions (keyboard,
long-press, hover, accessible name), media labels, 16:10 tile images and excerpt padding, pills,
the rail (every control reachable, none over a card while scrolling), the hero and sticky pills,
the folder picker, and computed-style contrast in dark and light.
`e2e/fold-place.spec.js` (`FOLD-PLACE-*`) covers the place kept through folds.
