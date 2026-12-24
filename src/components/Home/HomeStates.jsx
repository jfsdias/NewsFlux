import { Button } from "@arco-design/web-react"
import { IconCheck, IconExclamation } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import StateNotice from "@/components/ui/StateNotice"
import { polyglotState } from "@/hooks/useLanguage"
import { contentState } from "@/store/contentState"
import { homeEssentialsEnabledState } from "@/store/homeEssentialsState"
import listErrorMessage from "@/utils/list-error-message"

// Text placeholder: it takes the line height of the real class around it.
const Line = ({ width }) => (
  <div className="home-skeleton-line">
    <div className="home-skeleton-bar" style={{ width }} />
  </div>
)

// The skeletons reuse the loaded Home's layout classes, so every width and the open fold place
// them where the content will land. Plain divs: nothing here is a landmark, heading or list.
const EssentialsSkeleton = ({ polyglot }) => (
  <div className="home-essentials">
    <div className="home-section-head">
      <div>
        <div className="home-section-heading">{polyglot.t("home_page.essentials")}</div>
        <div className="home-section-sub">
          <Line width="160px" />
        </div>
      </div>
    </div>
    <div className="home-essentials-card">
      {/* The open book lays these out as two tiles a row. */}
      <div className="home-essentials-list">
        {[1, 2, 3, 4, 5].map((number) => (
          <div key={number} className="home-essentials-item">
            <div className="home-essentials-number">
              <Line width="10px" />
            </div>
            <div className="home-essentials-body">
              <div className="home-essentials-title">
                <Line width="96%" />
                <Line width="62%" />
              </div>
              <div className="home-essentials-sources">
                <Line width="96px" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
    <div className="home-essentials-expand">
      <Line width="120px" />
    </div>
  </div>
)

// The sentence is already known, and keeping it real makes it wrap exactly as it will.
const EssentialsOffSkeleton = ({ polyglot }) => (
  <div className="home-essentials-off">
    <span>{polyglot.t("home_page.essentials_hidden")}</span>
    <div className="home-skeleton-show">
      <div className="home-skeleton-bar">
        <span>{polyglot.t("home_page.essentials_show")}</span>
      </div>
    </div>
    <div className="home-skeleton-tool">
      <div className="home-skeleton-bar" />
    </div>
  </div>
)

const HighlightsSkeleton = ({ polyglot }) => (
  <div className="home-highlights">
    <div className="home-section-head">
      <div className="home-section-heading">{polyglot.t("home_page.section_highlights")}</div>
    </div>
    <div className="home-highlight-slot">
      <div className="article-entry-card-shell grid-card-wrapper home-highlight-card">
        <div className="article-entry-card-content">
          <div className="grid-card-content">
            <div className="grid-card-media home-skeleton-bar" />
            <div className="grid-card-copy">
              {/* Source, then time and actions: they wrap in a narrow column, as the real ones do. */}
              <div className="grid-card-meta">
                <div className="grid-card-source">
                  <Line width="110px" />
                </div>
                <div className="grid-card-meta-trailing">
                  <Line width="88px" />
                  <div className="home-skeleton-action" />
                </div>
              </div>
              <div className="grid-card-title">
                <Line width="94%" />
                <Line width="58%" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div className="home-compact-rows home-rows home-highlight-secondaries">
      {[1, 2, 3, 4].map((row) => (
        <div key={row} className="home-row">
          <div className="card-content card-content-compact">
            <div className="card-compact-meta">
              <Line width="110px" />
            </div>
            <div className="card-title">
              <Line width="96%" />
              <Line width="64%" />
            </div>
            <div className="card-compact-thumb home-skeleton-bar" />
          </div>
        </div>
      ))}
    </div>
  </div>
)

// Same places as the loaded Home, so the first stories do not move when they arrive.
const HomeLoadingState = () => {
  const { polyglot } = useStore(polyglotState)
  const essentialsEnabled = useStore(homeEssentialsEnabledState)
  const Essentials = essentialsEnabled ? EssentialsSkeleton : EssentialsOffSkeleton
  return (
    <div aria-busy="true" className="home-state-loading" role="status">
      <span className="a11y-visually-hidden">{polyglot.t("home_page.essentials_loading")}</span>
      <div aria-hidden="true">
        <Essentials polyglot={polyglot} />
        <HighlightsSkeleton polyglot={polyglot} />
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
      <StateNotice
        problem
        actions={[{ label: polyglot.t("actions.retry"), onClick: () => void retryArticleList?.() }]}
        icon={<IconExclamation />}
        role="alert"
        title={polyglot.t(listErrorMessage(articleListErrorCategory))}
      />
    )
  }

  if (refreshError) {
    return (
      <div className="home-state-refresh-error" role="alert">
        <span>{polyglot.t(listErrorMessage(articleListErrorCategory))}</span>
        <Button size="small" onClick={() => void retryArticleList?.()}>
          {polyglot.t("actions.retry")}
        </Button>
      </div>
    )
  }

  if (isZeroUnread) {
    return (
      <StateNotice
        body={polyglot.t("article_list.no_unread_hint_short")}
        className="home-state-zero-unread"
        icon={<IconCheck />}
        role="status"
        title={polyglot.t("article_list.no_unread_stories")}
      />
    )
  }

  return null
}

HomeStates.Loading = HomeLoadingState

export default HomeStates
