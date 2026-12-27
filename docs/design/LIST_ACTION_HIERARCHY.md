# List, Home and navigation action hierarchy

Applies the criteria of `READER_ACTION_HIERARCHY.md` (touch frequency x thumb reach x reversibility; Tier 1 always visible and at most 5; Tier 2 grouped and labelled; Tier 3 gestures only as accelerators; keyboard is a desktop note, not a tier) outside the reader. Compact means width < 600 and height >= 480 (phone 390x844, Duo closed 466x678).

## Compact window

| Surface | Action                                                      | Tier             | Rationale                                                                                                                                                                                                                                                                                                                                                      |
| ------- | ----------------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bottom  | Home, Today, Saved, Sources (up to 4 of the 5 destinations) | 1 (4 tabs max)   | Navigation between lists, per session, reversible, bottom third. The bar is capped at 4 destinations (`src/utils/compact-navigation.js`), chosen in Settings, in the canonical order Home, All, Today, Saved, Sources.                                                                                                                                         |
| List    | Mark all as read                                            | More / rail      | Compact lists place it after Refresh in More. Larger windows keep the check in the rail, unless the owner moved it to More.                                                                                                                                                                                                                                    |
| List    | Search, More list options                                   | Top row          | Context controls; search opens inline.                                                                                                                                                                                                                                                                                                                         |
| List    | Refresh, Select, Date, Sort, Mark older, History            | 2 (More menu)    | Occasional.                                                                                                                                                                                                                                                                                                                                                    |
| List    | Settings                                                    | 2 (More menu)    | Rare. Previously reachable only from Home or the Sources page; now one tap from every list without opening the Sources page. No fifth tab (4-slot limit).                                                                                                                                                                                                      |
| List    | Row swipe (read, save)                                      | 3                | Accelerator; the same actions exist in the reader and card actions.                                                                                                                                                                                                                                                                                            |
| Home    | Search, Account (Settings)                                  | Top row          | Unchanged: both are rare and the account button is the Settings entry from Home.                                                                                                                                                                                                                                                                               |
| Sources | Source search, unread/stale/error chips                     | Page header      | Unchanged. Categories are collapsed by default and show counts.                                                                                                                                                                                                                                                                                                |
| Sources | Add source, OPML, Settings, About, Log out                  | Header and menus | Rare, unchanged.                                                                                                                                                                                                                                                                                                                                               |
| Banner  | Undo after a bulk mark as read (lasting offer)              | 1 (permanent)    | Reversal of a bulk action must be at hand for the whole session, at a fixed place in the chrome, never over a story: the end of the phone header's second row, the last button of the rail on wide windows (dim when there is nothing to undo), and before Search on Home while the offer is fresh. Only slot-less pages (Sources) keep the snackbar fallback. |

## Feedback placement rule

The Undo offer has a fixed place in the chrome and never lies over a story (DESIGN.md §5.3): the
slot in the phone list header, the rail or the Home header (`src/components/ui/UndoSlot.jsx`). A
fresh success notice moves to the snackbar only when no slot is mounted for 300 ms — the Sources page
keeps that fallback, it has no stories to cover. Warnings and errors (partial failure, with an
error text to read) stay snackbar notices, placed by window class, not by call site:

- Compact: bottom, above the bottom bar (navigation or reader action bar), respecting the safe-area inset.
- Medium and Desktop: unchanged (top right, below the header on narrow widths).
- Reduced motion: the slide animation is disabled.

## Sidebar (desktop and wide windows)

| Section                      | Tier | Rationale                                                                                                                                         |
| ---------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Articles (All, Today, Saved) | 1    | Always visible at the top.                                                                                                                        |
| My views                     | 1    | Under the article views, as before.                                                                                                               |
| Sources                      | 2    | Categories are collapsed by default and carry counts. Unread mode lists only sources with unread articles and ends with "Browse all sources (N)". |

Every feed stays reachable: the Sources page lists all of them (search, health filters, actions), the sidebar search matches all sources, and the "All" mode shows every category.

## Not changed, owner decision

- The default of "Unread" versus "All" source mode (`showUnreadFeedsOnly`, default off) lives in the settings schema; making Unread the default would make the sidebar leaner for new installs.
