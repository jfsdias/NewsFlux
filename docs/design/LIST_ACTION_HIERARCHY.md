# List, Home and navigation action hierarchy

Applies the criteria of `READER_ACTION_HIERARCHY.md` (touch frequency x thumb reach x reversibility; Tier 1 always visible and at most 5; Tier 2 grouped and labelled; Tier 3 gestures only as accelerators; keyboard is a desktop note, not a tier) outside the reader. Compact means width < 600 and height >= 480 (phone 390x844, Duo closed 466x678).

## Compact window

| Surface | Action                                           | Tier             | Rationale                                                                                                                                                              |
| ------- | ------------------------------------------------ | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bottom  | Home, All, Today, Starred, Sources               | 1 (5 tabs, full) | Navigation between lists, per session, reversible, bottom third. The bar is at its 5-slot limit, so nothing is added to it.                                            |
| List    | Mark all as read                                 | 1 (floating)     | Frequent bulk triage, bottom thumb zone. Feedback and Undo now also sit in the thumb zone (see below).                                                                 |
| List    | Search, More list options                        | Top row          | Context controls; search opens inline.                                                                                                                                 |
| List    | Refresh, Select, Date, Sort, Mark older, History | 2 (More menu)    | Occasional.                                                                                                                                                            |
| List    | Settings                                         | 2 (More menu)    | Rare. Previously reachable only from Home or the Sources page; now one tap from every list without opening the Sources page. No sixth tab (5-slot rule).               |
| List    | Row swipe (read, star)                           | 3                | Accelerator; the same actions exist in the reader and card actions.                                                                                                    |
| Home    | Search, Account (Settings)                       | Top row          | Unchanged: both are rare and the account button is the Settings entry from Home.                                                                                       |
| Sources | Source search, unread/stale/error chips          | Page header      | Unchanged. Categories are collapsed by default and show counts.                                                                                                        |
| Sources | Add source, OPML, Settings, About, Log out       | Header and menus | Rare, unchanged.                                                                                                                                                       |
| Banner  | Undo after Mark all as read                      | 1 (transient)    | Reversal of a bulk action must be tappable at once: it sits above the bottom bar (56 pt + safe area) and the docked list footer, 44 pt tall, never over the list rows. |

## Feedback placement rule

Transient feedback (notifications with an action) is placed by window class, not by call site:

- Compact: bottom, above the bottom bar (navigation or reader action bar) and the docked list footer (Mark all, status filter), respecting the safe-area inset. Before, the top-right placement covered the first article title of the list the user landed on after Mark all as read.
- Medium and Desktop: unchanged (top right, below the header on narrow widths).
- Reduced motion: the slide animation is disabled.

## Sidebar (desktop and wide windows)

| Section                        | Tier | Rationale                                                                                                                                         |
| ------------------------------ | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Articles (All, Today, Starred) | 1    | Always visible at the top.                                                                                                                        |
| Saved views                    | 1    | Under the article views, as before.                                                                                                               |
| Sources                        | 2    | Categories are collapsed by default and carry counts. Unread mode lists only sources with unread articles and ends with "Browse all sources (N)". |

Every feed stays reachable: the Sources page lists all of them (search, health filters, actions), the sidebar search matches all sources, and the "All" mode shows every category.

## Not changed, owner decision

- The default of "Unread" versus "All" source mode (`showUnreadFeedsOnly`, default off) lives in the settings schema; making Unread the default would make the sidebar leaner for new installs.
