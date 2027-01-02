# The feed as a magazine

The list of one source (`/feed/:id`), one folder (`/category/:id`), All or Today in the Editorial
layout. Chosen by the owner on 2026-12-25 from three mockups: "A, with the rounded corners of C", and
taken to All and Today on 2027-01-01. A feed should not be simply a list; it is still read from top to
bottom, never one story at a time.

Everything else (Saved, History, a search, the other layouts) keeps its look:
`EDITORIAL_LIST_LAYOUT.md`, `list-views.md`. A search stays a list wherever it was made, and so does a
saved view that holds words to search for.

## What never changes

- **The order of the stories** is the order of the list. The score and the photo decide a story's
  shape, never its place. On wide windows the order runs down the left column, then the right one.
- **Headlines are whole.** Cards grow with them. A source's name keeps its words whole too: the time
  goes under it where both do not fit.
- **Shapes are frozen** while the list stays open: reading, muting or loading more never reshuffles
  what is on screen. A tile whose partner is gone widens to fill the row. Turning or opening the
  phone keeps each story's standing and lays it out again in columns.
- Swipe, long press, `⋯`, selection and the opening transition work as on any other story.

## Shapes

`src/utils/feed-magazine.js` gives each editorial row a shape, from its module (the score) and from
its photo (`getPhotoSize` in `editorial-layout.js`):

| Shape    | Given to                                                     | Looks like                                                     |
| -------- | ------------------------------------------------------------ | -------------------------------------------------------------- |
| `cover`  | The list's first story, with a large photo, unread           | Photo from the top edge, behind the clock and header           |
| `poster` | A `lead` with a large photo                                  | Photo above, large headline on its faded end                   |
| `tile`   | The other stories with a photo, two by two                   | Half the width, photo above                                    |
| `wide`   | A story with a photo and no partner, or a headline over 95   | Photo at the right, dissolving into the text at the left       |
| `inset`  | A photo too small for a frame (under 320px wide, or a strip) | A small square beside the text                                 |
| `text`   | A story without a photo                                      | A page of text; in the source's colour when the score chose it |
| `brief`  | A story already read when the list was laid out              | One quiet line                                                 |

Tiles only come in pairs of the same standing, and never across two days. After two pairs in a row
(one, among the stories the score singled out) a wide story breaks the pattern. A column narrower
than 20.5rem has no tiles, and a pair narrower than 17rem stacks its two stories one below the other
with the whole width, so large text stays readable.

## Colour and contrast

- Each story takes **its own photo's colour** [owner, 2026-12-25]. Most sites do not allow their
  images' pixels to be read, so the colour is not computed: a small copy of the photo already on
  screen fills the card, blurred and dimmed (`.grid-card-bleed`). No second download.
- The photo dissolves into it where the text starts. Under the text the photo is also darkened, so
  white text keeps at least 4.5:1 over any photo, an all-white one included, in both themes
  (`FEED-MAG-contrast-*` measures what is painted).
- Until the photo arrives, or if it never does, the card shows the source's own colour at the same
  size: nothing moves.
- A photo whose file is narrower than 300px is shown at its own size over that colour, not stretched.
- Text cards the score did not choose stay on the theme's neutral card surface.

## All and Today

They look as a folder does: several sources, so each story names its own. What else they show keeps
its place:

- **Days.** A day's label stands between the stories, as in a folder. Today holds the last 24 hours,
  so it can show two.
- **Saved view, date filter, hidden or skipped stories.** They stand between the header and the
  stories, each on its own surface, above the cover's photo.
- **Header.** On wide windows theirs is a title row (name, count, age) where a folder has its hero.
  It stands on the cover as the hero does, and what follows it keeps to the cover's width, so nothing
  covers the other column or crosses the fold.
- **Outside the news** ends the list, and a repeated story keeps its "Also in" button on its card.

## Wide windows

From 720px of list, or across a vertical fold, the blocks are laid out in pages of two columns
(`paginateMagazine`). The columns of a page end together: photos take up the difference. The first
page is about one screen high, with the cover at the left. Beside a taller column a cover alone in its own is one screen high
and stays in view. A story opened there keeps its place when the list becomes one column. The gap between the columns lies on the
crease; nothing textual or interactive stands there. The header stands on the cover alone and
scrolls with it; the status pills stay pinned.

Stories already placed stay on their page and side. New ones after them start new pages; new ones on
top get pages of their own, or join the first page when they are few. A story that appears among the
others (a repeated one opened, a muted one restored) joins the column of the story before it: the
order of the list comes before the balance of the page. Where the reader takes a story out (a mute),
the room stays; where the app does (repeated stories folded into one, a moment after the list opens),
the page is shared out again, with the one or two after it when a column would be left without a photo
to end it. A page with one block only keeps to one side
of a fold, and fills the row on a window without one. The magazine is at most 1180px wide.

## Unread, read, selected

- Unread: a small dot before the time, white on photos and in the accent elsewhere.
- Read while the list is open: the dot goes, the headline is lighter and the photo steps back.
- Selected: a ring and a light tint of the accent over the card; the checkbox stands at the card's
  lower left, clear of the text.
