import { useCallback, useLayoutEffect, useRef } from "react"
import { useLocation, useNavigate } from "react-router"

const findTarget = (article, hash) => {
  let id = hash.slice(1)
  try {
    id = decodeURIComponent(id)
  } catch {
    // A publisher may have used a bare percent sign in an ID.
  }
  if (!id) {
    return null
  }
  return article?.querySelector(`#${CSS.escape(id)}, a[name="${CSS.escape(id)}"]`)
}

const useReaderFragments = ({ articleRef, pending, scrollRef }) => {
  const location = useLocation()
  const navigate = useNavigate()
  const positions = useRef(new Map())
  const lastPath = useRef(/** @type {string | null} */ (null))
  const lastKey = useRef(/** @type {string | null} */ (null))

  useLayoutEffect(() => {
    if (lastPath.current !== location.pathname) {
      positions.current.clear()
      lastPath.current = location.pathname
      lastKey.current = null
    }
    const scroller = scrollRef.current?.getScrollElement()
    if (pending || !scroller || lastKey.current === location.key) {
      return
    }
    lastKey.current = location.key

    const top = positions.current.get(location.key)
    if (top !== undefined) {
      scroller.scrollTop = top
    } else if (location.hash) {
      const target = findTarget(articleRef.current, location.hash)
      if (target) {
        scroller.scrollTop +=
          target.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      }
    }
  }, [articleRef, location.hash, location.key, location.pathname, pending, scrollRef])

  return useCallback(
    (event) => {
      const hash = event.target.closest?.('a[href^="#"]')?.getAttribute("href")
      if (
        !hash ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      ) {
        return
      }
      event.preventDefault()
      const scroller = scrollRef.current?.getScrollElement()
      if (!scroller) {
        return
      }
      positions.current.set(location.key, scroller.scrollTop)
      if (hash === "#") {
        scroller.scrollTop = 0
      }
      if (hash === location.hash) {
        const target = findTarget(articleRef.current, hash)
        if (target) {
          scroller.scrollTop +=
            target.getBoundingClientRect().top - scroller.getBoundingClientRect().top
        }
        return
      }
      navigate(
        { pathname: location.pathname, search: location.search, hash },
        {
          state: {
            ...location.state,
            readerVisitKey: location.state?.readerVisitKey ?? location.key,
          },
        },
      )
    },
    [articleRef, location, navigate, scrollRef],
  )
}

export default useReaderFragments
