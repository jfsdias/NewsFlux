# Immersive reader — implementation spec

The immersive reader is the default way a story opens. The lead image runs edge to edge at the top,
fades into a tinted opening band, and the title sits low over the faded part. The story tint
appears only in that opening and in the footer band; the body sits on the reader theme's neutral
surface (see DESIGN.md, Read mode). On a reader up to 520px wide (phones, one page of an open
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

## Tint and contrast

`src/utils/immersive-reader.js` (`deriveReaderTint`) turns the card tint (`card-tint.js`, sampled once
per entry and cover by `useCardTint`, cached) into a reading palette per polarity, in OKLCH:

- **Dark:** background lightness clamped to 0.17–0.235 (the sampled L shifted down by 0.05), chroma
  ≤ 0.045; text `#ECE6DC`, muted `#B8B0A4`, link at L 0.83 in the image hue.
- **Light:** background L 0.95–0.97, chroma ≤ 0.022; text `#1F1B16`, muted `#5C554C`, link at L 0.47.
- The background steps darker (dark) or lighter (light) until text, muted and link are all ≥ 4.5:1;
  if the link still fails, its chroma is reduced. Nothing ships below AA.

Measured on sample tints (unit tests, WCAG 2 ratios text / muted / link):

| Sampled tint | Dark background | Dark ratios          | Light background | Light ratios        |
| ------------ | --------------- | -------------------- | ---------------- | ------------------- |
| `#3A2A1F`    | `#291A10`       | 13.54 / 7.83 / 9.79  | `#FBEBE1`        | 14.73 / 6.32 / 5.98 |
| `#1E2B3C`    | `#121F2F`       | 13.40 / 7.75 / 9.81  | `#E5F0FE`        | 14.86 / 6.38 / 5.94 |
| `#FFD400`    | `#251D02`       | 13.48 / 7.79 / 9.92  | —                | —                   |
| `#000000`    | `#0F0F0F`       | 15.44 / 8.93 / 11.08 | —                | —                   |
| `#FFFFFF`    | `#1E1E1E`       | 13.43 / 7.77 / 9.63  | `#F5F5F5`        | 15.70 / 6.74 / 6.50 |

The e2e scenarios recompute the ratio from the colours the browser actually paints (paragraph, meta
line and link against the stage background), at every covered size and theme.

Both palettes are written as CSS variables (`--imm-*-dark`, `--imm-*-light`); CSS picks one from the
app theme or the reader theme (dark / black / warm night vs light / sepia). The tint is painted
only by `.imm-hero` and `.imm-footer`; `.imm-stage` and the body use `--nf-surface-content` (`#000`
on Black). Body links follow `resolveBodyLinkColor`: the story hue only when it passes 4.5:1 against
the body surface, else the theme's link colour (ink on Light/Dark/Black), never the accent.

**No image:** the hero is a tinted gradient (two radial glows from the feed's colour over the tint,
`fallbackTint` by feed id), never a flat grey block, at a shorter height (`clamp(200px, 36vh, 320px)`).

## Layout

- Hero height `clamp(240px, 58vh, 560px)`, reserved before the image loads (no layout shift). On a
  horizontal fold it is the top segment's height; the title stays above the hinge, the rail below.
- Title 2.375rem / 750 (2.5rem when the reader is ≥ 720px wide, 1.75rem under 600px); source and
  author in a small muted line that wraps on narrow screens.
- Text column about 60–70 characters (`--article-width` × font size). Beside the rail, the trailing
  gutter (`76px`, `66px` under 520px in a short window) keeps the buttons clear of every line of
  text. With the bottom bar both sides are 18px: about 14% more text width on a 420px phone.
- The lead image is not repeated in the body (a figure holding only the hero and no caption is
  dropped).

## Wide screens

`resolveWideScreenMode` applies the setting only when the reader is at least 820px wide:

- **Fill** (default): the tint fills the whole width.
- **Bars**: a 720px column centred on black.
- **Blurred**: the same column over a blurred, darkened enlargement of the hero. Falls back to Fill
  without an image or with reduced transparency.

## Rail and bottom bar

The same buttons, in the same order, in one of two shapes. `isReaderBarLayout` decides and puts
`imm-chrome--bar` on the controls. Only the text's side padding repeats the rule in CSS, so the text
reflows once when the width changes and the reading position survives folding:

- **Bottom bar:** reader up to 520px wide, window taller than 480px. One capsule, 10px from the
  sides and 10px above the safe area, 44px buttons without their own disc. Body text scrolls under
  it; the hero's title and meta line do not, and the end of a story too short to scroll
  stays above it. It leaves downwards. Back hides with it. The Listen player sits above it.
- **Side rail:** every other reader, and below the hinge of a half-folded phone.

`fitReaderRail` folds what does not fit at 44px into More, by the rail's height or the bar's width.

`resolveReaderRailOrder`: Next, Save (star icon), Mark read / unread, Fetch original content, Summarize
(only with AI on), Share (or Open original without Web Share), More. Round glass buttons, 48px (44px
on compact screens and folds), each with an accessible name and a tooltip; state is said in the name
and `aria-pressed`, not by colour alone. Accents are small tinted circles: Save blue, dismiss red,
Summarize violet.

- It hides while reading down and returns on the way up (the existing `useReaderChromeVisibility`
  thresholds); focus inside keeps it shown.
- **More** opens the existing grouped action sheet with a new first group, **Go** (Previous, Back),
  so every action of the classic bars is reachable: text options, contents, fetch original, open in
  browser, copy link, mute source, status, translate and listen when available.
- Back stays at the top-start corner. Escape handling (`reader-escape.js`) also defers to the coach
  mark.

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
and summary sheet ("Summary · NewsFlux"), mark-read-on-open timing, the split view (≥ 1100px content
width, list beside the reader), desk mode, reader themes and text settings, hold-on-text (text
selection wins).

## Tests

- Unit: `src/utils/immersive-reader.test.js` (contrast across tints and polarities, wide-mode rules,
  rail order, pull, coach), `src/utils/reader-escape.test.js` (coach deferral).
- E2E: `e2e/immersive-reader.spec.js`, `IMMERSIVE-1…10` (contract 61), on the invented `immersive`
  dataset (photo-like heroes drawn by the mock server, two stories without images). Other specs start
  with the coach already seen (`readerCoach` fixture option).

Mutation checks (each fails `immersive-reader.spec.js`): dropping the tint style fails IMMERSIVE-1
(light); showing the coach mark on every open fails IMMERSIVE-2, 7, 9, 10 and the replay scenario;
letting the text column run under the rail (end padding 20px) fails IMMERSIVE-1 at 678.
