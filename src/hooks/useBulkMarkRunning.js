import { useStore } from "@nanostores/react"

import { dataState } from "@/store/dataState"
import { markAllReadOperationCoordinator } from "@/utils/mark-all-read-undo"

/**
 * Whether a bulk mark, or the Undo of one, is running in this session: another would be refused.
 * One left running by a session that ended says nothing about the next.
 */
const useBulkMarkRunning = () => {
  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  return useStore(markAllReadOperationCoordinator.busySessionState) === sessionRevision
}

export default useBulkMarkRunning
