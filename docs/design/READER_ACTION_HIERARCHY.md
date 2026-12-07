# Reader action hierarchy

Reference for placing actions on a touch-first layout. The reader is the first application; the list, Home and sidebar passes reuse the criteria.

## Criteria (generic)

Place each action by **touch frequency x thumb reach x reversibility**. Usage is almost entirely touch (phone, foldable); keyboard is not a placement tier.

- **Frequency**: per-article (used on most articles), occasional (some articles), rare (setup, one-off, recovery).
- **Reach zone** (one-handed, portrait): easy = bottom third, reachable = middle, stretch = top third. Compact targets: phone 390x844, Duo closed 466x678 (the whole top row is a stretch there). Duo open 951x669 is two-handed landscape; the compact bar does not apply.
- **Reversibility**: undoable with one tap (star, read state) versus costly or external (leaves the app, sends data, deletes).

Rules that follow:

1. Tier 1 (always visible, bottom bar, max 5 slots): per-article and reversible actions only.
2. Tier 2 (one tap away, grouped bottom sheet, icon + text, 44 pt rows): occasional actions, external navigation, anything that sends data.
3. Tier 3 (gestures: swipe between articles, long-press): accelerators that duplicate Tier 1/2 actions. No action may be gesture-only, long-press-only or keyboard-only; anything on long-press must also be in the More sheet. Keyboard shortcuts are only a "desktop accelerator" note, not a tier.
4. Destructive or rare actions are never Tier 1.
5. The top row holds back/close and title context only; nothing that needs a thumb stretch.

Guidance followed: iOS HIG toolbars and sheets, Material 3 bottom app bar, thumb-zone studies (frequent actions in the bottom third).

## Compact window (COMPACT: width < 600 and height >= 480)

| Action                                         | Tier       | Slot           | Frequency                  | Reversibility           | Reach zone (phone / Duo closed) | Rationale                                                                                                               |
| ---------------------------------------------- | ---------- | -------------- | -------------------------- | ----------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Close article (back)                           | Top row    | Start          | per-article                | n/a                     | stretch / stretch               | Navigation anchor, platform convention. Gesture accelerator: swipe/back. Desktop accelerator: Escape.                   |
| Previous article                               | 1          | Bar 1          | per-article                | reversible              | easy                            | Was missing on compact; swipe alone is undiscoverable.                                                                  |
| Next article                                   | 1          | Bar 2          | per-article                | reversible              | easy                            | Main reading loop.                                                                                                      |
| Star                                           | 1          | Bar 3          | per-article                | reversible              | easy                            | Most common triage action.                                                                                              |
| Text and reading options (Aa)                  | 1          | Bar 4          | occasional but per-session | reversible              | easy                            | Opens a bottom sheet; moving it from the top removes a stretch.                                                         |
| More                                           | 1          | Bar 5          | per-article (gateway)      | n/a                     | easy                            | Opens the Tier 2 sheet from the bottom.                                                                                 |
| Mark as read / unread                          | 2          | Read           | occasional                 | reversible              | easy (sheet)                    | Read state is usually automatic.                                                                                        |
| Open source link in new tab                    | 2          | Read           | occasional                 | external                | easy (sheet)                    | Leaves the app.                                                                                                         |
| Open with WallHop (when enabled)               | 2          | Read           | rare                       | external, sends the URL | easy (sheet)                    | Keeps its consent prompt.                                                                                               |
| View comments (when present)                   | 2          | Read           | rare                       | external                | easy (sheet)                    | Source-specific.                                                                                                        |
| Listen (when the browser has speech synthesis) | 2          | Read           | occasional                 | reversible              | easy (sheet)                    | Opens a mini player above the bar (previous/next paragraph, pause, stop); stops on article change, close and page hide. |
| Table of contents (when headings)              | 2          | Read           | occasional                 | reversible              | easy (sheet)                    | Opens inside the sheet with a back control.                                                                             |
| Translate with AI (when AI is enabled)         | 2          | Read           | occasional                 | reversible, sends data  | easy (sheet)                    | On tap only; shown in place with a Show original banner.                                                                |
| Fetch original content                         | 2          | Read           | rare                       | reversible              | easy (sheet)                    | Recovery for truncated feeds.                                                                                           |
| Copy link                                      | 2          | Share          | occasional                 | reversible              | easy (sheet)                    | Toast confirms.                                                                                                         |
| Share (Web Share API)                          | 2          | Share          | occasional                 | sends data              | easy (sheet)                    | Only listed when the platform supports it.                                                                              |
| Save to third-party services (when configured) | 2          | Organize       | rare                       | sends data              | easy (sheet)                    | Integrations are optional.                                                                                              |
| Open original (end-of-article link)            | In-content | End of article | occasional                 | external                | n/a                             | Existing link, unchanged.                                                                                               |
| End-of-article Next / Previous blocks          | In-content | End of article | per-article                | reversible              | n/a                             | Existing, unchanged.                                                                                                    |
| Swipe between articles                         | 3          | Gesture        | per-article                | reversible              | n/a                             | Accelerator of Previous/Next.                                                                                           |
| Image lightbox                                 | In-content | Tap image      | occasional                 | reversible              | n/a                             | Unchanged.                                                                                                              |
| Reading progress line                          | In-content | Top edge       | per-article                | n/a                     | n/a                             | Decorative (`aria-hidden`), not an action; hidden for short articles.                                                   |

No destructive reader actions exist today (nothing deletes entries); if one is added it belongs in Tier 2 with confirmation.

## Wide windows (MEDIUM and DESKTOP)

Unchanged: the top row keeps back, previous/next (where swipe is not the way), star, Aa and the More popover, which already holds the same Tier 2 items plus Copy link. Pointer and two-handed use make the top row reachable, and the bottom bar is not shown.

## Implementation map

- `src/components/Article/ReaderActionBar.jsx`: Tier 1 bar (compact only, `shouldShowReaderActionBar`), same glass tokens as the compact navigation it replaces while a reader is open, hides on scroll down via `useReaderChromeVisibility`.
- `src/components/Article/ReaderActionSheet.jsx`: Tier 2 grouped sheet (Read, Share, Organize).
- `src/components/Article/ActionButtons.jsx`: owns the item definitions for both layouts.
- `src/utils/reader-action-bar.js`: pure rules (visibility, navigation order, copy-to-clipboard fallback).
