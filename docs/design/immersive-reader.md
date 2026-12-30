# Immersive reader — implementation spec

The immersive reader is the default way a story opens. The lead image runs edge to edge at the top,
fades into the page, and the title sits low over the faded part. Opening, body and footer wear one
palette, the reading theme's (see DESIGN.md, section 4). On a reader up to 520px wide (phones, one page of an open
Duo) the actions sit in one glass bar at the bottom; on a wider one, in a side rail of round glass
buttons. Either replaces the top and bottom bars. **Settings › Appearance › Immersive reader**
turns it off and brings back the classic reader unchanged (top bar, compact thumb bar, the hero image
inside the body).

Dark theme is the primary target. All copy is time-neutral.

## Settings and state

| Key                        | Type                          | Default | Where                                 |
| -------------------------- | ----------------------------- | ------- | ------------------------------------- |
| `immersiveReader`          | boolean                       | `true`  | `settings-schema.js`                  |
| `readerWideMode`           | `fill` \| `bars` \| `blurred` | `fill`  | `settings-schema.js`                  |
| `reader-coach-seen` (flag) | `"1"` / `"0"`                 | unset   | `store/readerCoachState.js` (own key) |

No existing setting was renamed. The coach flag lives in its own localStorage key so that resetting
the reading settings does not show the guide again; **Reader tour › Show again** clears it.

## Palette and contrast

`.imm-stage` paints the reading theme's surface (`--nf-surface-content`, `#000` on Black) and nothing
paints over it: the hero's fade ends in that colour (`--imm-bg`) and the footer has no background of its
own. Text and muted text are the theme's (`--nf-text-primary`, `--nf-text-secondary`).

The story's own colour (`card-tint.js`, sampled once per entry and cover by `useCardTint`, cached) stays
in the links of the body and the footer. `resolveBodyLinkColor` keeps the story hue only when it passes
4.5:1 against the theme's surface, else the theme's link colour (ink on Light/Dark/Black), never the
accent. `useReaderTint` publishes one shade per reading theme (`--story-link-*`) and CSS picks it.

The e2e scenarios recompute the ratios from the colours the browser actually paints (headline, meta line,
paragraph, links, footer), and compare painted pixels beside the end of the opening, the body and the
footer in every reading theme (IMMERSIVE-11).

## Highlights and notes

A mark is drawn with the CSS Custom Highlight API: layer `nf-highlight` for a passage, and
`nf-highlight-note` for a passage with a note. The story's HTML is not changed. WebKit only paints a
highlight set after the text's first layout, so the set is applied after a frame. The rules and the
storage are in [HIGHLIGHTS_STORAGE](../HIGHLIGHTS_STORAGE.md); the code is in `src/components/Highlights/`.

**No image:** the hero is a soft glow (two radial gradients in the source's own colour, DESIGN.md
§2.3, or without one `fallbackTint` by feed id, over the page), never a flat grey block.
On every screen the headline starts within 24px below Back, and the glow fades through the headline. A photo that fails in the first 300ms gives the same page; one that fails later keeps its space, so the text stays still.

## Text sheet ("Aa")

The sheet opens on the six styles and the size; **Customize** holds the rest. A style
(`src/utils/reader-styles.js`) sets five settings together and has no state of its own: the one in use
is found by comparing, so changing any choice leaves it.

| Style       | Theme      | Font             | Size  | Line height | Width  |
| ----------- | ---------- | ---------------- | ----- | ----------- | ------ |
| Standard    | Auto       | System           | 18 px | Default     | Medium |
| Compact     | Auto       | System           | 16 px | Compact     | Medium |
| Comfortable | Auto       | System           | 21 px | Relaxed     | Medium |
| Book        | Sepia      | Source Serif Pro | 19 px | Relaxed     | Medium |
| Night       | Warm night | Source Serif Pro | 19 px | Relaxed     | Medium |
| Focus       | Black      | System           | 19 px | Relaxed     | Narrow |

