import { IconRefresh } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"

import { useTimeLabels } from "@/hooks/useDateLabels"
import { polyglotState } from "@/hooks/useLanguage"
import { contentState } from "@/store/contentState"

import "./HomeRefresh.css"

/**
 * "Updated 5 min ago" beside Home's name, and the button that brings the newest stories. The time
 * is the one of the order on the screen, not of the last request (see `@/utils/home-edition`).
 * Never cut: where the line has no room for it all, it is "5 min ago", "5 min", then the icon alone.
 */
const HomeRefresh = ({ builtAt, onRefresh }) => {
  const { polyglot } = useStore(polyglotState)
  const { generateCompactRelativeTime, generateCompactTimeAgo } = useTimeLabels()
  const { articleListError, isArticleListReady } = useStore(contentState, {
    keys: ["articleListError", "isArticleListReady"],
  })
  const isRefreshing = !isArticleListReady
  const hasFailed = Boolean(articleListError) && !isRefreshing

  const getTexts = () => {
    if (isRefreshing) {
      return { text: polyglot.t("article_list.pull_to_refresh_refreshing") }
    }
    if (hasFailed) {
      return {
        action: polyglot.t("actions.retry"),
        brief: polyglot.t("home_page.refresh_failed_brief"),
        text: polyglot.t("home_page.refresh_failed"),
      }
    }
    if (!builtAt) {
      return { text: polyglot.t("article_list.refresh_tooltip") }
    }
    const date = new Date(builtAt).toISOString()
    const short = generateCompactTimeAgo(date)
    return {
      action: polyglot.t("article_list.refresh_tooltip"),
      brief: generateCompactRelativeTime(date),
      short,
      text: polyglot.t("article_list.updated_at", { time: short }),
    }
  }
  const { action, brief, short, text } = getTexts()

  return (
    <button
      aria-disabled={isRefreshing}
      aria-label={action ? `${text}, ${action}` : text}
      data-testid="home-refresh"
      type="button"
      className={classNames("home-refresh", {
        "home-refresh-busy": isRefreshing,
        "home-refresh-failed": hasFailed,
      })}
      onClick={isRefreshing ? undefined : () => void onRefresh()}
    >
      <IconRefresh aria-hidden="true" className="home-refresh-icon" />
      <span className={classNames("home-refresh-text", { "home-refresh-text-long": short })}>
        {text}
      </span>
      {short && <span className="home-refresh-text home-refresh-text-short">{short}</span>}
      {brief && <span className="home-refresh-text home-refresh-text-brief">{brief}</span>}
    </button>
  )
}

export default HomeRefresh
