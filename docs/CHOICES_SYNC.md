# Choices on every device

Settings › Offline & data › Your devices › "Keep my choices the same on every device". Off until the
reader turns it on, on each device. The decision, the reasons and the server's contract are in
[ADR 0006](adr/0006-reader-choices-service.md); this page is what a maintainer of the app needs.

## What passes

Muted words and sources, My views and their order, pinned sources, their order and colours, More and
Less on Home, highlights and notes, and where the reader stopped in a story. Text size, layout,
excerpt lines, bars, theme, language, places in lists, offline copies and sign-in stay with each
device. The settings backup is unchanged.

The values are readable on the reader's own server, highlights and notes included.

## When

Turning it on makes the first exchange at once; if that fails, it stays off. After that the app
exchanges on opening, on coming back to it (when the last exchange is more than 30 seconds old) or to
the network, a few seconds after a change, and again with growing pauses after a failure. It does not
ask by the clock, and never while off.

## Where the reader stopped

A story left half read on one device opens at the same line on another. What passes is a list of at
most 20 places, newest first: the story's number, the digest of its body, the line (two numbers, see
[reading continuity](READING_CONTINUITY_STORAGE.md)) and when. No text, title or address.

- **In:** a long story (1.5 screens or more) left with a screen or more read, and not at its end.
- **Out:** a story read to its end or taken back to its title. The device that hears of it also
  forgets what it had saved of that story up to then.
- **When it leaves:** at the end of reading, once a minute while the reader moves on, and at once when
  the app goes to the background, in a request that outlives the page. Not at each rest of the
  scroll. A story left while it is still moving passes the line of its last rest.
- **Opening a story:** the later of the place saved here and the shared one wins, and the shared one
  only for the same body. Nothing moves a story that is already open.
- **Clear reading positions** empties the list too, so it goes on every device.

The list is kept in `shared-places-v1` only while sharing is on; signing out removes it.

## What wins

The first time a device joins, nothing is deleted: both sides are added together, and what the reader
changes meanwhile is a change like any other. Afterwards the side that changed stays, deletions included; when both changed, the later change stays. A highlight edited
on one side survives its deletion on the other, two different notes are joined, and a mute that ran
out never undoes a renewed one. The two lists of places are put together story by story, the later
place of each, and a story finished on one side does not come back with the other's list. The details
are in ADR 0006.

## Off, and erasing

- **Off:** nothing is sent or asked. The copies on the device and on the server stay.
- **Erase my choices from the server** (Data group; it works while sharing is off here): deletes the
  server's copy and stops sharing on this device. Every other device stops when it next speaks, says
  so, and keeps what it has. The service's daily backups hold the copy for up to seven more days.
- **Reset settings** while sharing also clears pinned sources and colours on the other devices. An
  **imported backup** replaces them, and the muted words and sources when it has any, and adds its
  highlights and notes. Both questions say so, also when sharing starts while they are open.

## Lost storage

A record that the browser cleared or damaged is not a deletion: the device asks the server for those
items again. A server that went back in time (a restored backup) makes every device join again. A
device away for more than 400 days joins again too, and what the server no longer has goes from it.

When there is no room here for what another device chose, nothing of that kind is taken, and the line
under the switch says that some choices did not fit.

## A server without it

An app in front of an older service, or of a route that does not pass the two paths, says that the
server does not offer this yet and stays off.

## Where the code is

| File                                      | What                                         |
| ----------------------------------------- | -------------------------------------------- |
| `src/utils/choices-record.js`             | What was agreed, and what changed since      |
| `src/utils/choices-sync.js`               | The exchange and the rules, pure             |
| `src/utils/choice-kinds.js`               | Each kind: what it reads, writes and merges  |
| `src/utils/shared-places.js`              | The list of places: in, out, put together    |
| `src/store/sharedPlacesState.js`          | `shared-places-v1`                           |
| `src/hooks/useReaderContinuity.js`        | When a place is saved, shared and restored   |
| `src/store/choicesSyncState.js`           | `choices-sync-v1`, the moment, what is shown |
| `src/apis/reader-choices.js`              | The two requests                             |
| `src/components/Settings/ChoicesSync.jsx` | The switch and its line                      |
| `src/hooks/useChoicesPlace.js`            | "Kept on this device" or "on all devices"    |
| `src/components/ui/SharedChoicesWarning`  | "Your other devices change too", in dialogs  |
| `src/store/choicesSyncState.test.js`      | Who an answer belongs to                     |
| `e2e/choices-sync.spec.js`                | Two phones and one server                    |
| `e2e/support/choices-server.js`           | The server half, in memory                   |
