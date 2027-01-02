# ADR 0006: Reader choices on every device

- Status: accepted by the owner on 2027-01-01 (highlights and notes included; stored on the owner's server; off until turned on)
- Date: 2027-01-01
- Decision owners: NewsFlux maintainers; the owner chose what passes, where it lives and the privacy trade-off

## Context

The owner reads on three phones (one of them a foldable from another maker) and on the site. What they chose on one of them stays there: words and sources muted, My views, pinned sources and their colours, More and Less on Home, highlights and notes. Each of those has its own storage document, and all of them say "kept on this device". The settings backup carries some of them by hand, in one direction, and replaces instead of joining.

Miniflux has no field for any of it, and writing them into feed titles, rules or categories would break the Miniflux-authority invariant.

## Options considered

**A. The settings backup, by hand.** Exists. One direction at a time, replaces, leaves out My views and the choices of Home. Nobody does that every day.

**B. The phone makers' clouds.** iCloud and Google do not meet: the iPhones would agree with each other and never with the foldable or the site.

**C. Merge logic in the server.** The service would know each kind of choice and decide conflicts. Every new rule, and every fix of a rule, would need a server deploy by the owner, and an app and a server of different ages would disagree.

**D. A versioned store in the service that already runs, rules in the app (chosen).** The reading-signals sidecar (ADR 0002) already has the account check, the limits, the route, the backups and the owner's deploy command. It gains one more, separate, database that keeps opaque items with a revision each. What an item means, and what happens when two devices changed the same one, is decided by the app, where it can be tested and corrected without touching the server.

## Decision

Choose **D**.

### What passes

| Kind         | Key                                                                     | Value                                          |
| ------------ | ----------------------------------------------------------------------- | ---------------------------------------------- |
| `mute`       | its target: `word:<term>`, `source:<feed>`, `source-word:<feed>:<term>` | the mute, without the account scope            |
| `view`       | the view's id                                                           | the view                                       |
| `view-order` | `all`                                                                   | the ids, in order                              |
| `pin`        | the feed id                                                             | `true`                                         |
| `pin-order`  | `all`                                                                   | the pinned feed ids, in order                  |
| `tint`       | the feed id                                                             | the colour, or `off`                           |
| `home`       | `source:<feed>` or `category:<id>`                                      | `1` or `-1`                                    |
| `highlight`  | the highlight's id                                                      | the highlight with its note, without `account` |
| `place`      | `recent`                                                                | at most 20 `{entryId, scope, line, at}`        |

Where the reader stopped in a story passes since 2027-01-02. It is one item holding a short list, not an item per story: the server remembers a deleted item for 400 days and an account has 20,000 rows, so stories read and finished would fill it. `scope` is the digest of the story's body and `line` two numbers, so the item holds no text, title or address.

What does **not** pass: text size, layout, excerpt lines, bars, theme, language, hotkeys, Learn from my reading, offline copies, places in lists, video and audio positions, sign-in. Those belong to the device in hand.

### What the server keeps

A second SQLite file beside the signals one, `/data/reader-choices.sqlite3`, with its own schema version. It is separate on purpose: the counters of ADR 0002 stay free of content, and an older image of the service, which refuses a signals database newer than itself, can still be rolled back to.

- `choices_accounts`: account digest (as in ADR 0002), `epoch`, why that epoch began (`new`, `erased`, `restored`), last `rev`, `purged_rev`.
- `choices`: account digest, `kind`, `key`, `rev`, `at`, the UTC day it was stored, `value` as JSON text or null. A null is a deletion that other devices have yet to hear of.

The values are readable on the server. They hold the reader's own notes, the passages they marked with title and address of the story, the words they muted and the searches they saved. They are never logged: the log keeps route and status only, as before.

### API

`POST /v1/choices/sync`, at most 512 KiB:

```json
{
  "schema": 1,
  "epoch": null,
  "since": 0,
  "joined": false,
  "changes": [{ "kind": "pin", "key": "42", "base": 0, "at": 1798800000000, "value": true }]
}
```

- `epoch`: what the last answer said; null the first time.
- `since`: the last `cursor` received; 0 for everything.
- `joined`: false until this device has heard the last page of its first exchange. Until then it holds nothing that a forgotten deletion could contradict; an exchange cut short between two pages starts over from the first.
- `base`: the `rev` this device last saw for that item; 0 when it never saw one.
- `at`: when the reader made the change, by the device's clock, in milliseconds; the last one, when they changed the same thing twice before the device could send it. What the app itself puts together (two notes joined, an order completed) has the later time of its parts. A time ahead of the server's clock is stored as the server's.
- At most 200 changes, each item once.
- `"read_only": true` (optional, only with `changes: []`): the answer comes from a read transaction — no account is created (a missing one answers `"epoch": null`) and no row is inserted or updated; an epoch or cursor ahead of the server gets the same `409` without the `restored` rotation, and no row of a former Miniflux address is moved. A request without the field behaves exactly as before.

```json
{
  "schema": 1,
  "epoch": "3f0c…",
  "cursor": 12,
  "more": false,
  "items": [{ "kind": "pin", "key": "42", "rev": 12, "at": 1798800000000, "value": true }],
  "conflicts": [],
  "refused": []
}
```

- A change is stored only when `base` is the item's current `rev` (0 for an item the server never had; a deleted item still has its `rev`). It gets the next `rev` of the account.
- Otherwise nothing is stored for it and its current state goes in `conflicts`, in the same shape as `items`. The device decides and sends again with the new `base`.
- `items`: everything with `rev` above `since`, deletions and the changes just stored included, oldest first, at most 200 and about 512 KiB. `more` says there is another page; `cursor` is where it starts.
- `refused`: `{kind, key, reason}` with `invalid` (not a storable item) or `full` (a limit of the account). The other changes of the request are stored. Half an emoji, which a browser leaves where it cuts a text, is kept in a value and refused in a key.

Instead of 200:

- `400 invalid_choices`: the envelope itself is wrong.
- `409 erased`: the reader erased the copy from another device after this one last spoke. This device stops and says so; otherwise it would put everything back. Turning it on again, there or anywhere, is a new request by the reader: it starts with `epoch: null` and sends what that device has.
- `409 resync`: the server went back in time (a backup was restored, the volume was lost) or has forgotten deletions this device never heard of. The device joins again, from the first page, and the epoch of the answer tells it which of the two happened. Another epoch is another history: the device forgets its revisions, as on the first day, and nothing is deleted. The same epoch means that only old deletions were forgotten: what was agreed still holds, and an item the server does not name by the last page was deleted elsewhere, so it goes here too unless it was changed here since.

`POST /v1/choices/reset` deletes every item of the account and answers `{"deleted": n}`.

Limits per account: 5,000 items, 20,000 rows with the deletions, 8 MiB. Per item: kind of 1 to 32 characters (`a-z` and `-`), key of 1 to 300 characters, value of up to 64 KiB. The kinds are not listed in the server: a new kind needs no deploy.

### How a device agrees with the server

The app keeps, in `choices-sync-v1`, the account, the epoch, the cursor and, per item, the last `rev` and a fingerprint of what this device then showed. What differs from the fingerprint is a change made here; what is gone is a deletion made here. Nothing is asked of the screens that change these things, and a change made while the app had no connection is found the same way.

- **First time on a device:** it asks for everything first, joins, and only then sends. Nothing is deleted by turning it on. Where both have the same item with different values, the one changed last stays; a choice with no date of its own gives way to the server's. What the reader changes or deletes while it joins has the time of that change. The record is stored only once the exchange worked, so an attempt that failed, or that is still under way, is never taken for sharing that is on.
- **After that:** when only one side changed, that side stays, deletions too. When both changed, the later `at` stays, with three exceptions:
  - a highlight edited on one device and deleted on another stays;
  - two different notes for the same highlight are joined, one under the other (only when they would not fit together, 4,000 characters, does the later one stay alone);
  - a mute that ran out never undoes one that was renewed elsewhere.
- **The list of places** is put together instead: per story the later `at`, then the 20 newest. The device also keeps the list the server held when it last heard of it, so a story unchanged since on one side and missing from the other was finished there, and does not come back.
- **A value this version does not know**, left by a later one, stays on the server and is not shown. When the reader changes the same thing here afterwards, theirs takes its place; an earlier change stays on this device alone. Neither stops the rest.
- **Nothing from the server passes for a change made here.** What an answer is about to put in place is noted before it is, with its own time: a device that then has no room for the new record would otherwise send it back as the reader's latest wish.
- **An answer belongs to who asked.** Turning it off, erasing and signing out drop the requests on their way, and one that still arrives changes nothing, not even for the sharing turned on since. What the server had already accepted stays there.
- **Lost storage is not a deletion.** When the record of a kind is missing, unreadable or not of its shape on the device while the fingerprints say there were items, the device asks the server for them again.
- **When:** on opening, on coming back to the app or to the network, and a few seconds after a change; after a failure, again with growing pauses. It does not ask by the clock, and never while it is off.

## Answers to the questions of roadmap §6

1. **Source of truth:** each device for what its reader just did; the server for the order of the changes. Miniflux stays the authority on feeds, categories, stories, read and saved.
2. **Devices and conflicts:** above.
3. **Privacy:** off until the reader turns it on, on each device. Content does reach the owner's server, notes included, which is new: before, a highlight never left the device. It never reaches anybody else. Turning it off leaves both copies where they are. Erasing deletes the server's copy and turns the other devices off when they next speak; the service's own daily backups keep it for up to seven days more, and the screen says so.
4. **Referential identity:** account digest plus Miniflux ids, as in ADR 0002. A move of Miniflux to another address takes the choices along, when the new address has none yet. A choice about a source that no longer exists stays and has no effect, as on the device.
5. **Export:** `since: 0` returns everything; the settings backup and the highlights' Markdown export stay as they are.
6. **Partial failure:** the device goes on alone and catches up later. Reading never waits for it.
7. **Relationship to Miniflux:** none besides checking the key.

## Operations

- **Deletions** are remembered for 400 days. `purged_rev` is the newest one forgotten; a device that last spoke before it gets `409 resync`.
- **Backups:** the maintenance thread copies both databases, seven daily copies of each. What a process killed in the middle of a copy left behind goes with the next one. Erased values are overwritten in the file (`secure_delete`).
- **Restore of a backup:** every device has to join again, or one of them would miss what was written between. Each backup says of itself that it is a copy, from before it gets its name; the live database never does. When the service opens one, every account gets a new epoch (`restored`; an erased account stays erased, or a device that was away since before would bring everything back). And a device that knows a `rev` above the server's gives the same away for its account, which also covers a copy made by other means.
- **Route:** two more exact paths in the allowlist of the Reader's Caddy. Deploy order: service, Caddy, app. An app in front of an older service says that the server does not offer it yet and stays off.

## Consequences

- Choices follow the owner through every device, in both systems and on the site, at the cost of their notes and searches being readable on their server and in its backups.
- The server can also tell which stories the owner left half read, by their Miniflux number, and roughly how far.
- Pinned sources, colours and words muted everywhere have always been kept per browser, not per account. Two people who sign in on one browser already share them, and whoever turns this on sends them. The rest is kept apart by account.
- Resetting the settings or importing a backup on one device now changes the pinned sources and colours on all of them, and a backup also its muted words, highlights and notes; both questions say so.
- The roadmap constraint `NEW_PERSISTENCE=NOT_AUTHORIZED` gains a second scoped exception. ADR 0002 is unchanged: its database still holds counters only.
