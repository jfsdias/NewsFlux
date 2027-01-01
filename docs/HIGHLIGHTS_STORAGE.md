# Highlights and notes: what is stored, and where (NF-0805)

A highlight is a passage of a story marked by the reader, with an optional note. Highlights are kept
**on the device**. Nothing is sent to Miniflux or to any other service, with one exception the reader
has to turn on: [choices on every device](CHOICES_SYNC.md) keeps them, notes included, on the
reader's own server and on their other devices. Without it, each device (and each browser on it) has
its own list; the settings backup carries the list from one to another.

## The record

`localStorage["highlights-v1"]` holds `{ "version": 1, "highlights": [...] }`. One highlight:

| Field                    | Meaning                                                                  |
| ------------------------ | ------------------------------------------------------------------------ |
| `id`                     | Random id, made on the device.                                           |
| `account`                | `<user id>:<username>`. It does not include the server address.          |
| `entryId`, `url`         | The story: its Miniflux id, and its link (the story is found by either). |
| `title`, `source`        | The story's title and source when the highlight was made.                |
| `publishedAt`            | The story's date.                                                        |
| `quote`                  | The passage, as plain text.                                              |
| `prefix`, `suffix`       | Up to 32 characters before and after it.                                 |
| `position`               | Where the passage starts in the story's text.                            |
| `note`                   | The note; empty when there is none.                                      |
| `createdAt`, `updatedAt` | Times, in milliseconds.                                                  |

## Rules

- **Account.** A list is shown only to the account that made it. Signing out keeps it; another
  account on the same device never sees it. Because the address is not part of the account, a move of
  the server to another address keeps the highlights.
- **Limits.** 1,000 highlights; 4,000 characters for a passage and for a note; 1,500,000 characters
  for the whole record. A full list refuses the new highlight and says so. It never drops an old one.
- **A write the browser refuses** (no room, private mode) is reported, and nothing is shown as saved.
- **A record of another version** is never overwritten.
- **A record nobody can read** (damaged text) is copied to `highlights-v1-unreadable` before the next
  change writes a new one. With no room for the copy, the record is left alone and the change is
  reported as not saved.
- **A note for a highlight that is gone** (deleted in another tab while the note was typed) is
  reported as not saved, and the sheet stays open so the text can be copied.
- **Several tabs.** Every change reads the record again first, and a tab reloads the list when another
  tab changes it.
- **Finding the passage again.** The story's text is read with runs of spaces as one space and blocks
  as line breaks. The passage is searched as text; with more than one match, the one whose
  surroundings match best wins, then the nearest to `position`. A passage that is no longer in the
  text on screen (the feed's version against the fetched original, an edited story) stays in the
  lists, marked "Not in the text on screen".
- **Drawing.** The CSS Custom Highlight API (`nf-highlight`, and `nf-highlight-note` for a passage
  with a note). The story's HTML is never changed.
- **Sharing and export.** Share sends the passage, the title and the link, never the note. Export
  writes a Markdown file with passages and notes, by story.
- **Backup.** The settings backup has `data.highlights`, without `account`. Importing a backup adds
  its highlights to the signed-in account; for the same `id` the newer `updatedAt` wins. If the result
  does not fit, the import stops with an error and changes nothing. If the settings that come after
  them fail to apply, the highlights are put back as they were.
- **Deleted stories.** A highlight outlives its story on the server: the list still shows the passage,
  the note and the link to the original.

## Code

`src/utils/highlights.js` (rules, pure), `src/utils/highlight-text.js` (text and ranges),
`src/store/highlightsState.js` (the store), `src/hooks/useStoryHighlights.js` and
`src/hooks/useSelectedPassage.js` (the reader), `src/components/Highlights/`.
