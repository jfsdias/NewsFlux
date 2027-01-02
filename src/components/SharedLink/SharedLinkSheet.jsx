import { Button, Notification } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useEffect, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router"

import { saveSharedLink } from "@/apis"
import HomeSheet from "@/components/Home/HomeSheet"
import useAppData from "@/hooks/useAppData"
import { polyglotState } from "@/hooks/useLanguage"
import useModalToggle, {
  closeSharedLink,
  getSharedLink,
  setSharedFeedUrl,
} from "@/hooks/useModalToggle"
import { authState } from "@/store/authState"
import { getAuthSessionKey } from "@/utils/auth"
import { sharedLinkHost, sharedTitleText } from "@/utils/saved-links"

import "./SharedLinkSheet.css"

const OUTCOME_MESSAGE_KEYS = {
  saved: "subscribe.saved",
  "saved-without-text": "subscribe.saved_without_text",
  "already-saved": "subscribe.already_saved",
}
const FAILURE_MESSAGE_KEYS = {
  failed: "subscribe.failed",
  removed: "subscribe.removed_before",
}

/**
 * What a share left on /subscribe: the page's title when it gave one, its host, and two actions of
 * the same weight — Save (into the Saved list, with its text) and Follow source (today's path).
 */
const SharedLinkSheet = () => {
  const { polyglot } = useStore(polyglotState)
  const { sharedLink } = useModalToggle()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { refreshFeedData } =
    /** @type {{ refreshFeedData: (options?: { force?: boolean }) => Promise<unknown> }} */ (
      useAppData()
    )
  // The page of the sheet, which stays on it while the sheet closes.
  const [link, setLink] = useState(sharedLink)
  if (sharedLink && sharedLink !== link) {
    setLink(sharedLink)
  }
  // A save counts for its own page only: another share may arrive while it runs.
  const [attempt, setAttempt] = useState({ link: null, status: "" })
  // The sheet belongs to Home: leaving Home closes it, as the other layers do. The redirect that
  // brings the share here lands on Home in the same turn, so it never counts as leaving.
  const previousPathnameRef = useRef(pathname)
  useEffect(() => {
    if (previousPathnameRef.current === "/" && pathname !== "/") {
      closeSharedLink(sharedLink)
    }
    previousPathnameRef.current = pathname
  }, [pathname, sharedLink])

  if (!link) {
    return null
  }
  const { url, title } = link
  const pageTitle = sharedTitleText(title, url)
  const status = attempt.link === link ? attempt.status : ""
  const saving = status === "saving"
  const failureKey = FAILURE_MESSAGE_KEYS[status]

  // Today's path, unchanged: the Add source dialog opens with the address filled.
  const followSource = () => {
    closeSharedLink(link)
    setSharedFeedUrl(url)
  }

  const save = async () => {
    const session = getAuthSessionKey(authState.get())
    setAttempt({ link, status: "saving" })
    /** @type {{ outcome: string, entryId?: number }} */
    const result = await saveSharedLink(link).catch(() => ({ outcome: "failed" }))
    if (getAuthSessionKey(authState.get()) !== session) {
      return
    }
    const failedKey = FAILURE_MESSAGE_KEYS[result.outcome]
    if (failedKey && getSharedLink() === link) {
      // The sheet stays, keeps the address and says in place what happened.
      setAttempt({ link, status: result.outcome })
      return
    }
    if (failedKey) {
      // Closed while it was saving: a message says it, for the page was not saved.
      Notification.error({
        id: "shared-link-failed",
        title: polyglot.t(failedKey),
        content: url,
        duration: 8000,
      })
      return
    }
    // The offline copy, the counts and the lists learn of the new story by their own refresh,
    // which nobody waits for: the page is saved already.
    refreshFeedData({ force: true }).catch(() => null)
    closeSharedLink(link)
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
  }

  return (
    <HomeSheet
      fallbackFocusSelector=".sidebar-section-action, .home-tools-trigger"
      title={polyglot.t("subscribe.sheet_title")}
      visible={Boolean(sharedLink) && pathname === "/"}
      onClose={() => closeSharedLink(link)}
    >
      {/* The focus starts on the page, not on a button: the two actions weigh the same. */}
      <div data-autofocus className="shared-link-page" tabIndex={-1}>
        {pageTitle && <h3 className="shared-link-title">{pageTitle}</h3>}
        <p className="shared-link-host">{sharedLinkHost(url)}</p>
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
      {failureKey && (
        <div className="shared-link-error" role="alert">
          <p>{polyglot.t(failureKey)}</p>
          {status === "failed" && (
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
