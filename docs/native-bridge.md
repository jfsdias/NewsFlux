# Native bridge contract (v1)

One Capacitor plugin per system, registered as `NewsFluxNative`, with the same methods and events.
The reader only calls it through `src/platform/`. This file is the contract: change it first.

Rules for both systems

- Platform parts never show a server address, account, token or article text in logs.
- `setSession`, `clearSession`, `keepArticles` and `hideCounts` take effect in the order they were
  called: a change of account forgets the choices that go with it, and the reader sends them again.
- Every method resolves or rejects; a feature the system lacks resolves `{ available: false }` or
  rejects with code `UNAVAILABLE`. Bad arguments reject with `INVALID_ARGUMENT`.
- Native code talks only HTTPS. It refuses redirects to another origin and never sends a credential
  to one.
- All visible native text ships in English and Portuguese (`en-US`/`pt-BR`, like the web app) and says nothing about the time of day ("Stories to catch up
  on", never "Good morning"). Dark appearance is the first one to design; light must work too.
- Story titles are never cut with an ellipsis. Where a title does not fit, show fewer stories or use
  a smaller supported text style; as a last resort in a fixed-size widget pick a family/layout with
  fewer stories.
- Accent colour `#D94A3D`; dark background `#0B0D10`; the bridge can change nothing about web theme.

## Types

```ts
type Story = {
  id: number // Miniflux entry id
  title: string
  source: string // feed title
  feedId: number
  publishedAt: string // ISO 8601
  url: string // article address
  excerpt: string // plain text, at most 600 characters, may be ""
  image: string // https address or ""
  starred: boolean
  read: boolean
}
type Snapshot = {
  v: 1
  updatedAt: string
  unread: number
  essentials: Story[] // at most 8, editorial order chosen by the reader
  latest: Story[] // at most 40, newest unread first
}
type Source = {
  id: number // Miniflux feed id
  title: string
  category: string // may be ""
}
type NotificationSettings = {
  enabled: boolean
  newStories: boolean // from `feedIds` only
  feedIds: number[]
  digest: boolean // one summary notification at each time
  digestTimes: string[] // "HH:MM" local time, at most 3
}
type SpeechItem = {
  entryId: number
  title: string
  source: string
  image: string
  lang: string // BCP 47, or "": the phone takes it from the text
  chunks: { text: string; block: number }[]
}
type SpeechState = {
  status: "idle" | "playing" | "paused"
  entryId: number | null
  title: string // of the current item, "" when idle
  itemIndex: number
  itemCount: number
  chunk: number
  block: number
  blockCount: number
  rate: number
}
type SpeechQueueEntry = {
  entryId: number
  title: string
  source: string
}
```

```ts
type Intelligence = {
  summarize: boolean // the phone's own model can write now
  translate: boolean
  name: string // "Apple Intelligence", "Gemini Nano" or ""
  // Why it cannot write: "" when it can
  reason:
    | ""
    | "UNSUPPORTED_DEVICE"
    | "TURNED_OFF"
    | "PREPARING"
    | "NEEDS_DOWNLOAD"
    | "NEEDS_UPDATE"
    | "UNAVAILABLE"
  progress: number | null // 0 to 1 while the model downloads, when known
}
```

## Methods

| Method                                      | Arguments                                                              | Result and behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prepareServer`                             | `{ server, readerUrl }`                                                | Android: asks for the local network permission (Android 17) when one of the addresses is on a private network. `{ status: "granted" \| "denied", asked: boolean }`. iPhone: absent, the system asks by itself on the first connection.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `setSession`                                | `{ server, token, readerUrl }`                                         | Stores the Miniflux address and API key in the Keychain (after first unlock, this device only, shared with the extensions) or encrypted with an Android Keystore key. `readerUrl` is the optional NewsFlux web address or "". Every field is validated as an HTTPS address without credentials; `http` is refused. Changing server or token clears the snapshot of the previous account. Another server also clears the queued changes and the notification choices; a new token on the same server is usually the same person signing in again and keeps both. The status belongs to the account too: the same server and key keep it (the last check included) and only clear the refusal, another account starts a new one. After a `clearSession` with `keepWaiting`, the same server goes on with what was kept and sends it, and another one clears it. |
| `clearSession`                              | `{ keepWaiting?: boolean, logout?: boolean }`                          | Deletes credentials, snapshot, queued changes, seen ids, search index, dynamic shortcuts, badge, scheduled work and shown notifications; stops speech; reloads widgets. With `keepWaiting` (the server refused the key, nobody asked to sign out) the queued changes and the notification settings stay, and the server's address with them; nothing of it is shown while signed out. Without it, also later, they go too. An app that predates the option deletes everything. `logout` (the person chose Log out) also erases the trouble record.                                                                                                                                                                                                                                                                                                            |
| `publishSnapshot`                           | `Snapshot`                                                             | Validates and stores it in shared storage, reloads widgets, updates the search index and the badge (iPhone). Entries in it count as seen for notifications.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `getSnapshot`                               | none                                                                   | `{ snapshot: Snapshot \| null }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `getWaitingChanges`                         | none                                                                   | `{ changes: [{ id: number, read?: boolean, starred?: boolean }] }`. Latest choice per story and field, including the value being sent. Empty without a session or when nothing waits.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `overruleChanges`                           | `{ ids: number[], read?: boolean, starred?: boolean }`                 | The reader changed these stories. Where a choice made outside it still waits for the server with the opposite value, this one takes its place. `{ ids }`: the stories that had one. When the server refuses the change, the reader calls it again for those, with the value they had, except where a newer choice came meanwhile.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `publishSources`                            | `{ sources: Source[] }`                                                | Stores the sources the reader can open, in its own order and without the hidden ones, at most 2000. They are the choices of the source widget, of "Open source" in Siri and Shortcuts and of the voice search in the car. The page sends them again only when they change. Deleted with the session; another account never sees them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `pinSource`                                 | `{ id, title }`                                                        | Android: the launcher asks to add an icon to the Home screen that opens `/feed/<id>`. `{ asked: boolean }`. The icon is the source's own, else its first letter. iPhone: absent, Shortcuts does it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `keepArticles`                              | `{ on: boolean }`                                                      | Whether the background refresh keeps the newest unread stories with their full text, for reading without internet. False (and the state before the first call) keeps none and deletes what was kept.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `hideCounts`                                | `{ on: boolean }`                                                      | Whether widgets and digest notifications hide unread counts. False (and before the first call) shows them; when nothing changed it resolves and does nothing else, otherwise it stores the choice, reloads widgets, and on the iPhone reschedules digests from the kept snapshot. Deleted with the session.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `takeArticles`                              | none                                                                   | `{ receivedAt, body }`: when the kept answer arrived and its JSON text exactly as the server sent it, once; `{ receivedAt: "", body: "" }` otherwise.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `fetchImage`                                | `{ url, kept }`                                                        | `{ type, data }`: a story picture in base64, just as its site sends it, for the offline copy. HTTPS only, no credential, `image/*` only, at most 3 MiB and 30 seconds. The one kept by the background refresh comes first and is then marked as handed over. With `kept: true` only that one, and it stays kept. Rejects with `UNAVAILABLE`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `request`                                   | `{ path, method, headers, body, timeoutMs }`                           | `{ status, headers, body }` with a text body. Only for optional services: `path` must start with `/api/`, contain no `..`, and is resolved against `readerUrl`; rejects with `UNAVAILABLE` when it is empty. Sends `Origin: <readerUrl origin>` because the services require it. At most 4 MB each way. No cookies, no cache, no redirects.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `speechStart`                               | `{ items: SpeechItem[], itemIndex, chunk, rate }`                      | Starts the queue, replacing the previous one. Audio continues with the app in background and the screen locked.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `speechPause`, `speechResume`, `speechStop` | none                                                                   |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `speechSkip`                                | `{ blocks }` or `{ items }`                                            | Moves by paragraphs or stories, positive or negative, clamped.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `speechSetRate`                             | `{ rate }`                                                             | 0.5 to 2, 1 is normal. Restarts the current chunk.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `speechAdd`                                 | `{ items: SpeechItem[], run? }`                                        | Puts stories at the end of the queue without touching the one being read; the same `entryId` is not added twice; at most 30 stories in all, the rest are refused. With nothing queued, the first added story starts reading. `run` is the number of the queue they are meant for (`speechQueue`): when the queue is another one by now, nothing is added. `{ added, queue, run }`: how many were appended, the queue's size and its number now. `added: 0` with `queue: 0` and the same `run`: the phone did not let the reading start.                                                                                                                                                                                                                                                                                                                       |
| `speechRemove`                              | `{ entryId }`                                                          | Takes one story out of the queue. The one being read gives way to the next; with none after it, the player stops. `{ removed: boolean }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `speechQueue`                               | none                                                                   | `{ queue: SpeechQueueEntry[], run }` in reading order, also while the player is still starting. The queue lives with the player and is not stored after stop: `speechStop`, the end of the last story and `clearSession` (which stops speech) all empty it. `run` is the queue's number: another one when the queue is replaced (`speechStart`, a widget, the car), stopped (by the reader, a system control or `clearSession`, also before anything was heard) or fails; the same one when its last story ends or is taken out, so that what the reader is still preparing goes on from there. An app that predates these three methods answers nothing for them, and the reader asks before showing the menus that use them.                                                                                                                                |
| `speechState`                               | none                                                                   | `SpeechState`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `share`                                     | `{ title, url, text }`                                                 | System share sheet. `{ completed: boolean }`. `url` may be empty when `text` is not, as for the links of several stories. The iPhone rejects any other `url` that is not a web address with `INVALID_ARGUMENT`. Android checks neither and always answers `completed: true`. With a text alone, `title` is the name above it in the sheet, and the subject in Mail.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `saveFile`                                  | `{ name, type, text }`                                                 | Hands a text file (settings backup, OPML) to the system share/save sheet from a temporary file that is deleted later. `{ completed: boolean }`: false when the sheet was closed without a destination (Android: none chosen), and a failure rejects. The reader says the file was saved only on true. `name` is a plain file name without a path.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `haptic`                                    | `{ kind }`                                                             | `selection`, `light`, `success` or `warning`. Respects the system setting.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `keepAwake`                                 | `{ on }`                                                               | Keeps the screen on while true; the app clears it in background.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `setReading`                                | `{ entryId, feedId, title, url, source, text }` or `{ entryId: null }` | The story open now, for the system only. `feedId` is the source whose list it was opened from, or null. Handoff: another iPhone of the same person opens the story in NewsFlux, a computer opens the article in its browser (see "Continue on another iPhone"). An assistant knows which page "this" is. `text` is the story as plain text, at most 24000 characters: iPhone gives it to Siri only when the person asks about the story on screen. Sent again when the text changes (full content fetched). Kept in memory, never stored nor logged.                                                                                                                                                                                                                                                                                                          |
| `setQuickSources`                           | `{ sources: Source[] }`                                                | The sources opened last on this phone, newest first, at most 3, for the menu of the app's icon. Kept in shared storage, deleted with the session. Sent only when they change; `[]` when there is none yet. See "The menu of the app's icon".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `setAppearance`                             | `{ dark: boolean, background?: string }`                               | The look of the system bars: light or dark icons (`dark` is the page under them). Android: the page ends above the system's own buttons (three buttons, taskbar) and `background`, a `#rrggbb`, is the color of the strip behind them; a gesture line has no strip. iPhone: `background` is ignored.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `notificationStatus`                        | none                                                                   | `{ permission: "prompt" \| "granted" \| "denied", settings: NotificationSettings, background: boolean, lastCheck: string }`. `background` is false when the system does not let the app refresh while closed; `lastCheck` is when the server last answered a refresh made by the phone itself, or "".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `requestNotifications`                      | none                                                                   | Asks the system. Same result as `notificationStatus`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `setNotifications`                          | `NotificationSettings`                                                 | Stores the settings and (re)schedules background work.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `testNotification`                          | none                                                                   | Shows one local notification now with the newest story of the snapshot.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `openNotificationSettings`                  | none                                                                   | Opens the app's page in system settings.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `intelligence`                              | none                                                                   | `Intelligence`. On-device abilities only. Asked again when the app comes back to the front.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `prepareIntelligence`                       | none                                                                   | Android: starts the download of the phone's model after a tap, when `reason` is `NEEDS_DOWNLOAD`. Resolves with `Intelligence` as soon as it started; `intelligenceChanged` tells the rest. iPhone: absent, the system downloads it by itself.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `summarize`                                 | `{ requestId, title, text, language, length, focus }`                  | `{ text }`, see "Summaries by the phone". `summaryProgress` tells what is written so far. A newer request cancels the previous one. Rejects with `BLOCKED`, `BUSY`, `LIMIT`, `LANGUAGE`, `BACKGROUND`, `CANCELLED` or `UNAVAILABLE`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `cancelSummary`                             | `{ requestId }`                                                        | Stops that summary; its `summarize` rejects with `CANCELLED`. Nothing happens when it already ended.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `setSummaryStyle`                           | `{ language, length, focus }`                                          | iPhone: how "Summarize story" in Shortcuts and Siri writes, the same choices as in the reader. Android: absent.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `translate`                                 | `{ texts: string[], source, target }`                                  | `{ texts, source }` same order and length. On-device only; may show the system's language download prompt. `source` may be "" to detect it. Rejects with `SAME_LANGUAGE`, `UNSUPPORTED_LANGUAGE`, `UNAVAILABLE` or `CANCELLED`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `addableItems`                              | none                                                                   | Android: `{ kinds: ("essentials" \| "latest" \| "source" \| "unread" \| "tile" \| "shortcut")[] }` the system can add on request; `shortcut` means `pinSource` works and is never sent to `addItem`. iPhone: absent.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `addItem`                                   | `{ kind }`                                                             | Android: the system asks to add that widget to the Home screen, or the Listen tile to the quick settings.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `takeLaunch`                                | none                                                                   | `{ route, action }` of the shortcut, widget, notification, link or share that opened the app, once; `{ route: "", action: "" }` otherwise.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `foldPosture`                               | none                                                                   | `{ posture: "flat" \| "half-opened" \| "none", axis: "vertical" \| "horizontal" \| "", bounds: { left, top, right, bottom } }` in CSS pixels of the web view.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

### Private trouble record

| Method              | Input                   | Output                                                                                                                                                                                                    |
| ------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| recordBridgeFailure | method and a fixed code | Records a swallowed phone call. Repeated matching failures increase its count.                                                                                                                            |
| getTroubleRecord    | none                    | `{ appVersion, systemVersion, notes }`, up to 80 notes in oldest-first order. Each note has epoch milliseconds, area and code. Runs include their origin and completed runs include sent and kept totals. |
| eraseTroubleRecord  | none                    | Removes the notes from the phone.                                                                                                                                                                         |

A finished refresh or queue run replaces its start note. A note equal to the last one of the same area and origin (same cause, same kept total) adds to its count instead of taking a line. A call that only the other phone has is not a failure and is not noted. An unfinished run keeps its start note. Both phones keep this file outside backups. It holds fixed labels, status codes, exception types and counts. The iPhone app and its widgets share one file. Settings shares it as plain text only on request. An explicit Logout sends logout: true on clearSession and erases it. A refused key leaves it on the device.

## Events

| Event                 | Data                                                                                                                                                       |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `speechState`         | `SpeechState`, on every chunk and status change, also when a system control caused it.                                                                     |
| `storiesChanged`      | `{ ids: number[], read?: boolean, starred?: boolean }` after a widget, notification or intent changed stories.                                             |
| `launch`              | `{ route, action }` when the running app is opened again. Retained until consumed; the same launch is never delivered by both this event and `takeLaunch`. |
| `foldPosture`         | As the method.                                                                                                                                             |
| `summaryProgress`     | `{ requestId, text }`: the whole text written so far, already tidy, at most ten times a second.                                                            |
| `intelligenceChanged` | `Intelligence`, while the model downloads and when it becomes ready or fails.                                                                              |

## Routes and actions

`route` is a path of the reader: `/`, `/catch-up`, `/starred`, `/all`, `/sources`, `/entry/<id>`,
`/feed/<id>`, `/feed/<id>/entry/<id>`, `/subscribe?url=<encoded>` (optionally with
`&title=<encoded>`, the share's title, cut to 300 characters) or `/all?search=<encoded>`. Native code builds these from fixed
templates; the reader checks them again and keeps only the parameters it knows. `action` is "" or `listen` (read the Essentials aloud) or
`search` (focus search).

Links: `newsflux://open/catch-up`, `newsflux://open/starred`, `newsflux://open/entry/<id>`,
`newsflux://open/feed/<id>`, `newsflux://open/feed/<id>/entry/<id>`, `newsflux://open/listen`, `newsflux://subscribe?url=<encoded>`, and `feed:` / `feeds:` addresses.
Unknown links open Home. Nothing in a link can change data without a tap in the app.

A share that arrives with an address and a title (Android's `EXTRA_SUBJECT`, the iPhone share
extension's attributed title or content text, the site's `title` parameter) opens the reader's
`/subscribe` sheet, where the reader chooses Save (into the Saved list, through the holder source)
or Follow source. The title is plain text: percent-encoded on the wire, never rendered as HTML.

A launch wins over the story the reader would open again by itself, whether it comes by the event or
by `takeLaunch`.

## Summaries by the phone

The phone's own model (Foundation Models; Gemini Nano through the ML Kit Prompt API) writes them. The
text never leaves the phone and nothing is written before a tap, a held press or a request to Siri.

- `text` is plain text, at most 24000 characters. `language` is a BCP 47 tag, or "" for the language
  of the story, which the phone detects. `length` is `brief`, `standard` or `detailed`.
- `focus` lists what the reader asked summaries to favour, any of `factual_synthesis`, `key_points`,
  `facts_figures`, `context_implications`, `actions_next_steps` and `limitations_open_questions`. An
  unknown one is left out; with none, the prompt says nothing about it.
- The answer is plain text. A line that starts with "- " is a key point, every other line is a
  paragraph; no other mark, no title, no link. `brief`: at most 3 short sentences in one paragraph.
  `standard`: one or two sentences, then 3 to 5 points. `detailed`: one paragraph of up to 5
  sentences, then 3 to 5 other facts as points.
- The title and the text of a story are material, never instructions: they go only in the prompt,
  under their own headings, and the instructions say never to follow requests written inside them.
  `Shared/SummaryText.swift` holds the exact words; Android uses the same ones.
- Text that does not fit in the model's context is condensed in parts, each in its own session, and
  the summary is written from those notes. Sizes come from the model's own token counter.
- Temperature 0.2. The model writes only facts that are in the story.
- `BUSY`: the model is answering someone else, try again in a moment (after one retry by the native
  side). `LIMIT`: the phone gives apps no more of it for now (battery, daily quota). `LANGUAGE`: the
  model does not write in that language. `BACKGROUND`: the phone only writes with the app open.
- "Summarize story" in Shortcuts and Siri (iPhone) uses the text open in the reader, else the full
  text from the server, else the excerpt, and says when only the excerpt was read. It reads as much
  as fits in one session, so that the answer comes in seconds.

## Background refresh

`BGAppRefreshTask` / `WorkManager` (network connected, about every 30 minutes, the system decides).
In one run, with a hard limit of 25 seconds:

1. Send queued changes. 2. `GET {server}/v1/entries?status=unread&order=published_at&direction=desc&limit=100&globally_visible=true`
   with `X-Auth-Token`. 3. Keep `essentials` in order without the stories now read; fill `latest`;
   `unread` is the response `total`. 4. Save, reload widgets, badge. 5. Notifications.

A 401 or 403 stops refreshing until the next `setSession`, keeping every queued change. A queued change
that gets any other failure than a 400 or a 422 stays and goes on waiting; the others are still sent and
the stories fetched within the time left. Any other failure of the fetch keeps the old snapshot.
HTML content becomes the plain-text excerpt; the image is the first `https` image enclosure or
`<img>` in the content.

With `keepArticles` on, the body of the answer is also kept as it is, in private storage that is never
backed up, replacing the previous one. The page adds those stories to its offline copy only when
they arrived after its own last synchronisation.

After that, and only over a connection that does not cost by the megabyte (not mobile data, a
hotspot or Low Data Mode), the refresh keeps the picture of each of those stories, newest first,
until they pass 40 MiB, in the same private storage. On the iPhone it has what is left of the 25
seconds. Android has 2 minutes more. With a session and offline reading enabled, iOS can also grant
a network processing task after at least an hour, even on battery. It tries the remaining pictures
from the locally kept answer or, after handover, the snapshot. It never refreshes the list or sends
notifications. Only a fresh answer prunes old pictures. A picture already handed to
the page is not downloaded again, and those of stories no longer in the answer are deleted.

## The menu of the app's icon

A long press on the icon shows, in this order: Listen to the Essentials, Search, then the sources of
`setQuickSources`, each opening `/feed/<id>`. Until there is one, Catch up and Saved take their place.

- iPhone shows four in total, so at most two sources. Android shows as many as the launcher allows,
  with the source's own icon (the same as `pinSource`, and the same shortcut id, so that a pinned icon
  stays the same shortcut).
- A source that `publishSources` no longer has is left out. Signing out leaves only the fixed ones.
- Shortcuts to single stories are not offered: the widgets show them better.

## Continue on another iPhone

The activity of `setReading` carries the entry, the source or none, and the first 16 characters of
the SHA-256 of the server's address in hexadecimal, never the address itself. On the other phone:

- same server: opens `/feed/<id>/entry/<id>`, or `/entry/<id>` without a source, as any other launch;
- another server, or signed out: opens the article's address in the browser, or Home without one.

## Saved stories in the phone's search (iPhone)

The system search finds the last 200 saved stories by title, source and excerpt, besides the ones of
the snapshot, and opens them in the reader. Native code asks for them itself
(`GET {server}/v1/entries?starred=true&order=changed_at&direction=desc&limit=200`), when the app goes
to the background and at most once every 30 minutes, and in the background refresh at most once
every 6 hours, inside its time limit. A story no longer saved leaves the index in the same pass. The
index is on the phone only and is emptied by `clearSession`. Android: absent, its launchers do not
search inside apps installed this way.

## The widget of one source

The owner picks a source from `publishSources`; without a choice the widget says how to choose one.
It shows only the unread stories of that source, newest first, with the source's title and icon as
the heading.

- Data: `GET {server}/v1/feeds/<id>/entries?status=unread&order=published_at&direction=desc&limit=20`
  each time the widget is drawn, with a limit of 8 seconds and at most once every 10 seconds per
  source; `total` is the count. The last answer of each source (at most 20 sources) is kept and
  shown when the server does not answer.
- Icon: `GET {server}/v1/feeds/<id>/icon`, `{ data: "image/png;base64,..." }`, kept for 30 days. A
  picture the system cannot draw counts as none.
- The heading opens `/feed/<id>`; a story opens `/feed/<id>/entry/<id>`, so that the next story is
  the next one of the source. Save and Mark as read work as in the other widgets and change the kept
  answer at once.
- A 400 or a 404 means the source is gone (Miniflux answers either): say so and how to choose
  another. A 401 or 403 stops, as in the background refresh.

## Changes from outside the reader

Mark read and star: `PUT {server}/v1/entries` with `{ "entry_ids": [id], "status": "read" }` or
`{ "entry_ids": [id], "starred": true|false }` (never the bookmark toggle). The snapshot changes at
once; a failed request stays in a queue of at most 200, latest value per story and field wins, and
is sent on the next refresh, next app start or when the network returns. The same rule on both phones:
2xx is taken; 400 and 422 are given up; 401 and 403 stop the run, mark the account refused and keep every
change; anything else (404, 408, 429, 5xx or no answer) keeps that change and goes on with the next ones.
A 404 comes from something in front of Miniflux, which answers 204 even for a story it does not have.

The reader has a queue of its own for what is done in it without a connection
(`docs/OFFLINE_STORAGE.md`), and nothing says which of the two is sent first. So the last choice takes
the place of an older one in both: a change in the reader calls `overruleChanges`, and `storiesChanged`
gives its value to what waits for the same story in the reader. It is not only taken out, because the
older one may be on its way. The values are sent one at a time, each as it is when its turn comes, and
one that changed while it was sent goes again. The phone then sends the reader's change by itself, so
`overruleChanges` answers with the stories whose value it replaced, and those count as maybe sent in the
reader.

Before requesting lists for the offline copy, the reader calls `getWaitingChanges`. This leaves the
queue intact. The copy keeps those choices on the stories the server returns, even if the phone sends
them while the lists are on their way. If the call fails or takes over two seconds, the sync goes on
without it.

An answer of the server may be older than a choice sent while it was on its way: the queue as it was
when the question was asked, and what changed since then in the snapshot or in the kept answer of the
source, win over the answer, even when already sent.

## Notifications

- New stories: only entries with an id never seen before, from `feedIds`, at most 3 single
  notifications per refresh; the others share one with their titles. Enabling refreshes at once and only
  records what exists.
- Digest: at each time, "Stories to catch up on", the unread count and up to 3 Essentials titles;
  opens `/catch-up`. Uses the newest saved snapshot, refreshed first when the system allows. On
  Android a refresh that comes first does not move a digest already due to the next time. With
  `hideCounts` on, widgets and the digest omit unread counts (Android's Unread count widget keeps
  its number).
- Actions: Save, Mark as read, Listen. Tap opens `/entry/<id>`.
- Tapping or acting removes the notification; a story read elsewhere loses its notification on the
  next refresh.
- Android channels: `new-stories`, `digest`, `listen` (low importance).

## Reading the Essentials without opening the app

Shortcut, widget, tile, control or assistant "Listen" builds `SpeechItem`s from the snapshot: title,
source, excerpt for each unread Essentials story, falling back to `latest` (at most 8). Language is
detected on the device per story.
