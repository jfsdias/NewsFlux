import { Button } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"

import useNextSource from "@/hooks/useNextSource"
import { contentState } from "@/store/contentState"
import { settingsState } from "@/store/settingsState"

import "./NextSource.css"

/** After the last story of a source or folder: the next one with unread stories. Only a tap goes. */
const NextSource = () => {
  const { filterDate, filterString, isArticleListReady, loadMoreVisible } = useStore(contentState, {
    keys: ["filterDate", "filterString", "isArticleListReady", "loadMoreVisible"],
  })
  const { showStatus } = useStore(settingsState, { keys: ["showStatus"] })
  const next = useNextSource()
  const isEnd = isArticleListReady && !loadMoreVisible
  // A search, a date or the saved ones are a part of the source, not its reading.
  const isPart = Boolean(filterString || filterDate) || showStatus === "starred"

  return (
    next &&
    isEnd &&
    !isPart && (
      <div className="next-source">
        <Button className="state-notice-action" onClick={next.onClick}>
          {next.label}
        </Button>
      </div>
    )
  )
}

export default NextSource
