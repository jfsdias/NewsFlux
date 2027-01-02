# NewsFlux design system

The single entry point for how NewsFlux looks, reads and behaves. Where this file and an older design
doc disagree, this file wins; the detailed specs it links stay authoritative for everything it does
not restate.

Status: approved by the owner (2026-12-20). Every rule is tagged with who decided it:

- **[owner]**: decided by the owner; changing it needs the owner.
- **[lead]**: the design lead's call, made from the research below; the owner can overrule it.
- **[open]**: waiting for the owner. Builders must not implement an [open] rule.

Evidence: the reading-app study (`~/Developer/nf-audits/09-design-state-of-art.md`, 22 apps plus
the platform guidelines), the bars and colour audit (`06-design-bars-colors.md`, findings D1 to D11),
the feed and source plan (`03-plano-apresentacao-feed-e-fontes.md`) and the colour-scope page
"NewsFlux: o que a cor escolhida implica".

## 1. What NewsFlux is for

NewsFlux is a personal reading app. It is not a dashboard and it is not an inbox. Its owner reads
mostly **by opening one source's feed at a time** [owner], at night, on a phone [owner]. Priority
screens: iPhone Air, iPhone Duo open and closed, Galaxy Z Fold 8 open and closed [owner]. Measured on
the phones, in CSS pixels: Air 420×912; Duo 466×678 closed, 951×669 open; Fold 475×751 closed, 933×704
open (704×933 upright).

Two modes, and every screen belongs to exactly one of them:

