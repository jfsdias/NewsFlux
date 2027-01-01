# Home preferences: local storage

"More" and "Less" from a source or a category, in Home tools, stay on the device until the reader changes them (NF-0501, owner's decision of 2026-12-24). Before, they were cleared on leaving Home.

## What is kept

The browser-local store `home-preferences-v1` holds, per account, the id of each source or category with a choice and its direction (1 for more, -1 for less). The account is the server URL and Miniflux user ID already used by the homepage setting, Smart Views and mutes, so the choices of one account never reach another. Besides that key, no name, headline or credential is written. Anything unreadable is dropped on reading.

Nothing is sent to Miniflux. Unless the reader turns on [choices on every device](CHOICES_SYNC.md), nothing is sent to the services of the app either, and each device has its own. The choices are not part of the settings backup, because an id means something only in the account it came from.

## How long

There is no expiry. A choice leaves when the reader clears it, presses the pressed button again, or uses "Reset preferences"; the browser may also clear its own storage. "Undo last change" covers the last change of the session. Signing out keeps them on this browser for that account, as with Smart Views; what the app knows about the reading itself (positions, unsent reading signals) is still removed. "Reset settings" does not touch them.

A choice about a source or category that no longer exists has no effect and is not listed.

## What they do

They order Essentials and nothing else: All, Today, Saved, source lists, subscriptions and read state stay as they are. In the score of a story (`home-story-score.js`) a choice weighs 3 and every other part at most 1.2, so what the reader asked for counts more than what is inferred: the sources they save stories from (the V1 affinity, weight 1) and learning from reading (0.7, opt-in). A source and its category add up, within the same limit: more of a source and less of its category leave that source as if nothing had been asked.

Every kept choice is listed under "Saved choices" with its own button to clear it, whether or not the source has a story loaded: a choice made weeks ago must not work out of sight. "Focus on source" is a filter, not a preference: it shows one source and lasts until the reader leaves Home. The two used to share one picker, so asking for more of a source also hid all the others.

## Limits

Two open tabs follow the last one that wrote. When the browser refuses to write (storage full), the choice is not applied and the app says so.
