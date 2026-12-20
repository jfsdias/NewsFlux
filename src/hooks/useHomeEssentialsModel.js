import { useStore } from "@nanostores/react"
import { useMemo, useState } from "react"

import useHomeLearnedAffinity from "@/hooks/useHomeLearnedAffinity"
import { settingsState } from "@/store/settingsState"
import { liveSnapshotKey, snapshotEntriesFor } from "@/utils/home-composition"
import {
  createStoryIndex,
  projectFocus,
  projectStoryGroups,
  selectBriefing,
} from "@/utils/home-editorial-intelligence"
import { buildEssentialItems } from "@/utils/home-essentials"

const sourceId = (entry) => entry.feed_id ?? entry.feed?.id
const EMPTY_PREFERENCES = { sources: {}, categories: {} }
const EMPTY_SNAPSHOT = { entries: [], now: 0, readEntryIds: new Set() }
const initialControls = (sessionKey) => ({
  sessionKey,
  feedId: "",
  categoryId: "",
  preferences: EMPTY_PREFERENCES,
  previousPreferences: null,
})

/**
 * Essentials for one Home snapshot. It ranks the entries, time and read state the snapshot
 * recorded (see createEssentialsSnapshot), so it only changes on a refresh or when the reader
 * uses Home tools; reading, load-more and the clock leave it as it is. Live entries are used to
 * drop what a mute hides, to show the current read state and to add entries loaded later to the
 * story groups (`groups`), which keep one story from repeating anywhere on Home. Home tools
 * choices last for the session: they reset when `sessionKey` changes.
 */
const useHomeEssentialsModel = ({ enabled, entries, profile, sessionKey, snapshot }) => {
  const frozen = snapshot ?? EMPTY_SNAPSHOT
  const [storedControls, setStoredControls] = useState(() => initialControls(sessionKey))
  const current =
    storedControls.sessionKey === sessionKey ? storedControls : initialControls(sessionKey)
  const updateControls = (patch) =>
    setStoredControls((previous) => ({
      ...(previous.sessionKey === sessionKey ? previous : initialControls(sessionKey)),
      ...patch,
    }))
  const {
    groupHomeStories: grouping,
    homeQuietSourceDiversity,
    removeDuplicates,
  } = useStore(settingsState, {
    keys: ["homeQuietSourceDiversity", "groupHomeStories", "removeDuplicates"],
  })
  const learnedAffinity = useHomeLearnedAffinity(enabled)
  const liveKey = useMemo(() => liveSnapshotKey(frozen, entries), [frozen, entries])
  const loaded = useMemo(() => snapshotEntriesFor(frozen, liveKey), [frozen, liveKey])
  const sources = useMemo(() => {
    const found = new Map()
    for (const entry of loaded) {
      const id = sourceId(entry)
      if (id != null && !found.has(String(id))) {
        found.set(String(id), entry.feed?.title || String(id))
      }
    }
    return [...found]
  }, [loaded])
  const categories = useMemo(() => {
    const found = new Map()
    for (const entry of loaded) {
      const category = entry.feed?.category
      if (category?.id != null && !found.has(String(category.id))) {
        found.set(String(category.id), category.title || String(category.id))
      }
    }
    return [...found]
  }, [loaded])
  const activeFeedId = sources.some(([id]) => id === current.feedId) ? current.feedId : ""
  const activeCategoryId = categories.some(([id]) => id === current.categoryId)
    ? current.categoryId
    : ""
  const focused = useMemo(() => projectFocus(loaded, activeFeedId), [loaded, activeFeedId])
  // Stories are grouped once per snapshot, mutes included (a mute only hides members). With
  // "Group stories" off only copies of one article (the duplicate setting) are grouped.
  const storyIndex = useMemo(
    () =>
      createStoryIndex(frozen.entries, {
        duplicateOption: removeDuplicates,
        headlines: grouping,
      }),
    [frozen, grouping, removeDuplicates],
  )
  // Essentials ranks the snapshot's stories; every other place on Home uses the stories of all
  // loaded entries, later ones joined to the snapshot's. Both keep their identity while only read
  // states change.
  const snapshotGroups = useMemo(() => projectStoryGroups(storyIndex, loaded), [storyIndex, loaded])
  const groups = useMemo(() => projectStoryGroups(storyIndex, entries), [storyIndex, entries])
  const { preferences } = current
  const briefing = useMemo(
    () =>
      selectBriefing(enabled, focused, {
        homeQuietSourceDiversity,
        activeFeedId,
        preferences: preferences.sources,
        categoryPreferences: preferences.categories,
        now: frozen.now,
        groups: snapshotGroups,
        profile,
        learnedAffinity,
        readEntryIds: frozen.readEntryIds,
      }),
    [
      homeQuietSourceDiversity,
      activeFeedId,
      enabled,
      focused,
      preferences,
      frozen,
      snapshotGroups,
      profile,
      learnedAffinity,
    ],
  )
  // Rank on the snapshot; show the live entry so read state and stars stay current.
  const items = useMemo(() => {
    const liveById = new Map(entries.map((entry) => [String(entry.id), entry]))
    const live = (entry) => liveById.get(String(entry.id)) ?? entry
    return buildEssentialItems(briefing.entries, groups).map((item) => ({
      ...item,
      balanceReason: briefing.reasons?.get(item.entry.id),
      entry: live(item.entry),
      others: item.others.map((other) => live(other)),
    }))
  }, [briefing, groups, entries])
  const updatePreferences = (next) =>
    updateControls({ previousPreferences: preferences, preferences: next })
  const controls = {
    activeCategoryId,
    activeFeedId,
    canUndo: current.previousPreferences !== null,
    preferences,
    reset: () => updatePreferences(EMPTY_PREFERENCES),
    setCategoryId: (categoryId) => updateControls({ categoryId }),
    setFeedId: (feedId) => updateControls({ feedId }),
    undo: () =>
      updateControls({ preferences: current.previousPreferences, previousPreferences: null }),
    updatePreferences,
  }
  // `now` is the snapshot time the selection was ranked against; read-only views built on this
  // model (the deterministic briefing) freeze their clock to it.
  return {
    categories,
    controls,
    grouping,
    groups,
    items,
    loaded,
    now: frozen.now,
    removeDuplicates,
    sources,
  }
}

export default useHomeEssentialsModel
