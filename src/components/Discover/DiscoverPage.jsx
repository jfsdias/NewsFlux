import { Button } from "@arco-design/web-react"
import { IconRefresh } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import dayjs from "dayjs"
import { useEffect, useMemo } from "react"
import { Navigate, useSearchParams } from "react-router"

import { FolderChips } from "@/components/MorningEdition/FolderChipRow"
import TimeLabel from "@/components/ui/TimeLabel"
import useDiscoverAutoRefresh from "@/hooks/useDiscoverAutoRefresh"
import useDiscoverAvailable from "@/hooks/useDiscoverAvailable"
import useDiscoverHeadlines from "@/hooks/useDiscoverHeadlines"
import { polyglotState } from "@/hooks/useLanguage"
import { currentDayState } from "@/store/clockState"
import { catalogFeedsState } from "@/store/dataState"
import { settingsState } from "@/store/settingsState"
import { PRODUCT_NAME } from "@/utils/constants"
import {
  followedSourceHosts,
  sourceMonogram,
  topicsForRegion,
  visibleHeadlines,
} from "@/utils/discover"

import "@/components/MorningEdition/morning-edition.css"
import "./DiscoverPage.css"

const SKELETON_ROWS = 5
// Brazil has one edition; a shared empty list keeps the headlines request from re-running.
const NO_EDITIONS = []

// "21:40" today, "Tue 21:40" on another day: when the shown headlines were fetched.
const formatFetchedAt = (iso, today) => {
  const fetched = dayjs(iso)
  return fetched.isSame(today, "day") ? fetched.format("LT") : fetched.format("ddd LT")
}

const RegionControl = ({ onSelect, polyglot, regions, selected }) => (
  <div aria-label={polyglot.t("discover.region_group")} className="discover-segmented" role="group">
    {regions.map((region) => (
      <button
        key={region}
        aria-pressed={region === selected}
        data-region={region}
        type="button"
        className={classNames("discover-segment", {
          "discover-segment--active": region === selected,
        })}
        onClick={() => onSelect(region)}
      >
        {polyglot.t(`discover.region_${region}`)}
      </button>
    ))}
  </div>
)

const HeadlineRow = ({ actions = null, item, polyglot }) => (
  <li className="discover-row" data-source-host={item.sourceHost}>
    <span aria-hidden="true" className="discover-avatar">
      {sourceMonogram(item.sourceName)}
    </span>
    <div className="discover-row-body">
      <p className="discover-row-meta">
        <span className="discover-row-source">{item.sourceName}</span>
        {item.publishedAt && (
          <>
            <span aria-hidden="true" className="discover-row-dot">
              ·
            </span>
            <TimeLabel compact value={item.publishedAt} />
          </>
        )}
      </p>
      <a className="discover-row-link" href={item.link} rel="noopener noreferrer" target="_blank">
        {item.title}
        <span className="a11y-visually-hidden">, {polyglot.t("discover.opens_new_tab")}</span>
      </a>
    </div>
    {actions && <div className="discover-row-actions">{actions}</div>}
  </li>
)

const LoadingRows = ({ polyglot }) => (
  <div aria-busy="true" className="discover-loading">
    <span className="a11y-visually-hidden" role="status">
      {polyglot.t("discover.loading")}
    </span>
    <ul aria-hidden="true" className="discover-list">
      {Array.from({ length: SKELETON_ROWS }, (_, index) => (
        <li key={index} className="discover-row discover-row--skeleton">
          <span className="discover-avatar" />
          <div className="discover-row-body">
            <span className="discover-skeleton-line discover-skeleton-line--short" />
            <span className="discover-skeleton-line" />
            <span className="discover-skeleton-line discover-skeleton-line--mid" />
          </div>
        </li>
      ))}
    </ul>
  </div>
)

const StateMessage = ({ action = null, body, testId, title }) => (
  <section className="discover-state" data-testid={testId}>
    <h2 className="discover-state-title">{title}</h2>
    <p className="discover-state-body">{body}</p>
    {action}
  </section>
)

const pickFrom = (value, allowed) => (allowed.includes(value) ? value : allowed[0])

/**
 * /discover (ADR 0004): the latest headlines by topic for Brazil and the world, from the Discover
 * headlines sidecar. Nothing here touches Miniflux: sources the user follows or blocked are hidden,
 * and a headline opens on its publisher's site through Google News, in a new tab.
 */
