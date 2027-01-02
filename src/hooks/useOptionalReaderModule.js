import { useCallback, useEffect, useState } from "react"

import scheduleWhenIdle from "@/utils/idle-callback"
import { loadOptionalReaderModule } from "@/platform/optional-reader-module"

/**
 * @template T
 * @param {string} feature
 * @param {() => Promise<T>} load
 * @param {boolean} enabled
 * @param {boolean} [idle]
 */
const useOptionalReaderModule = (feature, load, enabled, idle = false) => {
  const [attempts, setAttempts] = useState(0)
  const [result, setResult] = useState(/** @type {{ module?: T, error?: unknown } | null} */ (null))
  const retry = useCallback(() => {
    setResult(null)
    setAttempts((count) => count + 1)
  }, [])

  useEffect(() => {
    if (!enabled || result) {
      return
    }
    let cancelled = false
    const start = () => {
      void loadOptionalReaderModule(feature, load).then(
        (module) => {
          if (!cancelled) {
            setResult({ module })
          }
          return module
        },
        (error) => {
          if (!cancelled) {
            setResult({ error })
          }
        },
      )
    }
    const cancelIdle = idle ? scheduleWhenIdle(start) : null
    if (!idle) {
      start()
    }
    return () => {
      cancelled = true
      cancelIdle?.()
    }
  }, [attempts, enabled, feature, idle, load, result])

  return { module: result?.module, error: result?.error, retry }
}

export default useOptionalReaderModule
