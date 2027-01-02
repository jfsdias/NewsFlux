# What is not news

A feed mixes news with shop offers, lottery draws, tutorials written for a search engine, paid
pieces and bait. NewsFlux tells them apart by rules it can explain, takes them out of the way of the
reading, and lets the reader correct it. The owner's decision (2026-12-27): gather them at the end of
the list, for every kind.

## The five kinds

| Kind        | Label in the app | What it is                                                                 |
| ----------- | ---------------- | -------------------------------------------------------------------------- |
| `sponsored` | Sponsored        | A paid piece: the site's own section, tag, signature or notice says so     |
| `lottery`   | Lottery          | Draw results and how to bet                                                |
| `deal`      | Shop offer       | A discount, a coupon, a gift list, "the best … to buy"                     |
| `guide`     | Tip or how-to    | A timeless tutorial or list found by a search ("how to", "7 signs that …") |
| `clickbait` | Clickbait        | A title that hides its subject ("you won't believe …")                     |

Stories **about** these things stay news: a lottery fraud, a recall of a product, food prices, a tax
deadline, a public service. A title that tells an event keeps the story as news even in a section of
offers. A paid section or label always settles it.

`src/utils/not-news/`: `rules.js` holds the lists and patterns in Portuguese and English, `detect.js`
applies them to the title, address, tags, author, links and the first and last lines of the text, and
returns the kind with its reasons, in the words of the headline. It runs on the device, asks nobody
and keeps nothing. When in doubt a story is news: precision comes before reach
(`research/not-news/REPORT.md`).

## Where they go

Each kind has one of three places (Settings › Reading & gestures › Outside the news, `notNewsModes`):

- **Gather at the end** (default): one row after the last story, "Outside the news · 6", with how many
  of each kind. It is closed until the reader opens it. Another list or filter starts with it closed,
  and so does a refresh; an Undo of a bulk mark, which loads the same list again, leaves it open. It
  appears when no more pages are to load, so it never moves under the reader's eyes.
- **Keep in place, with a label.**
- **Hide**: out of the list and of its count. When nothing else is left, the list says how many are
  hidden instead of being blank.

Rules that hold in every place:

- Nothing is marked read by itself. Rows inside the end row are not marked by scrolling past them.
  "Mark these 6 as read" is a tap, with Undo.
- The list's unread total counts the gathered stories, because they are in the list; it does not count
  hidden ones.
- A source with nothing but offers shows them open: the reader went there for them.
- Starred, History and search results are never filtered.
- A story that is not news never opens a page of the magazine or of the editorial list, whatever its
  photo (`utils/prominence.js`, `disqualified`).

### Home and Catch up

The same three places hold on Home and in Catch up, for both read the same projection.

- **Home:** the row is the last thing on the page, once every story is loaded. What is not news is no
  Essential, no Highlight and no story of the day's band, even when its kind keeps its place with a
  label: it is then in Latest, at its hour. The next news takes the place it leaves in the Highlights.
  When nothing else is unread, Home says "No unread stories" and shows the row open.
- **Catch up:** no page holds a gathered or hidden story, so turning pages never marks one as read. The
  row is under "You're caught up"; on the open Duo it is on the left page. A labelled story has its page
  and its label, and leads a page only when nothing else is on it.
- The reader goes from story to story in the order on the screen: from Home's last story to the row's
  when it is open, and inside the row.
- "This is news" gives a story back at once. What the reader takes for not news after the page loaded
  keeps its place, prominence included, until it loads again (`standsOutState`).
- The widgets, notifications and "Listen" of the phone apps get news only.

## Correcting it

- **This is news**, in the end row, puts the story back in its place in the list.
- The label, "Not news…" in a story's menu and "Set type" in the multi-select bar open one sheet: why
  the app thinks so, and the six types to choose from. In the List layout the row is one link, so the
  label is only text there and the menu opens the sheet.
- A correction holds at once, on this device, with Undo. A story the reader takes for not news keeps
  its place with a label until the list loads again: the page does not move under the finger.
- The record (`owner-marks:v1`, `src/store/ownerMarksState.js`) keeps the type, what the rules had
  said and a short sample of the story (title, address, tags, author) for the latest 300 corrections,
  so that the app can learn from them. Nothing leaves the device.

## Learning from the corrections

The rules know no source in particular. The reader does: that everything in one paper's "/finds/" is
shopping, or that a column the rules take for a tutorial is worth reading. With "Learn from my
corrections" (Settings › Reading & gestures › Outside the news, on by default) the app picks that up:

- `src/utils/not-news/learn.js` trains a small logistic regression on the device, in some milliseconds,
  over the folder, tags, author and title words of the kept corrections, mostly as each source uses
  them. No weights are stored: the same corrections always teach the same.
- Corrections alone would teach that everything is not news. So each correction also keeps up to 25
  stories of the same source that were around it and were left alone (`not-news-left:v1`, at most 800,
  the same short sample). A source with fewer than three of them as news teaches nothing.
- Those stories are the exam too: each half of the samples is judged by what the other half taught, and
  the bar stands above almost all the news left alone.
- It answers only from five corrections on, only where it disagrees with the rules, and only when it
  can point at corrections of the same source: "Like 6 you corrected in this source: “/finds/”". A
  shared word needs two of them; a shared folder, tag or author, one.
- It works both ways: stories like the ones the reader gave back stop being taken away, and the type
  sheet says so.
- A new lesson takes effect when a list loads, so correcting one story never moves another.
- "Forget" drops the samples and starts over, with Undo; the stories already corrected keep their type.
  With the switch off nothing more is kept and nothing is used.

## Files

- Rules, learning and verdicts: `src/utils/not-news/`; what the corrections taught:
  `src/store/notNewsLearningState.js`; the list projection: `notNewsProjectionState` in
  `src/store/contentState.js`; the end row and the sheet: `src/store/notNewsState.js`.
- UI: `AsideStories.jsx`, `NotNewsBadge.jsx`, `StoryKindSheet.jsx` and `NotNews.css` in
  `src/components/Article/`; `NotNewsSettings.jsx` and `NotNewsLearning.jsx` in
  `src/components/Settings/`.
- Home: `src/utils/home-composition.js` and `HomeEditorial.jsx`; Catch up: `CaughtUpPage.jsx`.
- Tests: `e2e/not-news.spec.js` and `e2e/not-news-home.spec.js`, on the invented papers of
  `e2e/support/not-news-dataset.js`.

## Next

- The story ranker still answers about clickbait titles (`triage_review.py`) for the installed phone
  apps, which carry their own copy of the screens; that part goes with their next version.
