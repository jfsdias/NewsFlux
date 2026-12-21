import { Button, Skeleton } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import { contentState } from "@/store/contentState"
import listErrorMessage from "@/utils/list-error-message"

const LoadingCard = ({ hasMedia = false, rows = 2 }) => (
  <div className="home-loading-card">
    {hasMedia && (
      <div className="home-loading-card-media">
        <Skeleton image animation={false} text={false} />
      </div>
    )}
    <Skeleton animation={false} text={{ rows, width: ["92%", "72%", "60%"].slice(0, rows) }} />
  </div>
)

// Same order as the loaded Home: Essentials, the lead card, then one strip of compact rows.
const HomeLoadingState = () => {
  const { polyglot } = useStore(polyglotState)
  return (
    <div aria-busy="true" className="home-state-loading" role="status">
      <span className="a11y-visually-hidden">{polyglot.t("home_page.essentials_loading")}</span>
      <div aria-hidden="true" className="home-loading-essentials">
        <Skeleton animation={false} text={{ rows: 4, width: ["92%", "72%", "88%", "64%"] }} />
      </div>
      <div aria-hidden="true">
        <LoadingCard hasMedia />
      </div>
      <div aria-hidden="true">
        <LoadingCard />
      </div>
    </div>
  )
}

const HomeStates = ({ initialError, isZeroUnread, refreshError, retryArticleList }) => {
  const { polyglot } = useStore(polyglotState)

  const { articleListErrorCategory } = useStore(contentState, {
    keys: ["articleListErrorCategory"],
  })
  if (initialError) {
    return (
      <div className="home-state-error home-state-initial-error" role="alert">
        <p>{polyglot.t(listErrorMessage(articleListErrorCategory))}</p>
        <Button type="primary" onClick={() => void retryArticleList?.()}>
          {polyglot.t("actions.retry")}
        </Button>
      </div>
    )
  }

  if (refreshError) {
    return (
      <div className="home-state-error home-state-refresh-error" role="alert">
        <span>{polyglot.t(listErrorMessage(articleListErrorCategory))}</span>
        <Button size="small" onClick={() => void retryArticleList?.()}>
          {polyglot.t("actions.retry")}
        </Button>
      </div>
    )
  }

  if (isZeroUnread) {
    return (
      <div className="home-state-zero-unread" role="status">
        <p className="home-state-zero-unread-title">
          {polyglot.t("article_list.no_unread_stories")}
        </p>
        <p className="home-state-zero-unread-hint">
          {polyglot.t("article_list.no_unread_hint_short")}
        </p>
      </div>
    )
  }

  return null
}

HomeStates.Loading = HomeLoadingState

export default HomeStates
