import { useStore } from "@nanostores/react"
import { useMemo } from "react"

import useHomePanorama from "@/hooks/useHomePanorama"
import { catalogFeedsByIdState } from "@/store/dataState"
import { muteClockState, muteScopeState, muteState } from "@/store/muteState"
import { panoramaScopeByFeedState } from "@/store/panoramaFeedsState"
import { PANORAMA_MIN_OUTLETS, pickPanorama, pickRepresentative } from "@/utils/home-panorama"
import { partitionMutedEntries } from "@/utils/mutes"
import { storyScope } from "@/utils/panorama-scopes"
import { countOutlets } from "@/utils/story-outlets"

const outletMember = (member) => ({
  siteUrl: member.feed?.site_url,
  feedId: member.feed_id ?? member.feed?.id,
})

/**
 * The stories the Home panorama band shows, from its candidates (useHomePanorama), and their scope
 * when the reader marked folders as local, national or world.
 *
 * Mutes apply at render time, with the same mutes, clock and scope as Essentials: a story that
 * falls under three outlets because of a mute leaves, and its group is decided again by the outlets
 * that stay. A member that is a loaded entry is replaced by the live one; a member without a feed
 * gets the catalog feed. A mute can hide the representative: it is then again the newest member
 * with a headline that is not thin — no such member, no story — so the id always stays among the
 * entries.
 *
 * What is not news (`standsOut`) is no outlet telling the story: it leaves like a muted member.
 *
 * A story appears once on Home: a candidate among `shownEntries` (what Essentials shows, by id or by
 * a linked headline) is left out. `excludedEntryIds` (split members) leave their story.
 */
const useHomePanoramaStories = ({
  enabled,
  snapshotKey,
  atTop,
  liveEntryById,
  shownEntries,
  excludedEntryIds,
  standsOut,
}) => {
  const candidates = useHomePanorama({ enabled, snapshotKey, atTop })
  const catalogFeedsById = useStore(catalogFeedsByIdState)
  const scopeByFeed = useStore(panoramaScopeByFeedState)
  const mutes = useStore(muteState)
  const muteScope = useStore(muteScopeState)
  const muteClock = useStore(muteClockState)

  const visibleCandidates = useMemo(() => {
    const next = []
    for (const candidate of candidates) {
      const { visible } = partitionMutedEntries(candidate.entries, mutes, {
        now: muteClock,
        scope: muteScope,
      })
      const members = visible
        .map((row) => {
          const member = liveEntryById.get(String(row.id)) ?? row
          if (member.feed != null) {
            return member
          }
          const catalogFeed = catalogFeedsById.get(String(member.feed_id))
          return catalogFeed ? { ...member, feed: catalogFeed } : member
        })
        .filter((member) => standsOut(member))
      const outlets = members.map((member) => outletMember(member))
      const scope = scopeByFeed ? storyScope(outlets, scopeByFeed) : undefined
      const representative = pickRepresentative(members)
      if (countOutlets(outlets) < PANORAMA_MIN_OUTLETS || scope === null || !representative) {
        continue
      }
      next.push({
        ...candidate,
        id: representative.id,
        scope,
        entries: [representative, ...members.filter((member) => member !== representative)],
      })
    }
    return next
  }, [
    candidates,
    mutes,
    muteClock,
    muteScope,
    liveEntryById,
    catalogFeedsById,
    scopeByFeed,
    standsOut,
  ])

  return useMemo(
    () => pickPanorama(visibleCandidates, { shownEntries, excludedEntryIds }),
    [visibleCandidates, shownEntries, excludedEntryIds],
  )
}

export default useHomePanoramaStories
