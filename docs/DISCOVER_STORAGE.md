# Discover: local storage

Discover (ADR 0004) keeps its choices on the device, like mutes (`MUTES_STORAGE.md`). Nothing about Discover is written to Miniflux except an explicit Follow, which is the same `POST /v1/feeds` that Add Feed makes.

- Storage: the browser-local `settings` key (`src/store/settingsState.js`), with these keys declared in `src/utils/settings-schema.js`: `discoverEnabled`, `discoverRegions`, `discoverWorldEditions`, `discoverTopics`, `discoverBlockedSources`, `discoverFollowCategoryId`, `discoverAutoRefresh`, `discoverRefreshMinutes`. Not encrypted, not synchronized; the browser may clear it.
- Blocked sources: `discoverBlockedSources` is a list of `{ host, name }`, one entry per normalised host (lowercase, no `www.`), newest last, at most 200 (the oldest are dropped first). Blocking and unblocking are pure helpers in `src/utils/discover.js`; unblocking is in Settings, Discover. A blocked source's headlines are hidden in the client; nothing is sent anywhere.
- Backup: these keys are part of the settings backup, because the backup is the sanitised settings object. Importing a backup runs the same sanitisers, so malformed entries are dropped.
- Follow remembers the last folder in `discoverFollowCategoryId` (a Miniflux category id). It is preselected only while that folder still exists; otherwise the first folder is.
- Followed sources: derived on every render from the feeds already loaded (`site_url`, `feed_url` and the `url=` / `home_page=` parameters of RSS-Bridge-style feed URLs); nothing is stored.
- Auto refresh: off by default. When on, the headlines reload every `discoverRefreshMinutes` (30, 60 or 120) only while the page is visible; a page shown again after a longer wait refreshes at once. Nothing runs in the background.
