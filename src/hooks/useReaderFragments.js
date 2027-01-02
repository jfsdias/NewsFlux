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

const showTarget = (scroller, target) => {
  scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top
}

const useReaderFragments = ({ articleRef, pending, scrollRef }) => {
  const location = useLocation()
  const navigate = useNavigate()
  // Where each step of the history left the story, by its key.
  const positions = useRef(new Map())
  const lastKey = useRef(/** @type {string | null} */ (null))

  useLayoutEffect(() => {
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
        showTarget(scroller, target)
      }
    }
  }, [articleRef, location.hash, location.key, pending, scrollRef])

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
      const target = findTarget(articleRef.current, hash)
      // A note the publisher left out: no step that Back would have to undo.
      if (!scroller || (hash !== "#" && !target)) {
        return
      }
      positions.current.set(location.key, scroller.scrollTop)
      if (hash === "#") {
        scroller.scrollTop = 0
      }
      if (hash === location.hash) {
        showTarget(scroller, target)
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