| Mode                                                          | Job                            | Feel                                                          |
| ------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------- |
| **Browse** (Home, a source's feed, a folder, sources, search) | Choose what to read next, fast | Varied rhythm; it must never feel like scrolling through mail |
| **Read** (an opened story)                                    | Disappear into one story       | The story owns the screen; the app recedes                    |

Principles, in priority order when they conflict:

1. **Content first.** Chrome is neutral; colour, imagery and size belong to the stories.
2. **Size carries meaning.** A story is large because it matters (section 5), never as decoration.
3. **Calm, never guilty.** No nagging counts, no confirm dialogs for reversible actions; undo instead.
4. **Thumb first.** Frequent actions sit in the bottom half; nothing important needs two hands.
5. **Fold-safe.** Nothing crosses a hinge; nothing stretches into lines longer than a book's.
6. **Accessible by construction.** 4.5:1 text contrast, 44 px targets, state never by colour alone.

## 2. Colour

### 2.1 Surfaces and ink

Dark is the primary theme [owner]. The app uses stepped charcoal surfaces; **Black** (pure
`#000000`, for OLED) is a separate, opt-in theme [owner, shipped in #475] that replaces elevation by
thin hairlines so cards do not dissolve.

The token names are the ones already in the code (`--nf-canvas`, `--nf-surface-*`, `--nf-text-*`,
`--nf-separator-*`). New work uses these tokens and never a raw hex.

| Role             | Rule                                                                        |
| ---------------- | --------------------------------------------------------------------------- |
| Canvas, surfaces | Neutral. Never tinted by the accent, the source or the story.               |
| Primary ink      | Off-white in dark (not `#FFFFFF`) to avoid halation; ≥ 12:1 on its surface. |
| Secondary ink    | ≥ 5.5:1; metadata (source, time, reading time).                             |
| Hairlines        | ≥ 3:1 only where they carry structure (Black theme cards, pane borders).    |

Small dark labels use at least 12px and reach 7:1 on content surfaces. Tertiary and muted
measure 8.37:1 on canvas, 8.19:1 on content, 7.75:1 on elevated and 7.43:1 on raised.
Secondary stays at 10.08:1 on raised. Use `--nf-accent-text` on `--nf-accent-surface`
(9.37:1 for dark Blue, at least 8.83:1 across the six dark families).

### 2.2 What the chosen colour means [lead, from the colour-scope page]

The six accent families (Red, Orange, Gold, Green, Blue, Violet; values in `src/utils/colors.js`;
"Gold" is the display name of the stored key `Yellow`, which does not change) are
the **app's** colour. They mark _what you can act on and where you are_, nothing else. Budget: about
2% of the screen.

**The accent is allowed only on:** the active tab or segment, the primary button, the unread dot,
toggles and slider thumbs when on, links in app chrome, the reading-progress line, and focus rings.

**The accent is never used for:** backgrounds of cards or bars, headlines, body text, source names,
section headers, grey ramps, source tints, story tints, or semantic states.

Consequences builders must handle:

- **No leaks.** Switching family updates every interactive state; no stray Arco blue anywhere
  (the Arco `--primary-*` mapping already exists in `applyColor`). In the reader, focus follows the family in the
  polarity of the reader theme; Sepia and Warm night use their own accent (`NF-RTHEME-3`).
- **The star is always gold.** Saved uses `--nf-favorite` in the lists and on the reader's buttons, with every accent;
  the reader's first-use guide, always dark, uses its dark value, and Catch up the brass of its own palette. Summarize (violet) keeps its fixed
  tone on the reader's buttons (D1); read and unread have no tone of their own (section 5.3).
- **Contrast per family and theme.** Every accent-on-surface and on-accent pair is ≥ 4.5:1 for text
  and ≥ 3:1 for non-text, in light, dark and Black. Dark themes use the dark values from
  `colors.js`, never the light ones. Selected sidebar row in dark uses `--nf-accent-text` (D2).
  Accent borders under 3:1 are dropped where fill and text already carry the state (D7).
- **Semantic states never borrow the accent.** Error/destructive, warning, success and favourite have
  fixed tokens, always paired with an icon and a label. With Red as accent, a destructive action is
  still told apart by icon, label and placement; with Gold, favourite stays its own fixed hue.
- **Grey ramps are neutral for every family** [owner, 2026-12-20: D8] (`BAR-PILL-5`).
- **Keep all six families** [owner, 2026-12-20: Red stays, relying on the rule
  above].

### 2.3 Source colour

Each source has a tint taken from its icon (overridable, or off) [owner, item 3]. It appears only as
the identity mark in the source's own header and, in the Black theme, as a soft halo behind that mark.
It never fills cards or bars. This is a deliberate, owner-approved exception to the research's
"never tint with publisher colour" rule, capped at the header.

- The mark is the plate round the icon (`SourceHeaderMark`). An icon that is black, white or grey, or
  that cannot be read, has no tint: the plate stays neutral, no colour is invented [lead].
- The reader chooses under "Look" in the source's menu, or "Look of this source" in its own list (the
  menu on phones, the mark itself in the wide header): from its icon (default), one of six quiet
  colours, or none. Kept on the device (`sourceTints`) [lead].
- An opened story without an image glows in the source's tint (section 4).
- A text-only card of the magazine and Editorial keeps its own quiet wash by source id
  (`fallbackTint`): that is not the source's tint.

### 2.4 Story colour (the reader)

An opened story takes the colour of its links from its own lead image [owner]. Details in section 4.

## 3. Typography

- UI: the system sans stack (`--nf-font-ui`). Reading: the reader's font setting.
- Sizes come from the `--nf-type-*` scale; no new sizes without adding a token.
- Reading defaults [lead, from Butterick, iA and Readwise]: body 18 px (range 15 to 26), line height
  1.55 (range 1.3 to 1.8), paragraphs left-aligned and never justified, measure 60 to 70 characters
  and never over 75, curly quotes kept.
- Letter spacing in the reader comes with the font (`getFontTracking`): 0.012em for Times, Helvetica and
  the Source faces, 0.006em for the system font, none for Fira, Open Sans, Noto and LXGW, which are already
  open. No control for it, and no extra word spacing: it looked worse in every font [lead]. Headings and
  code keep their own, and scripts with joined letters get none.
- Bold in an article asks for weight 600, never 500: the reading fonts have only 400 and 700 files, so
  500 shows the regular face [owner: real bold, not simulated].
- Titles in navigation are **never** cut with an ellipsis: feed names, folder names, headlines
  [owner]. They wrap, in lists, headers and the folder picker.
- Text follows the size set in the phone, up to 200%. At that size a row wraps: a button goes to the next
  line, never off the screen or over a label, and a word is split only when it cannot fit on a line by
  itself [lead] (`e2e/large-text.spec.js`).
- Personalisation lives in one sheet ("Aa") reachable in one tap from an open story [lead]. It opens on
  six ready-made styles [owner, 2026-12-24] and the size, short enough to see the story change behind
  it (on a wide screen it takes the right half); **Customize** opens theme, font, line width, line
  height and Optimized reading. A style is only a value for each of those settings
  (`src/utils/reader-styles.js`); choices made by hand are kept when a style replaces them, one tap
  away. The line being read stays in place when the text reflows.

## 4. Reading mode (an opened story)

The immersive reader (`docs/design/immersive-reader.md`) is the default way a story opens.

```
┌─────────────────────────┐
│ [lead image, edge to    │  hero: image edge to edge, no bars
│  edge, under status bar]│
│░░░░░░░░░░░░░░░░░░░░░░░░░│  image fades into the page
│ SOURCE · 4 min          │
│ Headline, large         │
│ Dek                     │
├─────────────────────────┤
│ Body on the theme's     │  body: the theme's neutral surface
│ neutral surface,        │  (dark or Black), book measure
│ 60–70 characters        │
│ …                       │
│                         │  footer: the same page
│ [Save]          [Done]  │  thumb-reach end actions
└─────────────────────────┘
```

- **One palette from the opening to the footer** [owner, 2026-12-24]. Headline, body and footer sit on
  the reading theme's own surface, in its own text colours; the photo fades into that surface. This
  replaces the story tint that used to paint the opening and the footer: with the body neutral
  between them, it read as a black block between two coloured ends.
- **What keeps the story's colour:** the photo, the links (below) and, in a story without an image, a
  soft glow at the top. Its source is the lead image; without one, the source tint (2.3, honouring its
  override and "off"); with the source tint off, the feed-id fallback (`fallbackTint`) [lead].
- **Without a photo** the headline starts within 24px below Back, on every screen. A photo that fails in the first 300ms gives the same page; one that fails later keeps its space, so the text stays still.
- **The palette** is the reader theme's own (dark, Black, light, sepia, warm night), unchanged; links
  in the body and the footer take the story hue at the theme's link lightness and must pass 4.5:1
  against that surface, else they fall back to the theme's link colour. In Light, Dark and
  Black that fallback is the body text colour (ink), never the accent; Sepia and Warm Night keep
  their fixed link colours. Every body link is underlined (1 px, offset about 0.15em, about 60%
  opacity), so a link never depends on colour alone [lead, 2026-12-21].
- **Black theme:** the page is `#000` from the end of the photo to the end of the footer.
- **The app accent inside a story** shrinks to the progress line and the active control [lead].
  Links in the body follow the body-palette rule above, never the accent.
- **Source and folder chips** [owner, 2026-12-25]. Under the headline, a wrapping row with the
  source (its mark and name) and the folder, each a link to its list with a trailing chevron; then
  the muted line of author, date and reading time. Chips are neutral in every reading theme (raised
  surface, hairline, secondary text), never tinted, with 44 px targets, and a long name wraps inside
  its chip. In the classic reader too. In a story across both pages of an open book, the chips and
  the meta line keep to the first page.
- **Controls recede.** On a reader up to 520 px wide the actions are one glass bar at the bottom, in
  thumb reach, and the text keeps equal margins; on a wider one they are a side rail [owner,
  2026-12-21]. The rail or bar fades out after about 32 px of downward scroll and returns
  after about 16 px upward or on a tap on the text [lead; the gap between the two stops it
  flickering]. At the end of the story it stays hidden: the footer carries the end actions.
  Reduced motion: no slide, a plain fade. The reading sheet ("Aa") is a top-level rail button, not
  inside More, in both the immersive and the classic reader. Rail order: Next, Save, Status, Fetch,
  Summarize, Text (Aa), Share or Open, More. The bottom bar has the same actions with Save at its
  trailing end, a pill with the star and "Save" or "Saved" [owner, 2026-12-25]; it is a round button
  only where the label would push out Next, Text or More. When a rail segment cannot fit every action at 44 px
  (the Duo below the hinge, 327 px for eight actions), actions fold into More from the lowest
  priority up: Share or Open first, then Fetch, then Summarize. Next, Text and More never fold
  [lead, 2026-12-21: one column, not two, to keep the text measure].
- **The progress line ends where the reading width ends** [lead, 2026-12-30]: track and fill stop at
  the right safe area, so a full line is never under the clock strip.
- **A video or audio that cannot play** [lead, 2026-12-30]. Its controls go. In its place, at the same
  height, on a dark scrim over the poster: "This video can't play here." (or "audio"), **Open the
  file** and **Try again**, both 44 px. Without a connection it says so, keeps only Try again, and
  tries by itself when the connection returns. Large text makes the box grow instead of cutting words.
  So does a narrow audio player (the Duo, about 346 px): the notice takes two lines there.
  An audio that waits to be asked (`preload="none"`) says nothing before the tap.
- **The rail says its names** [lead, 2026-12-30]. Each button of the side rail is a cell: the round
  glass button, 44 px, with its name under it (12 px, up to two lines, never cut), and the whole
  cell is the target. Where they do not all fit, actions fold into More by cell height: Share or
  Open, Fetch, Status, Summarize. Next, Save, Text and More stay; only where those four do not fit
  do all the words go, and the rail is the one without them. Full screen, Back and the bottom bar
  have no words.
- **Fade behind the bar** [owner, 2026-12-25]. With the bottom bar, the text fades into the reading
  theme's surface over the last 96 px of the story's pane (plus the safe area). It comes and goes
  with the bar, never takes a tap, and is off in forced colours and print.
- **End of story:** Save and Done share a row of equal 48px targets from 280px of room and stack below that. The classic footer offers Save beside Open original where the reader's bar is at the bottom (phones), since that bar is away at the end of the text; elsewhere the top bar already holds it. "Next" (the next item as displayed in the list it came
  from, with its headline when that entry is already loaded; without it, a plain "Next" with no
  headline, since nothing is prefetched; hidden only when there is no next item) sits in the footer
  band, within thumb reach [lead, 2026-12-21].
  Read state follows the existing setting (opening a story is an explicit tap and marks it read by
  default; mark-on-scroll stays a user opt-in); nothing new marks read.
