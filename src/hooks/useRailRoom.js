import { useCallback, useState } from "react"

/**
 * The height a rail has for its buttons: that of the box it stands in, less the safe areas, which
 * the rail's CSS gives as `scroll-padding`. Read as the rail mounts, before the paint, and on every
 * change of the box's height or of the rail's. 0 without a rail. The last value is the safe area at
 * the foot, for a rail that measures itself against something else.
 *
 * @returns {[(rail: HTMLElement | null) => void, number, number]}
 */
const useRailRoom = () => {
  const [room, setRoom] = useState(0)
  const [foot, setFoot] = useState(0)

  const ref = useCallback((rail) => {
    const box = rail?.parentElement
    if (!box) {
      return
    }
    const measure = () => {
      const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(rail)
      const bottom = Number.parseFloat(scrollPaddingBottom) || 0
      setRoom(box.clientHeight - (Number.parseFloat(scrollPaddingTop) || 0) - bottom)
      setFoot(bottom)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    observer.observe(rail)
    return () => observer.disconnect()
  }, [])

  return [ref, room, foot]
}

export default useRailRoom
