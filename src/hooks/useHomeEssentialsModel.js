import { Message } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useEffect, useMemo, useState } from "react"

import useHomeLearnedAffinity from "@/hooks/useHomeLearnedAffinity"
import { polyglotState } from "@/hooks/useLanguage"
import {
  homeCoverageExcludedEntryIds,
  homeCoverageSplitState,
  resetHomeCoverageSplits,
} from "@/store/homeCoverageSplitState"
import {
  currentHomePreferencesState,
  saveCurrentHomePreferences,
} from "@/store/homePreferencesState"
import { settingsState } from "@/store/settingsState"
import { liveSnapshotKey, snapshotEntriesFor } from "@/utils/home-composition"
import { splitHomeCoverage } from "@/utils/home-coverage"
import {
  createStoryIndex,
  projectFocus,
  projectStoryGroups,
  selectBriefing,
} from "@/utils/home-editorial-intelligence"
import { buildEssentialItems } from "@/utils/home-essentials"
import {
  EMPTY_HOME_PREFERENCES,
  hasHomePreferences,
  withHomePreference,
} from "@/utils/home-preferences"

const sourceId = (entry) => entry.feed_id ?? entry.feed?.id
const EMPTY_SNAPSHOT = { entries: [], now: 0, readEntryIds: new Set() }
const initialControls = (sessionKey) => ({
  sessionKey,
  feedId: "",
  // The source and the category picked to say more or less about.
  picked: { sources: "", categories: "" },
  previousPreferences: null,
})

/**
 * Essentials for one edition of Home. It ranks the entries, time and read state its snapshot
 * recorded (see createEssentialsSnapshot), so it only changes with the edition or when the reader
 * uses Home tools; reading, load-more and the clock leave it as it is. Live entries are used to
 * drop what a mute hides, to show the current read state and to add entries loaded later to the
 * story groups (`groups`), which keep one story from repeating anywhere on Home. More and Less are
 * kept on this device for the account (home-preferences.js); the focus on one source, what the
 * pickers show and Undo last for the session and reset when `sessionKey` changes.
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
    homeLearnedWeight,
    homeQuietSourceDiversity,
    removeDuplicates,
  } = useStore(settingsState, {
    keys: ["homeLearnedWeight", "homeQuietSourceDiversity", "groupHomeStories", "removeDuplicates"],
  })
  // Session-only "Show separately" splits. They apply here, before anything reads the groups, so
  // Essentials and every other Home section compose the same projection. The splits belong to the
  // snapshot they were made on and are dropped when the snapshot refreshes.
  const splitState = useStore(homeCoverageSplitState)
  const excludedEntryIds = homeCoverageExcludedEntryIds(sessionKey, splitState)
  useEffect(() => {
    resetHomeCoverageSplits(sessionKey)
  }, [sessionKey])
  const learnedAffinity = useHomeLearnedAffinity(enabled && homeLearnedWeight)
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
  const picked = {
    sources: sources.some(([id]) => id === current.picked.sources) ? current.picked.sources : "",
    categories: categories.some(([id]) => id === current.picked.categories)
      ? current.picked.categories
      : "",
  }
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
  // The session's splits reproject the groups before Essentials and the Home composition read
  // them: a split entry leaves its story and stands as its own single-entry story right after the
  // group it left, so no section can show it twice or hide it again.
  const coverageGroups = useMemo(
    () => splitHomeCoverage(groups, excludedEntryIds, { duplicateOption: removeDuplicates }),
    [groups, excludedEntryIds, removeDuplicates],
  )
  const preferences = useStore(currentHomePreferencesState)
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
    return buildEssentialItems(briefing.entries, coverageGroups).map((item) => ({
      ...item,
      balanceReason: briefing.reasons?.get(item.entry.id),
      lifted: briefing.lifted?.has(item.entry.id),
      entry: live(item.entry),
      others: item.others.map((other) => live(other)),
    }))
  }, [briefing, coverageGroups, entries])
  const { polyglot } = useStore(polyglotState)
  const savePreferences = (next, previousPreferences) => {
    if (saveCurrentHomePreferences(next)) {
      updateControls({ previousPreferences })
    } else {
      Message.error(polyglot.t("home_intelligence.save_error"))
    }
  }
  const controls = {
    activeFeedId,
    canReset: hasHomePreferences(preferences),
    canUndo: current.previousPreferences !== null,
    pick: (kind, id) => updateControls({ picked: { ...picked, [kind]: id } }),
    picked,
    preferences,
    reset: () => savePreferences(EMPTY_HOME_PREFERENCES, preferences),
    setFeedId: (feedId) => updateControls({ feedId }),
    setPreference: (kind, id, value) =>
      savePreferences(withHomePreference(preferences, kind, id, value), preferences),
    undo: () => savePreferences(current.previousPreferences, null),
  }
  // `now` is the snapshot time the selection was ranked against; read-only views built on this
  // model (the deterministic briefing) freeze their clock to it.
  return {
    categories,
    controls,
    excludedEntryIds,
    grouping,
    groups: coverageGroups,
    items,
    loaded,
    now: frozen.now,
    removeDuplicates,
    sources,
  }
}

export default useHomeEssentialsModel
