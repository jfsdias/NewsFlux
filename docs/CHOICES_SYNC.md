# Choices on every device

Settings › Offline & data › Your devices › "Keep my choices the same on every device". Off until the
reader turns it on, on each device. The decision, the reasons and the server's contract are in
[ADR 0006](adr/0006-reader-choices-service.md); this page is what a maintainer of the app needs.

## What passes

Muted words and sources, My views and their order, pinned sources, their order and colours, More and
Less on Home, highlights and notes. Text size, layout, excerpt lines, bars, theme, language, reading
positions, offline copies and sign-in stay with each device. The settings backup is unchanged.

The values are readable on the reader's own server, highlights and notes included.

## When

Turning it on makes the first exchange at once; if that fails, it stays off. After that the app
exchanges on opening, on coming back to it (when the last exchange is more than 30 seconds old) or to
the network, a few seconds after a change, and again with growing pauses after a failure. It does not
ask by the clock, and never while off.

## What wins

The first time a device joins, nothing is deleted: both sides are added together. Afterwards the side
that changed stays, deletions included; when both changed, the later change stays. A highlight edited
on one side survives its deletion on the other, two different notes are joined, and a mute that ran
out never undoes a renewed one. The details are in ADR 0006.

## Off, and erasing

- **Off:** nothing is sent or asked. The copies on the device and on the server stay.
- **Erase my choices from the server** (Data group; it works while sharing is off here): deletes the
  server's copy and stops sharing on this device. Every other device stops when it next speaks, says
  so, and keeps what it has. The service's daily backups hold the copy for up to seven more days.
- **Reset settings** while sharing also clears pinned sources and colours on the other devices; the
  question says so.

## Lost storage

A record that the browser cleared or damaged is not a deletion: the device asks the server for those
items again. A server that went back in time (a restored backup) makes every device join again.

## A server without it

An app in front of an older service, or of a route that does not pass the two paths, says that the
server does not offer this yet and stays off.

## Where the code is

| File                                      | What                                         |
| ----------------------------------------- | -------------------------------------------- |
| `src/utils/choices-sync.js`               | The exchange and the rules, pure             |
| `src/utils/choice-kinds.js`               | Each kind: what it reads, writes and merges  |
| `src/store/choicesSyncState.js`           | `choices-sync-v1`, the moment, what is shown |
| `src/apis/reader-choices.js`              | The two requests                             |
| `src/components/Settings/ChoicesSync.jsx` | The switch and its line                      |
| `src/hooks/useChoicesPlace.js`            | "Kept on this device" or "on all devices"    |
| `e2e/choices-sync.spec.js`                | Two phones and one server                    |
| `e2e/support/choices-server.js`           | The server half, in memory                   |
