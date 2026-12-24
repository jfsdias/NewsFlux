# Offline reading storage

Since 2026-12-07 (#369), NewsFlux keeps a copy of some articles on the device so they can be read without a connection. Miniflux stays the source of truth: the copy is replaced from the server at every sync, and what the reader does offline waits in a queue until the server has it. The phone apps use the same code. It is on by default with 100 articles (owner, 2026-12-20); **Settings › Offline & data › Downloaded articles** offers Off, 50, 100, 200 and 500.

## What is kept, and where

One copy per browser, in the IndexedDB database `newsflux-offline` (version 1) and one Cache Storage cache:

| Store                              | Holds                                                                                                                                                                                                                    |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `entries`                          | The newest unread articles and, separately, the latest saved ones, up to the chosen number of each, as Miniflux answers them, full text included. An article whose text is longer than 1,048,576 characters is left out. |
| `meta`                             | Who the copy belongs to, when it was last synced, the Miniflux version, and the last answers for feeds, categories, unread counters, the account and its integrations, so the app can start and show sources.            |
| `actions`                          | Read, unread and saved changes not yet sent: one record per article, with the wanted value, the previous one, the one in the copy, whether it was sent, and when the server last changed the article.                    |
| `images`                           | The address, size and owners of each image in the cache.                                                                                                                                                                 |
| Cache `newsflux-offline-images-v1` | The images: at most 6 per article, 3 MiB each and 400 new ones per sync. In total 80 MiB, less when the browser has little room and 40 MiB when it does not say. Only images the page may read (CORS) are kept.          |

Outside the copy, `localStorage` has `nf-offline-waiting-v1` while changes wait to be sent (`waiting-hint.js`). It holds a "1" and nothing about the articles or the account: it only tells the app, when it opens, to look at the queue first.

`src/utils/offline/database.js` opens the stores, `runtime.js` holds the rules, `image-cache.js` the images and `entry-query.js` answers lists, filters and search from the copy. `src/utils/offline-reading.js` is the only way in for the rest of the app.

## Privacy

- The copy belongs to one sign-in: server, key, user name and password, stored only as a SHA-256 digest. Every read and write checks it, and another sign-in erases the copy first.
- Signing out erases it, and so does a server that no longer accepts the key. Changes still waiting are lost in both cases.
- Miniflux answers each feed with its user name, password, cookie, proxy, webhook, Apprise and ntfy details. The app does not use them and the copy leaves them out (`private-fields.js`). Copies made before 2026-12-23 lose them at the next sync. Feed addresses are kept, and a private feed may have a key, or a user name and password, in its address.
- Nothing is encrypted. Whoever can open this browser's storage can also reach the sign-in kept next to it.

## When it changes

- **When the server counts as away:** a request that fails without an answer says so at once. One that is left unanswered for 4 seconds makes the app ask the server for its version, once for all that wait; with no answer in 3 seconds, the copy takes over (`src/utils/offline/server-silence.js`). While the server gives signs of life, a slow answer is waited for and the copy stays out of it (OFFLINE-WEAK-3). Once the server counts as away, each list or article gets 1 second before the copy does. An answer that comes after all brings the screen back (OFFLINE-WEAK-2), and for 10 minutes the app waits 8 and 5 seconds instead, so that a slow connection does not move the screen back and forth.
- **Asking again:** while something on the screen or on the device waits for the server, and the app is in front, it asks again after 20 seconds, then 40, up to about 5 minutes, as well as on returning to the app and when the browser reports a connection. Once the server answers, the waiting changes go first, then the screen is refreshed, then the copy.
- **Sync:** when the app is idle after opening, on returning to it 15 minutes or more after the last sync, on reconnecting and with **Sync now**. Waiting changes are sent first; if they cannot be, nothing is replaced. Articles that left the server's lists leave the copy. While the lists are on their way the copy can be read and changes can be saved; a change saved then in the same tab ends that sync, because those lists do not have it, and the next one sends it first (OFFLINE-REOPEN-5).
- **Images:** each has 30 seconds to arrive. With the server away, the ones still missing wait for the next sync.
- **Changes made offline:** they show at once and adjust the unread counters. With the server away they go straight to the device, and the server is asked again. With the server there, a change is sent, and goes to the device when the server is found to be away, about 7 seconds later (13 on a slow connection), or when the app leaves the screen before the answer, as it may be closed there (OFFLINE-WEAK-1). While others wait there, it is on the device before it is sent, and ends their sending if that is on its way: they go right after it (OFFLINE-WEAK-4). A request left unanswered is ended, and a change that comes late to the device never replaces a later one there. Going back to the earlier value is sent as well once the first change was sent, answered or not. On sending, a change the server already has is dropped. If another device changed the article since the copy was made, the server wins. Miniflux keeps one time per article, whoever changed it, so once the app itself sent a change of that article, answered or not, that time says nothing about others: until the next sync, what is done to it here is always sent (OFFLINE-REOPEN-6). One exception, in the phone apps: a story that reached the phone while the app was closed, was read with the server, and joined the copy only after the app was closed once more. Of the ones that waited, a refused change is dropped; no connection, a rate limit or a server error keeps it for later. A change that gets an error when it is made is not kept: the reader is told, and the screen and the copy go back.
- **Changes made with the server there:** the copy takes them too, so that an article read before the connection went does not look unread in it. Its unread counters follow for the articles it holds. Those it does not hold, and those read while a sync is on its way, are counted right at the next sync.
- **Opening without an answer:** the check of the server on opening gets 5 seconds; then the app opens on the copy (OFFLINE-WEAK-1). Without a copy it goes on waiting.
- **Opening the app again:** changes that an earlier visit left waiting are sent before the first lists and counts are asked for, so these already have them. A server that takes more than 3 seconds does not hold the opening: the lists show the waiting changes on top of its answer, and the screen is refreshed once they are sent (OFFLINE-REOPEN-1 to -4).
- **What needs the server:** bulk actions such as marking everything as read, because the copy is only a part of what the server holds.
- **Turning it off:** waiting changes are sent, those of another open tab included, and then the copy goes, with anything an interrupted sync left behind. Without the server the copy stays until they can be sent, on a later visit if need be, and the offline notice keeps counting them (OFFLINE-OFF-1). A change that only gets server errors holds the copy, until the server takes it, the sign-in ends or **Remove offline articles** erases it.
- **Remove offline articles**, on the same page, erases the copy at once, waiting changes included, and its confirmation says so.

The installed app asks the browser to keep the storage. Without that permission the browser may erase the copy when space runs low; Settings says which case applies. Losing it costs only the changes that were still waiting.

## Changing the format

Raise `OFFLINE_DATABASE_VERSION` when a store is added or changes shape. An older tab closes its connection when a newer build upgrades the database. A new kind of data about the reader belongs in this document before it is stored.