- **Sign-in at night:** the picture alongside the form has a 55% black overlay in dark mode and clears the right system strip.
- **Images in dark themes** are dimmed slightly (brightness about 0.92) and shown at full brightness
  when opened full screen.
- **Fold:** on the Duo open, list and story sit on opposite sides of the hinge; on a horizontal fold,
  the headline stays above the hinge (as today).
- **Full screen on the open book** [owner, 2026-12-25]. In landscape a story opens split, from Home and
  Catch up as well as from a list. Catch up, a two-page spread, keeps one page beside the story: the
  page of that story, which still turns. A button in the reader's top trailing corner (Full screen / Split view) gives
  the story both pages until it is closed; the next one opens split again. Held upright, where there
  is no fold, the story opens full screen and there is no button. The list keeps its place through
  all of it, and closing the story returns to the place it was opened from.

### Highlights and notes

- **Device only** [owner, 2026-12-25]. Highlights stay on the device, with no new service; the
  rules are in `docs/HIGHLIGHTS_STORAGE.md`.
- **Colour** [lead]. A mark is the amber of Saved (`--nf-favorite`) at about 30% over the text. A
  passage with a note has a dotted underline. Never the accent.
- **Selection buttons** [lead]. A pill bar at the bottom reads "Highlight | Note", with 48 px
  targets.