Choices made by hand are saved in `readerOwnStyle` when a style replaces them, and **Back to my own
style** brings them back; two sets made by hand change places. A ready-made style in another size does not
replace a set already saved. `useReaderResizeAnchor` keeps the line being read in place when the text
reflows, again when a font that had to be fetched arrives.

## Layout

- Hero height `clamp(240px, 58vh, 560px)`, reserved before the image loads (no layout shift). On a
  horizontal fold it is the top segment's height; the title stays above the hinge, the rail below.
- Title 2.375rem / 750 (2.5rem when the reader is ≥ 720px wide, 1.75rem under 600px).
- Under the title, the source and folder chips (`ReaderArticleChips`) [owner, 2026-12-25]: links to
  their lists, neutral theme colours, 36px with a 46px target, names wrap. Then author, date and
  reading time in a small muted line. In the classic reader too.
- Text column about 60–70 characters (`--article-width` × font size). Beside the rail, the trailing
  gutter (`76px`, `66px` under 520px in a short window) keeps the buttons clear of every line of
  text. With the bottom bar both sides are 18px: about 14% more text width on a 420px phone.
- The lead image is not repeated in the body (a figure holding only the hero and no caption is
  dropped).

## Wide screens

`resolveWideScreenMode` applies the setting only when the reader is at least 820px wide:

- **Fill** (default): the page fills the whole width.
- **Bars**: a 720px column centred on black.
- **Blurred**: the same column over a blurred, darkened enlargement of the hero. Falls back to Fill
  without an image or with reduced transparency.

## Rail and bottom bar

The same buttons, in the same order, in one of two shapes. `isReaderBarLayout` decides and puts
`imm-chrome--bar` on the controls. Only the text's side padding repeats the rule in CSS, so the text
reflows once when the width changes and the reading position survives folding. The reader and
navigation use the last full window while a focused field on a touch screen reduces only the
height. Width and fold changes still take effect immediately.

- **Bottom bar:** reader up to 520px wide, window taller than 480px. One capsule, 10px from the
  sides and 10px above the safe area, 44px buttons without their own disc. Body text scrolls under
  it; the hero's title and meta line do not, and the end of a story too short to scroll
  stays above it. It leaves downwards. Back hides with it. The Listen player sits above it.
- **Side rail:** every other reader, and below the hinge of a half-folded phone.

`fitReaderRail` folds what does not fit at 44px into More, by the rail's height or the bar's width.

**Words on the side rail** [lead, 2026-12-30]. Each button of the side rail is the same cell as the
list's (`RailActionCell`): a 44px glass button with its name under it (Next, Save / Saved, Mark
unread / Mark read, Full text, Summary, Text, Share or Original, More), in a 76px gutter.
`fitWordedRail` counts cells of 74px against the rail's height (below a horizontal hinge, its
segment) before painting, 8px apart or 4px. What does not fit goes to More from the lowest priority:
Summarize, Status, Fetch, Share or Open, the last of these first. Next, Save, Text and More stay;
where those four do not fit, no button has a word and `fitReaderRail` decides as above. Back and Full
screen never have one.

`resolveReaderRailOrder`: Next, Save (star icon), Mark read / unread, Fetch original content, Summarize
(only with AI on), Share (or Open original without Web Share), More. Round glass buttons, 48px (44px
on compact screens and folds), each with an accessible name and a tooltip; state is said in the name
and `aria-pressed`, not by colour alone. Accents are small tinted circles: Save gold,
Summarize violet. Mark read / unread has no tint: a check circle while the story is unread, a record
dot once it is read (`DESIGN.md` section 5.3).

- It hides while reading down and returns on the way up (the existing `useReaderChromeVisibility`
  thresholds); focus inside keeps it shown.
- **More** opens the existing grouped action sheet with a new first group, **Go** (Previous, Back),
  so every action of the classic bars is reachable: text options, contents, fetch original, open in
  browser, copy link, mute source or word, status, translate and listen when available.
- Back stays at the top-start corner. Escape handling (`reader-escape.js`) also defers to the coach
  mark.

