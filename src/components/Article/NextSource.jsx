import { Button } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useState } from "react"

import { polyglotState } from "@/hooks/useLanguage"
import useNextSource from "@/hooks/useNextSource"
import { contentState } from "@/store/contentState"
import { settingsState } from "@/store/settingsState"

import "./NextSource.css"

/**
 * After the last story of a source or folder: the next one with unread stories. Only a tap goes.
 * While the list has something unread, a second button marks it all as read on the way.
 */
const NextSource = ({ isListEmpty = false, markAllAction }) => {
  const {
    entries,
    filterDate,
    filterString,
    infoFrom,
    infoId,
    isArticleListReady,
    loadMoreVisible,
  } = useStore(contentState, {
    keys: [
      "entries",
      "filterDate",
      "filterString",
      "infoFrom",
      "infoId",
      "isArticleListReady",
      "loadMoreVisible",
    ],
  })
  const { showStatus } = useStore(settingsState, { keys: ["showStatus"] })
  const { polyglot } = useStore(polyglotState)
  const next = useNextSource()
  // The list this button is marking: the next one, once there, is not it.
  const listKey = `${infoFrom}/${infoId}`
  const [goingFrom, setGoingFrom] = useState(/** @type {string | null} */ (null))
  const isGoing = goingFrom === listKey
  const isEnd = isArticleListReady && !loadMoreVisible
  // A search, a date or the saved ones are a part of the source, not its reading.
  const isPart = Boolean(filterString || filterDate) || showStatus === "starred"

  // The mark empties the list before it leads on: the buttons stay to say it is working.
  if (!next || !isEnd || isPart || (isListEmpty && !isGoing)) {
    return null
  }
  const canMark = isGoing || entries.some(({ status }) => status === "unread")

  return (
    <div className={classNames("next-source", { "next-source-pair": canMark })}>
      <Button className="state-notice-action" disabled={isGoing} onClick={next.onClick}>
        {next.label}
      </Button>
      {canMark && (
        <Button
          aria-disabled={(!markAllAction && !isGoing) || undefined}
          className="state-notice-action"
          loading={isGoing}
          onClick={() =>
            markAllAction?.run({
              goTo: next.path,
              onRunning: (isRunning) => setGoingFrom(isRunning ? listKey : null),
            })
          }
        >
          {polyglot.t("article_list.mark_read_and_go")}
        </Button>
      )}
    </div>
  )
}

export default NextSource
