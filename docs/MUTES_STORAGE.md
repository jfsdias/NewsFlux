# Mutes: local storage

Mutes hide a word, a phrase or a source (feed) for 1 day, 7 days (default) or until unmuted. They follow the Smart Views decision in `SMART_VIEWS_STORAGE.md`: device-local, no new server state.

- Storage: the browser-local `mutes-v1` key (`@nanostores/persistent`, `src/store/muteState.js`), a JSON array of `{ id, kind, term | feedId + scope + title, createdAt, expiresAt }` (`expiresAt: null` means until unmuted). A source mute carries the account identity key used by Smart Views and Home settings (normalised server URL and Miniflux user ID), so a feed ID from another account on this browser never matches. Words apply to every account. Not encrypted, not synchronized; last writer wins across tabs; the browser may clear it.
- Server: nothing is written. Hidden articles are never marked read and Miniflux block rules are not touched; block rules stay the permanent per-feed tool (Settings, Feeds, edit a feed).
- Filtering: client-side, at one point (`mutedProjectionState` in `src/store/contentState.js`, pure logic in `src/utils/mutes.js`), before duplicates are projected, so the list, relative actions, reader navigation and Home see the same entries. `contentState.entries` stays the canonical server page. Starred and History are never filtered. The list count subtracts only the loaded entries that are hidden; entries not loaded yet cannot be matched.
- Matching: case and accent insensitive; whole words (`ai` does not match `said`); a quoted or multi-word term matches as a phrase; applied to the title and the first 600 characters of the content, tags stripped.
- Expiry: expired mutes are ignored immediately, removed from storage when a list or Home is shown, then swept by a timer (and when the page becomes visible again).
- Backup: active mutes are exported under `data.mutes` in the settings backup (schema version unchanged; a backup without `mutes` leaves this device's mutes alone on import).
- Indicator: lists and Home show "N hidden by mutes"; it opens the mutes that hid articles, with Unmute.
