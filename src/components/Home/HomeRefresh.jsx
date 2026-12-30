import { IconRefresh } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"

import { useTimeLabels } from "@/hooks/useDateLabels"
import { polyglotState } from "@/hooks/useLanguage"
import { contentState } from "@/store/contentState"

import "./HomeRefresh.css"

/**
 * "Updated 5 min ago" beside Home's name, and the button that brings the newest stories. The time
 * is the one of the order on the screen, not of the last request (see `@/utils/home-edition`), so a
 * refresh that fails adds that it did and keeps the time. Never cut: the header shows the longest of
 * the three forms it has room for (`useHomeHeaderFit`).
 */
const HomeRefresh = ({ builtAt, onRefresh }) => {
  const { polyglot } = useStore(polyglotState)
  const { generateCompactRelativeTime, generateCompactTimeAgo } = useTimeLabels()
  const { articleListError, isArticleListReady } = useStore(contentState, {
    keys: ["articleListError", "isArticleListReady"],
  })
  const isRefreshing = !isArticleListReady
  const hasFailed = Boolean(articleListError) && !isRefreshing

  const getAge = () => {
    if (!builtAt) {
      return null
    }
    const date = new Date(builtAt).toISOString()
    const short = generateCompactTimeAgo(date)
    return {
      brief: generateCompactRelativeTime(date),
      long: polyglot.t("article_list.updated_at", { time: short }),
      short,
    }
  }

  const getTexts = () => {
    if (isRefreshing) {
      return { long: polyglot.t("article_list.pull_to_refresh_refreshing") }
    }
    const age = getAge()
    if (hasFailed) {
      const action = polyglot.t("actions.retry")
      const failed = polyglot.t("home_page.refresh_failed")
      const failedBrief = polyglot.t("home_page.refresh_failed_brief")
      return age
        ? {
            brief: `${failedBrief} · ${age.brief}`,
            label: `${age.long}, ${failed}, ${action}`,
            long: `${age.long} · ${failed}`,
            short: `${age.short} · ${failedBrief}`,
          }
        : { brief: failedBrief, label: `${failed}, ${action}`, long: failed }
    }
    const action = polyglot.t("article_list.refresh_tooltip")
    return age ? { ...age, label: `${age.long}, ${action}` } : { long: action }
  }
  const { brief, label, long, short } = getTexts()

  return (
    <button
      aria-disabled={isRefreshing}
      aria-label={label ?? long}
      data-testid="home-refresh"
      type="button"
      className={classNames("home-refresh", {
        "home-refresh-busy": isRefreshing,
        "home-refresh-failed": hasFailed,
      })}
      onClick={isRefreshing ? undefined : () => void onRefresh()}
    >
      <IconRefresh aria-hidden="true" className="home-refresh-icon" />
      <span className="home-refresh-text home-refresh-text-long">{long}</span>
      {short && <span className="home-refresh-text home-refresh-text-short">{short}</span>}
      {brief && <span className="home-refresh-text home-refresh-text-brief">{brief}</span>}
    </button>
  )
}

export default HomeRefresh