- **Fold** [lead]. On the Duo open, the selection buttons and sheets stay on the right page;
  `/highlights` is two columns with the crease between them.

## 5. Browse mode: feeds

### 5.1 Rhythm

Uniform lists are the main cause of a tiring feed. Every list uses a small vocabulary of modules
(`docs/design/EDITORIAL_LIST_LAYOUT.md`): `section` (day header), `lead`, `pair` (wide screens),
`row`, `brief` (already read).

- **Which story becomes large is decided by the prominence score** [owner asked for an algorithm;
  design in `docs/superpowers/specs/2026-12-20-prominence-score-design.md`]. The score changes a
  card's size, never its position in a source's feed.
- The same rules apply to Home and to a single source's feed [owner]. In a source's feed the cards
  do not repeat the source (item 3, F3.1; currently applied on compact widths and in the magazine
  layout, not yet on wide Column, Card or List lists).
- **The feed of one source or one folder is a magazine, not a list** [owner, 2026-12-25: "A, with
  the rounded corners of C"], and so are All and Today [owner, 2027-01-01]; Saved, History and
  searches keep their list. Each story has a shape by its photo and its score: a cover, posters,
  pairs of tiles, wide photos that dissolve into the text, pages of text. Each takes its own photo's
  colour: this is the one place where a story colours a surface of the feed. The order never
  changes, headlines are whole, and it is never one story at a time
  (`docs/design/FEED_MAGAZINE.md`).
- **It opens on its first story's photo** [owner, 2026-12-25], as an opened story does: from the top
  edge of the screen, behind the clock and the header. The photo is shown once. A source's favicon stands beside its name in the header. Without a large
  first photo nothing takes its place: no enlarged icon, no source colour. Details in
  `docs/design/list-views.md` ("Cover").
- **Editorial becomes the default layout** [owner, 2026-12-20: the default changes from
  `column` to `editorial`; `column` and `card` stay as choices].
- A story without a photo shows two excerpt lines (a text lead, three), and each source can be given its own number, 0 to
  4, in its Look sheet [owner, item 3]. One rule decides (`excerptLinesFor`): the source's number,
  else the layout's, never above the room the layout has. "None" also takes away the line under a
  large photo. The excerpt is one sentence; from three lines up it goes on to the next ones.
- **Home Essentials #1 becomes a magazine lead** [owner, 2026-12-26] when its photo passes the large-photo rule
  (`getPhotoSize === "large"`): full-width photo (16:9 on phones, capped at 40% of the window
  height, rounded only by the card's corners and fading at its lower edge into the card's neutral
  surface), larger whole headline (`--nf-type-title-l`) on the neutral surface below, and items 2
  to 5 staying the compact numbered list in the same rounded card. Photo and headline share one
  primary link (`alt=""`). On the open book, the lead fills the left page and items 2 to 5 stack on
  the right, clear of the crease and safe-area strip; on wide cards without a fold (at least 640 px
  wide), the photo stands beside its text. No photo, a small photo or a photo that fails to load
  keeps today's row with no empty frame.
- **Home's order is an edition, and Home says how old it is** [owner, 2026-12-29]. The time stands beside the name of
  the place and is the button that refreshes; a pull from the top does the same. It is the time of the order on the
  screen, not of the last request, and it is never cut: "Updated 5 min ago", then "5 min ago", "5 min" and the icon
  alone as the line gets shorter. A refresh that fails keeps the age and adds the failure in words: "Updated 5 min ago
  · Refresh failed", then "5 min ago · Failed", then "Failed · 5 min", never by colour alone. When the text is so
  large, or the failure so long, that not even the shortest form fits beside the name, the line goes under it, across
  the whole width; a date that would fold beside the buttons goes across it too. Neither ever lies under a button or
  over the crease of an open book (`AUDIT-LISTS-1`, `-9`). While an Undo needs its room, the page's name is only read
  out (`AUDIT-LISTS-10`). A new edition has the newest stories on top. One is made when the reader asks, or on coming
  back to the top of an edition at least 15 minutes old; otherwise a reload only adds the new stories at the end of
  Latest, so nothing moves under a reader. Essentials, the panorama band and Highlights belong to the edition like the
  rest. Which of the two a reload does is decided when its answer is there, not when it starts (`HOME-REFRESH-*`).
- **A story that ran in more than one source says so inside its own card** [owner, 2026-12-27: the grey "Hide 1
  duplicate" strip under the card was very bad design]. On the line of the reading time, a quiet pill with up to three
  source icons: "Also in {name}" for one source with a short name, else "Also in N sources". It never makes a card taller;
  without room, the reading time leaves first. A tap opens a short sheet over the list with one line per version (icon,
  whole name, time, and the headline only when it is another one). The list never grows and never moves. Copies from the
  same source are no news about other sources: they show nothing on the card and stay in "…" as "Other versions".
- Day sections use calm labels ("Today", "Yesterday", a date) and are never sticky.
- No empty image frames, ever. Sizes are decided before images load (no layout shift).

### 5.2 Unread

- **Hide unread numbers** in Appearance (item 3, F4.2, off by default) hides list, navigation
  and Catch up totals, including Saved. Only the bottom bar and rail keep an accent dot for unread stories [lead].
  Search results, selections, actions, briefing, statistics, how many sources there are or fail, and
  the app icon badge keep their numbers. On phones it also hides unread totals in widgets and the
  digest notification (a dot replaces the count in the circular Lock Screen widget), while the
  Android Unread count widget, new-story group count and Shortcuts count action keep theirs.
- Nothing is ever marked read silently; filters that hide old items are view-only [owner].
- **One story, read once** [owner]: reading a story, in whatever way, also reads its copies, exactly
  the ones its card lists under "Also in". The sheet says so, marking a whole list says how many, and
  whatever brings the story back (Undo, "Mark as unread") brings back the copies it took and no
  others. Stars never follow. A switch in Reading settings turns it off.

### 5.3 Item actions

| Tier         | Where              | Actions                                                                                                |
| ------------ | ------------------ | ------------------------------------------------------------------------------------------------------ |
| Frequent     | Swipe on the card  | Mark read / unread, save                                                                               |
| Secondary    | Long press, or `⋯` | Share, open original, mute source or word, "Why is this large?", set its type (news, offer, lottery …) |
| Many at once | Multi-select bar   | Share, mark read, **set type** [owner]                                                                 |

While selecting, a tap anywhere on a row selects it; nothing opens. Read stories can be selected too,
and "Mark as read" acts on the unread ones. A selected row has the accent tint over its whole width
and its check. Leave and count come first in the bar, then the actions; every button is 44 px high.

Every reversible action commits at once and offers **Undo**; no confirm dialog [lead]. There are two
kinds of offer:

- A **lasting** offer is a bulk "mark as read" (all, older, above or below, a source or folder,
  selected stories, the row of what is not news). It is announced for 8 seconds and then rests: it ends only when it is used,
  when a newer bulk mark replaces it, or when the session changes.
- A **passing** offer is everything else (a row swipe, the type of a story, a highlight). It lasts
  its own few seconds, covers the lasting one meanwhile, and never costs it.

**A bulk mark speaks on the list's counter line** [owner, 2027-01-01]. While the offer is fresh, the
line that counts the list ("3 unread · just now") says instead what was done and where: "5 read in
Pantry Dispatch". At rest it counts again. A successful Undo of a bulk mark, fresh or resting, always
says what came back, there and for the same time: "5 unread again in Pantry Dispatch". On phones the
words wrap in the count's own 44px, the selected filter gives up its word if they need the room, and
the type then steps down; nothing is cut, and neither button nor story moves. Where no counter line
is on the screen (a story over the list, the Sources page, a header scrolled away) the offer stays as
it was, and the Undo is said by the message "Undone: …". One message, never both. Screen readers hear
it once, from the Undo's hidden status.

The Undo has a fixed place in the chrome and never lies over a story. Lists keep the button at all
times, dim when there is nothing to undo, right after Mark all as read: the two close the phone
header's second row, under Search and More [owner, 2026-12-29], and end the rail in wide windows
(windows lower than 400px have no room for Undo). Neither moves or changes size when an offer comes
or goes, so a second tap on Mark all as read never lands on Undo (`MOBILE-LIST-23` to `-25`). Home
shows it only while an offer is fresh, immediately before Search. Only where no such place exists
(the Sources page) does a fresh offer fall back to the snackbar for the time that remains. A partial
failure keeps its own 8-second warning in the snackbar, and warnings and errors with a text to read
stay there. The ↶ icon means only "undo". Detailed tiers:
`docs/design/LIST_ACTION_HIERARCHY.md`.

**Offline choices.** Read, unread and saved changes show at once while they wait. The server's
newer choice replaces what the app showed. If the server refuses a change for one story, that
story goes back to its previous state, with its counts. See `docs/OFFLINE_STORAGE.md` for replay.

One icon means one thing everywhere [lead, 2026-12-29]: the reader's bar and rail, the "⋯" menus, the
row's menu, the swipe, the tour and the first-use guide. The tabs of Settings are names with a
picture, not actions, and are left out.

| Meaning                                                              | Icon         |
| -------------------------------------------------------------------- | ------------ |
| Mark as read (one story)                                             | check circle |
| Mark as unread                                                       | record dot   |
| Mark many as read (a list, a source, a folder, the selected stories) | check        |
| Catch up (header, rail, sidebar, Sources page)                       | book         |
| Undo                                                                 | ↶            |

A right arrow goes somewhere; a down arrow opens here.

No red cross and no red tone for reading a story: it is not a destructive action. The check of the
"You're caught up" card stays.

### 5.4 What is not news

- Offers, lottery, tutorials, paid pieces and bait gather in **one closed row at the end of the list**
  [owner], which says how many of each kind and, opened, why each story is there. Never marked read by
  itself, never the story that opens a page; each kind can instead stay in place with a label or hide.
- **This is news** gives a story back in one tap. The label opens the reason and the types.
  ([docs/design/not-news.md](docs/design/not-news.md))

## 6. Bars, selectors and settings

### 6.1 Bars

- **Bottom navigation:** at most 4 labelled destinations, icon plus a one-word label, never
  icon-only; the owner picks which ones in Settings › Look and bars › Bottom bar (default Home,
  Today, Saved, Sources), and the bar always renders them in the canonical order Home, All,
  Today, Saved, Highlights, Sources. "Highlights" is the short name of Highlights & Notes on the bar
  and the medium rail; the page, the picker and the sidebar give it whole, and it carries no unread
  number [lead]. A hidden destination keeps no tab on the bar (the active route then
  shows no active item and no scroll pill) but stays reachable elsewhere: on compact widths the
  list title picker lists every hidden destination at its top ("All" through its "All folders"
  row), and the medium rail, desktop sidebar and Sources page keep the rest. The bars keep the
  glass material [owner] with the
  contrast guard: high-opacity fill
  (88 to 92%), a solid fallback under `prefers-reduced-transparency`, and label contrast ≥ 7:1
  over any content.
- **On scroll** the bottom bar shrinks to a compact pill after about 24 px of downward scroll and
  comes back on upward scroll or a tap [owner, 2026-12-20].
- **Each tab keeps its place** [lead, 2027-01-02]: going to another destination and back finds the
  same list at the same story. A tap on the tab one is on, with no story open, goes to the top at
  once (`docs/design/list-views.md`).
- **A list never stops to load.** The next page is asked for two screens before the end, so a flick does not land on
  "Loading more" [lead] (`MOBILE-LIST-20`). Opening a list still costs one page. A pending page
  belongs to the list that asked for it, so switching lists leaves the new list free to ask for its
  next page.
- **The app opens at once.** From the second visit on, the frame (bars, title, the places of the
  stories) shows before the server answers anything; no ring stands in front of it [lead]
  (`OPEN-AT-ONCE-*`). After 1 s without any answer a small notice says "Connecting to your server…";
  after 2.5 s the downloaded stories stand in, and the news replaces them when it comes. A number
  nobody has counted yet is left out, never shown as 0.
- **A bar never moves the stories.** While a bar folds, shrinks or returns, the room it reserves in
  the list stays the same: content moves only with the finger.
- **List control rail (wide windows):** the round buttons beside the list are search, date filter,
  sort, select; mark older as read, refresh, mark all as read. The owner picks which ones stay in
  Settings › Look and bars › List buttons (default Search and Mark all as read, empty pick valid); the
  others move to the rail's More button, which closes the first group so Mark all stays last, and
  whose menu ends with "Choose buttons". Mark all as read is the one filled button and goes dim with
  nothing to mark. Undo is always the rail's last button and is not one of the choosable ones; nothing
  in the rail moves when an offer comes or goes.
  **Each button says its name** [lead, 2026-12-30]: a cell of a 44px glass button with its word under
  it (12px, up to two lines, never cut), 64 × 74px, the whole of it the target, in a 72px gutter.
  Cells stand 8px apart, 4px when the height asks for it. When they still do not fit, every word goes
  together and the rail is the plain one; it never scrolls and never has some words and not others.
  Under 520px of height the plain rail uses 44px buttons with 4px gaps.
  On an open book the rail is not drawn beside a story: More, Mark all as read and Undo stand at the
  end of the pinned bar of the filters, and the list takes the whole width of its page. On touch every
  icon of the rail and the bar is 20px, at any size of text. The question of Mark all as read opens
  over its button in the rail and under it in the bar, always inside the list's page, with 44px
  answers that wrap when they must.
- **Top header:** the current place's title (wrapping, never cut) plus at most two actions (filter,
  search). Home's in-flow header and the floating list headers are an accepted hierarchy (D10).
- **The place is always named.** Where a list's header scrolls away (wide windows), its name joins the
  bar that stays, whole, and takes back to the top [owner, 2026-12-27] (`LIST-NAME-*`).
- Targets: 44 × 44 px minimum, 48 preferred (D3).

- **A sheet that goes on says so** [lead, 2026-12-30]. While rows or text remain below, the last
  28 px of the scrolling part fade into the sheet's own colour (`SheetScrollFade`). Nothing at the top,
  nothing when everything fits or the end is reached, and the fade never takes a tap. Sheets: More and
  the other action sheets, text settings, summary.

### 6.2 Selectors

| Choice                                                 | Control                                                                                                                                                                                                                                                   |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2 to 4 mutually exclusive views (Unread / All / Saved) | Segmented control                                                                                                                                                                                                                                         |
| Filters that combine                                   | Chips; a chip with nothing to show is hidden, never "0" (item 3)                                                                                                                                                                                          |
| Pick one of many (a source, a folder)                  | Bottom sheet on phones, popover on wide screens, clear of a crease; a folder opens its sources in place, and the one on screen starts open; searchable over 12 items, without accents too; pinned sources first, with a pin on each source (item 3, F2.4) |
| Colour family                                          | A row of 6 swatches with the name under each, plus a live preview of a card and a button                                                                                                                                                                  |
| On / off                                               | Toggle, with the effect stated in the label                                                                                                                                                                                                               |

Selected state is always shown by two cues (fill and check, or fill and weight), never colour alone.

### 6.3 Settings

Settings organises its pages into three groups in `src/utils/settings-navigation.js`, drawn the same
way at every width in `SettingsTabs.jsx`:

1. **Appearance:** **Look and bars** (interface language, theme, pure black, theme colour, compact
   sidebar groups; bottom bar, list buttons, start page) and **Lists** (the story list's layout and
   what each story shows in it, hidden unread numbers; order, stories per page, repeated stories,
   Home groups, the panorama and its folders, feed triage).
2. **Reading:** **Story page** (immersive reader, wide screens, reader tour; reader theme, font,
   size, line spacing, article width from medium up, title alignment, edge-to-edge images below
   medium, lightbox animation), **Reading & gestures** (outside the news, read status, content and
   interaction, gestures and folding, word and source mutes), **AI & summaries** (when enabled and
   provisioned: engine, models, what a summary holds and its language, similarity model, and the
   server's AI administration), and **Hotkeys** (medium width and up).
3. **Sources and sync:** **Sources** (medium width and up: source health and the table of sources),
   **Folders** (rename, delete, add), **Discover** (when enabled: regions, editions, topics,
   auto-refresh, blocked sources), **Offline & data** (offline reading, learning and "Your reading",
   your devices, data actions), and **Notifications and account** (notifications, with the Home
   screen items, the phone's AI and the services' address in the phone apps; update checks, import
   and export, Log out, and in the phone apps the trouble record last).

Every reading-comfort control is reachable within two taps from an open story.

At every width, the navigation pane uses plain `<h2>` group headings separated by whitespace, never
empty groups or accordions. Up to 819 px (phones, the Fold upright) the list of categories opens one
page at a time inside the full-window sheet. From 820 px up (medium touch windows, the Fold on its
side, and the desktop dialog) the grouped list stays beside the open page as a two-pane navigation
(with `aria-current="page"` on the active page), and on an open book each pane sits in its own page
clear of the crease. The selected category shows by its fill and its weight. Where the page was not
chosen by a press on its row, the list scrolls that row into view.

The search also answers to a group's name and to "General". A result puts the focus on its own
control. One still loading is waited for, up to 3 s, with the focus on the page's title, and anything
the reader does ends the wait.

A row follows the width of its page, not of the window: up to 640 px the title and its text take the
whole line and the control goes under them; a switch stays at the end of the row, and so does one
drop-down from 408 px up [owner, 2026-12-26].

The same holds for the Sources table [lead, 2026-12-29]: in a page up to 640 px wide the search and
the buttons take lines of their own and each source is a row with its name, folder, last check and
actions, with targets of 44 px by touch. The address is left to "Edit". The page of the desktop
dialog stays wider than that, with room for a scrollbar.

A choice of appearance is shown, not only named [lead, 2026-12-25]: the list layouts are small
pictures in the theme's greys (never the accent, a source's colour or a real story), each with its name
and a radio under it.

## 7. Fold and screen geometry

| Screen                                                    | Layout                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Phone (iPhone Air, Fold closed, Duo closed), under 600 px | One column; the story opens full screen                                                                                                                                                                                                                                              |
| 600 to 819 px                                             | One column at reading measure; the story opens full screen                                                                                                                                                                                                                           |
| Fold open (about 884 × 1104), 820 px and up               | Two panes: list on the left, story or detail on the right, full height; with no story selected the right pane shows the source header and an empty-state line                                                                                                                        |
| Desktop (1280 px and up)                                  | The existing sidebar plus two panes                                                                                                                                                                                                                                                  |
| Duo open (951 × 669, hinge at x ≈ 475.5)                  | One pane per side; nothing interactive or textual in [467, 483], except the text of a story the reader chose to put in full screen; nor under the 84px strip of the clock and battery at the side (a safe-area inset, always at the right on iOS 27.3), where only backgrounds reach |

The first-run tour card stands above the bottom bar on phones. Beside the side rail it stands inside
the page, at its bottom corner, 12 px from the rail and from the bottom inset, and on an open book it
ends before the crease [lead, 2026-12-30]: it never covers navigation.

Home beside a story is one page wide and lays out like a phone's: one column, 16 px gutters.
Sheets open in the pane that called them. The reader's wide modes (`readerWideMode`) apply inside its pane. Verification: Playwright at 430×932, 951×669, 884×1104
and 1280×800, in en-US and pt-BR (pt-BR has the longest labels).

## 8. Writing (en-US and pt-BR)

Voice: **calm, direct, human**. The app talks like a considerate friend who reads a lot, not like a
system.

- Copy is time-neutral: no "Good morning", no "tonight" [owner].
- Buttons: verb first, 2 to 4 words, sentence case ("Mark as read", "Marcar como lida").
- Titles: short noun phrases. pt-BR uses sentence case everywhere (Portuguese does not title-case);
  en-US uses title case only for page and sheet titles.
- Success: past tense, two or three words ("Saved", "Salvo"). No exclamation marks.
- Errors: what failed, why, what to do, in 12 to 18 words, never blaming the reader
  ("Couldn't refresh. The server didn't answer. Try again in a minute.").
- Empty states: state the fact calmly and offer one next step ("All caught up. Pull to refresh or
  open Saved."). Never shame, never fake cheer.
- Every empty or failed page uses the same notice (`src/components/ui/StateNotice.jsx`): a disk with
  an icon, what happened, what it means, and a pill of 44 px. The disk is grey for a failure and takes
  the accent for "nothing here". Catch up keeps its own look.
- A count that has not arrived is left out, never shown as 0.
- No guilt counters in headings ("You have 412 unread!").
- Never name the machinery: say "similar stories", not "embeddings"; "your reading", not "signals".
- What the reader follows is a **source** ("fonte") on every screen [owner, 2026-12-24]. "Feed" is only
  the technical address ("Feed URL"), or what a website lacks ("No feed found").
- Every new string ships in both locales and is checked at 430 px in pt-BR.

### Words [owner, 2026-12-30]

One thing has one name, in both languages. `src/utils/words.test.js` fails on a locale text with a word
of the last column, unless its key is on the short exception list there, with the reason.

| Thing                                                | en-US                            | pt-BR                                 | Never                                                   |
| ---------------------------------------------------- | -------------------------------- | ------------------------------------- | ------------------------------------------------------- |
| An item of news in a list, a count, an action        | story, stories                   | notícia, notícias                     | article, entry, item (artigo, entrada)                  |
| The text of the story that is open, and how it looks | article, article text            | texto                                 |                                                         |
| A group of sources                                   | folder                           | pasta                                 | category (categoria)                                    |
| Who publishes                                        | source                           | fonte                                 | feed, provider ("feed address" for its address)         |
| Its page on the web                                  | Open original                    | Abrir original                        | open source link, original link, external link, website |
| The whole text brought by the app                    | Get full text; Full text (state) | Buscar texto completo; Texto completo | fetch original content                                  |
| Where the news and the account live                  | your server                      | seu servidor                          | Miniflux, gateway, operator, instance, snapshot         |
| This app                                             | NewsFlux                         | NewsFlux                              | ReactFlux                                               |
| Keep                                                 | Save, Saved                      | Salvar, Salvas                        | star, favorite, bookmark                                |
| Not read yet                                         | unread                           | não lidas                             | new (new means arrived now)                             |

`Miniflux` stays on the sign-in page, in About, in "Miniflux settings" / "More options in Miniflux",
in the API key texts and in the version message. LiteLLM and gateway words stay only in the
administrator's section, `Server AI (LiteLLM)`. Shortcuts exist only on an iPhone, iPad or Mac.

## 9. Quality gate

A change to anything in this file is done when:

1. contrast tests pass for 6 families × light, dark and Black;
2. Playwright passes at the four sizes above, in both locales, with no element crossing the Duo
   hinge and no ellipsis on navigation titles;
3. no raw hex outside `colors.js` and the theme files;
4. the visual regression matrix (item 3, F4.4) was run against the base commit (`npm run test:visual`,
   `tests/aux/visual-matrix/README.md`) and every difference it shows is intended.

## 10. Decisions log

2026-12-20, owner: documents approved; `editorial` becomes the default layout; the bottom bar
shrinks to a pill on scroll; no family retints the grey ramps; Red stays. All rules are approved.
The item-3 rules, approved before they were built, are all in place since 2026-12-26: pinned sources,
the source's colour, hidden numbers, excerpt lines and the visual matrix.

2026-12-23, lead: closing visual pass (DESIGN-CLOSE-00 to -02, results in the roadmap). A medium
story alone in its row keeps the image beside the text at every width; only the cells of a pair put
it above.

2026-12-25, owner: a cover for the lists of one source and one folder on phones (section 5.1), chosen
from before and after pictures.

2026-12-25, owner: the feed of one source or folder becomes a magazine (section 5.1), chosen from
three mockups. The rule that no surface of a list takes a story's colour no longer applies there.

2027-01-01, owner: All and Today are magazines too.
