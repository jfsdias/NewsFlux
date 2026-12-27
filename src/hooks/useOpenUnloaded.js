import { useStore } from "@nanostores/react"
import { useCallback, useEffect, useMemo, useRef } from "react"
import { useLocation, useNavigate } from "react-router"

import { getEntry } from "@/apis"
import { getDataSessionRevision } from "@/store/dataState"
import { settingsState } from "@/store/settingsState"
import prepareEntry from "@/utils/entry-presentation"
import { buildEntryDetailPath, extractBasePath, getSafeExternalUrl } from "@/utils/url"

const isModifiedActivation = (event) =>
  event.altKey || event.ctrlKey || event.metaKey || event.shiftKey

/**
 * The same activation as every other card, except that a tap on an article that is not loaded
 * fetches it first. Modified clicks and "open source on tap" keep their normal behaviour.
 *
 * @param {{ articleActivation: any, isLoaded: (entry: any) => boolean }} props
 */
const useOpenUnloaded = ({ articleActivation, isLoaded }) => {
  const { openSourceOnCardClick } = useStore(settingsState, { keys: ["openSourceOnCardClick"] })
  const location = useLocation()
  const navigate = useNavigate()
  // The base path of the router, not an href: navigate() adds the basename itself, as
  // handleEntryClick does.
  const basePath = extractBasePath(location.pathname)
  // While an unloaded article is being fetched, a second tap does nothing.
  const pendingIdRef = useRef(/** @type {string | null} */ (null))
  const mountedRef = useRef(true)
  const pathRef = useRef(location.pathname)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  useEffect(() => {
    pathRef.current = location.pathname
  }, [location.pathname])

  const openUnloaded = useCallback(
    async (entry) => {
      if (pendingIdRef.current !== null) {
        return
      }
      pendingIdRef.current = String(entry.id)
      // The tap's context: the article opens only if the reader is still exactly there when the
      // fetch answers.
      const tappedPath = location.pathname
      const tappedRevision = getDataSessionRevision()
      const stillWhereTapped = () =>
        mountedRef.current &&
        pathRef.current === tappedPath &&
        getDataSessionRevision() === tappedRevision
      try {
        const prepared = prepareEntry(await getEntry(entry.id))
        if (stillWhereTapped()) {
          articleActivation.openInReactFlux(prepared)
        }
      } catch {
        if (stillWhereTapped()) {
          // The article's own address in the app: the reader shows its own error state there.
          navigate(buildEntryDetailPath(basePath, entry.id))
        }
      } finally {
        pendingIdRef.current = null
      }
    },
    [articleActivation, basePath, location.pathname, navigate],
  )

  return useMemo(
    () => ({
      ...articleActivation,
      getPrimaryLinkProps: (entry) => {
        const props = articleActivation.getPrimaryLinkProps(entry)
        if (isLoaded(entry)) {
          return props
        }
        const opensSource = openSourceOnCardClick && getSafeExternalUrl(entry.url) !== null
        // An address not known yet is not an invalid one: the browser opens the article's own page.
        const noAddress = entry.url === undefined
        return {
          ...props,
          ...(noAddress && { onAuxClick: undefined }),
          onClick: (event) => {
            if (event.defaultPrevented) {
              return
            }
            if (!opensSource && !isModifiedActivation(event)) {
              event.preventDefault()
              void openUnloaded(entry)
            } else if (!noAddress) {
              props.onClick(event)
            }
          },
        }
      },
    }),
    [articleActivation, isLoaded, openSourceOnCardClick, openUnloaded],
  )
}

export default useOpenUnloaded
