import { useEffect, useRef } from "react"

import equalHomeReaderProjection from "@/utils/home-reader-projection-equality"

/**
 * @param {Object | null} projection
 * @param {((projection: Object | null) => void) | null | undefined} callback
 */
const useHomeReaderProjectionPublisher = (projection, callback) => {
  const publishedRef = useRef(
    /** @type {{ callback: unknown, projection: Object | null } | null} */ (null),
  )
  useEffect(() => {
    if (!callback) {
      publishedRef.current = null
      return
    }
    const published = publishedRef.current
    if (
      published?.callback === callback &&
      // A truthy callback equal to `published?.callback` implies published exists.
      equalHomeReaderProjection(
        /** @type {{ projection: Object | null }} */ (published).projection,
        projection,
      )
    ) {
      return
    }
    publishedRef.current = { callback, projection }
    callback(projection)
  }, [callback, projection])
}

export default useHomeReaderProjectionPublisher
