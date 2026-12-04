import { useEffect, useRef } from "react"

import equalHomeReaderProjection from "@/utils/home-reader-projection-equality"

const useHomeReaderProjectionPublisher = (projection, callback) => {
  const publishedRef = useRef(null)
  useEffect(() => {
    if (!callback) {
      publishedRef.current = null
      return
    }
    const published = publishedRef.current
    if (
      published?.callback === callback &&
      equalHomeReaderProjection(published.projection, projection)
    ) {
      return
    }
    publishedRef.current = { callback, projection }
    callback(projection)
  }, [callback, projection])
}

export default useHomeReaderProjectionPublisher
