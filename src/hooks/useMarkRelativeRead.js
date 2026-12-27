import { useCallback } from "react"

import useMarkIdsRead from "@/hooks/useMarkIdsRead"
import { visibleEntriesState } from "@/store/feedTriageState"
import { getRelativeUnreadTargetIds } from "@/utils/relative-read-targets"

// BULK-03A: marks the loaded, unread entries strictly above/below an anchor as read.
const useMarkRelativeRead = () => {
  const markIdsRead = useMarkIdsRead()

  return useCallback(
    (anchorId, direction) =>
      markIdsRead(
        getRelativeUnreadTargetIds(visibleEntriesState.get(), anchorId, direction),
        direction,
      ),
    [markIdsRead],
  )
}

export default useMarkRelativeRead
