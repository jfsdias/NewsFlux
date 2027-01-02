import { Button, Notification } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useEffect, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router"

import { saveSharedLink } from "@/apis"
import HomeSheet from "@/components/Home/HomeSheet"
import useAppData from "@/hooks/useAppData"
import { polyglotState } from "@/hooks/useLanguage"
import useModalToggle, { setSharedFeedUrl, setSharedLink } from "@/hooks/useModalToggle"
import { sharedLinkHost, sharedTitleText } from "@/utils/saved-links"

import "./SharedLinkSheet.css"

// What a share left on /subscribe: the page's title when it gave one, its host, and two actions of
// the same weight — Save (into the Saved list, with its text) and Follow source (today's path).
const OUTCOME_MESSAGE_KEYS = {
  saved: "subscribe.saved",
  "saved-without-text": "subscribe.saved_without_text",
  "already-saved": "subscribe.already_saved",
}

const SharedLinkSheet = () => {
  const { polyglot } = useStore(polyglotState)
  const { sharedLink } = useModalToggle()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { refreshFeedData } =
    /** @type {{ refreshFeedData: (options?: { force?: boolean }) => Promise<unknown> }} */ (
      useAppData()
    )
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState(/** @type {null | "failed" | "removed"} */ (null))
  // The sheet belongs to Home: leaving Home closes it, as the other layers do. The redirect that
  // brings the share here lands on Home in the same turn, so it never counts as leaving.
  const previousPathnameRef = useRef(pathname)
  useEffect(() => {
    if (previousPathnameRef.current === "/" && pathname !== "/" && sharedLink) {
      setSharedLink(null)
    }
    previousPathnameRef.current = pathname
  }, [pathname, sharedLink])

  if (!sharedLink || pathname !== "/") {
    return null
  }
  const { url, title } = sharedLink
  const pageTitle = sharedTitleText(title)
  const host = sharedLinkHost(url)

  const close = () => {
    setSharedLink(null)
    setFailure(null)
  }

  // Today's path, unchanged: the Add source dialog opens with the address filled.
  const followSource = () => {
    setSharedLink(null)
    setSharedFeedUrl(url)
  }

  const save = async () => {
    setSaving(true)
    setFailure(null)
    try {
      const result = await saveSharedLink({ url, title })
      if (result.outcome === "removed") {
        // The server does not take this page again: the sheet stays and says so in place.
        setFailure("removed")
        return
      }
      // The offline copy, the counts and the lists learn of the new story by their own refresh,
      // which nobody waits for: the page is saved already.
      refreshFeedData({ force: true }).catch(() => null)
      setSharedLink(null)
      Notification.success({
        id: "shared-link-saved",
        title: polyglot.t(OUTCOME_MESSAGE_KEYS[result.outcome]),
        content: url,
        duration: 8000,
        btn: (
          <Button
            size="small"
            type="primary"
            onClick={() => {
              // The message is passing: it does not follow the reader into the story.
              Notification.remove("shared-link-saved")
              navigate(`/starred/entry/${result.entryId}`)
            }}
          >
            {polyglot.t("subscribe.open")}
          </Button>
        ),
      })
    } catch {
      // No connection or refused: the sheet stays, keeps the address and says what happened.
      setFailure("failed")
    } finally {
      setSaving(false)
    }
  }

  return (
    <HomeSheet
      visible
      fallbackFocusSelector=".sidebar-section-action, .home-tools-trigger"
      title={polyglot.t("subscribe.sheet_title")}
      onClose={close}
    >
      {/* The focus starts on the page, not on a button: the two actions weigh the same. */}
      <div data-autofocus className="shared-link-page" tabIndex={-1}>
        {pageTitle && <h3 className="shared-link-title">{pageTitle}</h3>}
        <p className="shared-link-host">{host}</p>
        <p className="shared-link-url">{url}</p>
      </div>
      <div className="shared-link-actions">
        <Button
          className="shared-link-save"
          disabled={saving}
          loading={saving}
          type="secondary"
          onClick={save}
        >
          {saving ? polyglot.t("subscribe.saving") : polyglot.t("subscribe.save")}
        </Button>
        <Button disabled={saving} type="secondary" onClick={followSource}>
          {polyglot.t("subscribe.follow_source")}
        </Button>
      </div>
      {failure && (
        <div className="shared-link-error" role="alert">
          <p>
            {polyglot.t(failure === "removed" ? "subscribe.removed_before" : "subscribe.failed")}
          </p>
          {failure === "failed" && (
            <Button size="small" type="secondary" onClick={save}>
              {polyglot.t("subscribe.try_again")}
            </Button>
          )}
        </div>
      )}
    </HomeSheet>
  )
}

export default SharedLinkSheet