**Save pill and fade** [owner, 2026-12-25]. In the bottom bar Save is last, a pill labelled "Save" or
"Saved" (the side rail keeps it after Next, round). `ReaderSavePillShape` measures the pill, with room
for the longer label, and `fitReaderRail` folds Share or Open, Fetch, Summarize and Status, in that
order, to keep every button 44px; Save is round only where the label would push out Next, Text or
More. Behind the bar, `.reader-bar-fade` fades the text into `--nf-surface-content` over 96px plus the
safe area; it follows the bar and takes no taps.

**Clock and system buttons.** `ReaderEdges` lays a band of `--nf-surface-content` over the top safe
area once the headline reaches it (never at rest: the photo starts at the edge), with a 28px fade
below, and one over the bottom safe area when that is taller than 36px (Android's three buttons, not a
gesture line; in the Android app every page already ends above the buttons, `MainActivity.kt`). In Bars
and Blurred they keep to the story's column.
Both readers have them; in the classic one the glass bar replaces the top band.

## Pull to next

At the end of a story a soft card reads **Next: _title_** with its thumbnail. Pulling up past the end
fills a meter on the card (`resolvePullToNext`, 96px with 2:1 resistance); letting go when full opens
the next story. Tapping the card does the same. Previous is a plain link under it.

## Coach mark

Shown once, on the first story opened in the immersive reader: the page dims, a drawn hand (own
SVG + CSS) swipes up, **That's it.** / **Swipe up for the next story.**, and the reader's main buttons
shown large with their names. A **Skip** pill sits top-right. It is a modal dialog: focus starts on
Skip and stays in, Escape closes it (and only it), a tap on the dim closes it. Reduced motion shows
the hand still. Replay from **Settings › Appearance › Reader tour**.

## Motion

The hero eases in (200ms fade and a 1.04 → 1 scale).

On a phone (window class `COMPACT`), opening a story from a list grows the card's photo into the
hero (View Transitions, `src/utils/story-transition.js`): 260ms for the photo, the list gone in the
first 90ms, the title and the back button on layers of their own so the photo never covers them. The
new page is not captured (`view-transition-name: none` on the root): it stays live underneath,
because Safari draws that capture over the photo until the opening ends. The page waits at most
120ms for the reader's hero; past that, or when the browser has no View Transitions, the card has no
visible photo, the window is wider, the classic reader is on, or reduced motion is on, the story
opens as before. Taps during the opening reach the story. Going back has no transition.

Reduced motion removes the zoom, the growing photo, the hand animation and the slide of the rail or
bar; reduced transparency turns glass into solid fills and Blurred into Fill.

## Kept as they were

The classic reader and its `resolveReaderBarOrder` compact-slot logic, the reader Summarize button
and its consent and summary routing, mark-read-on-open timing, the split view (≥ 1100px content
width, list beside the reader), desk mode, reader themes and text settings, hold-on-text (text
selection wins).

## Tests

- Unit: `src/utils/immersive-reader.test.js` (link contrast, wide-mode rules, rail order, pull, coach),
  `src/utils/reader-styles.test.js`, `src/utils/reader-escape.test.js` (coach deferral).
- E2E: `e2e/immersive-reader.spec.js` (`IMMERSIVE-1…10`), `e2e/reader-story-tint.spec.js`
  (`IMMERSIVE-11`, `12`) and `e2e/reader-styles.spec.js` (`READER-STYLE-1…5`), on the invented `immersive`
  dataset (photo-like heroes drawn by the mock server, two stories without images). Other specs start
  with the coach already seen (`readerCoach` fixture option).
- E2E, highlights: `e2e/highlights.spec.js` (`HIGHLIGHT-1…10`).

Mutation checks: a background on the footer or on the opening fails IMMERSIVE-11; showing the coach mark on every open fails IMMERSIVE-2, 7, 9, 10 and the replay scenario;
letting the text column run under the rail (end padding 20px) fails IMMERSIVE-1 at 678.