const DiscoverHeadlines = ({ renderActions, hiddenHosts }) => {
  const { polyglot } = useStore(polyglotState)
  const today = useStore(currentDayState)
  const {
    discoverAutoRefresh,
    discoverBlockedSources,
    discoverRefreshMinutes,
    discoverRegions,
    discoverTopics,
    discoverWorldEditions,
  } = useStore(settingsState, {
    keys: [
      "discoverAutoRefresh",
      "discoverBlockedSources",
      "discoverRefreshMinutes",
      "discoverRegions",
      "discoverTopics",
      "discoverWorldEditions",
    ],
  })
  const feeds = useStore(catalogFeedsState)
  const [searchParams, setSearchParams] = useSearchParams()

  const region = pickFrom(searchParams.get("region"), discoverRegions)
  const topics = useMemo(() => topicsForRegion(region, discoverTopics), [region, discoverTopics])
  const offeredTopics = topics.length > 0 ? topics : ["TOP"]
  const topic = pickFrom(searchParams.get("topic"), offeredTopics)
  const editions = region === "WORLD" ? discoverWorldEditions : NO_EDITIONS

  const { data, error, reload, status } = useDiscoverHeadlines({ region, topic, editions })

  useDiscoverAutoRefresh({
    enabled: discoverAutoRefresh,
    minutes: discoverRefreshMinutes,
    reload,
    settled: data ?? error,
  })

  const followedHosts = useMemo(() => {
    const hosts = followedSourceHosts(feeds)
    for (const host of hiddenHosts ?? []) {
      hosts.add(host)
    }
    return hosts
  }, [feeds, hiddenHosts])
  const items = useMemo(
    () =>
      visibleHeadlines(data?.items ?? [], {
        followedHosts,
        blockedSources: discoverBlockedSources,
      }),
    [data, followedHosts, discoverBlockedSources],
  )

  const title = polyglot.t("discover.title")
  useEffect(() => {
    const previous = document.title
    document.title = `${title} - ${PRODUCT_NAME}`
    return () => {
      document.title = previous
    }
  }, [title])

  const select = (changes) => {
    const next = new URLSearchParams(searchParams)
    for (const [name, value] of Object.entries(changes)) {
      next.set(name, value)
    }
    setSearchParams(next, { replace: true })
  }

  const topicChips = offeredTopics.map((id) => ({ id, name: polyglot.t(`discover.topic_${id}`) }))
  const apiKeyMissing = error?.reason === "api_key_required"

  let body
  if (status === "error") {
    body = (
      <StateMessage
        body={polyglot.t(apiKeyMissing ? "discover.api_key_required" : "discover.error_body")}
        testId="discover-error"
        title={polyglot.t("discover.error_title")}
        action={
          apiKeyMissing ? null : (
            <Button className="discover-state-action" onClick={reload}>
              {polyglot.t("discover.retry")}
            </Button>
          )
        }
      />
    )
  } else if (!data) {
    body = <LoadingRows polyglot={polyglot} />
  } else if (items.length === 0) {
    body = (
      <StateMessage
        body={polyglot.t("discover.empty_body")}
        testId="discover-empty"
        title={polyglot.t("discover.empty_title")}
      />
    )
  } else {
    body = (
      <ul aria-label={polyglot.t("discover.headlines")} className="discover-list">
        {items.map((item) => (
          <HeadlineRow
            key={item.id}
            actions={renderActions?.(item)}
            item={item}
            polyglot={polyglot}
          />
        ))}
      </ul>
    )
  }

  return (
    <div className="discover-page" data-testid="discover-page">
      <header className="discover-header">
        <div className="discover-title-row">
          <h1 className="discover-title">{title}</h1>
          <Button
            aria-label={polyglot.t("discover.refresh")}
            className="discover-icon-button"
            icon={<IconRefresh aria-hidden="true" />}
            loading={status === "loading" && Boolean(data)}
            shape="circle"
            type="text"
            onClick={reload}
          />
        </div>
        {discoverRegions.length > 1 && (
          <RegionControl
            polyglot={polyglot}
            regions={discoverRegions}
            selected={region}
            onSelect={(value) => select({ region: value })}
          />
        )}
        <FolderChips
          className="morning-chips discover-chips"
          folders={topicChips}
          label={polyglot.t("discover.topic_group")}
          polyglot={polyglot}
          selected={topic}
          onSelect={(value) => select({ topic: value })}
        />
      </header>
      <div className="discover-main">
        {data?.stale && data.fetchedAt && status !== "error" && (
          <p className="discover-stale" data-testid="discover-stale" role="status">
            {polyglot.t("discover.stale", { time: formatFetchedAt(data.fetchedAt, today) })}
          </p>
        )}
        {body}
        <p className="discover-footnote">{polyglot.t("discover.footnote")}</p>
      </div>
    </div>
  )
}

// Without the build flag, or with Discover off, the page is never mounted (nothing is fetched) and
// the address goes Home.
const DiscoverPage = ({ renderActions = null, hiddenHosts = null }) =>
  useDiscoverAvailable() ? (
    <DiscoverHeadlines hiddenHosts={hiddenHosts} renderActions={renderActions} />
  ) : (
    <Navigate replace to="/" />
  )

export default DiscoverPage
