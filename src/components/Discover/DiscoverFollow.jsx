import { Button, Message, Select } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"

import DiscoverRowActions from "./DiscoverRowActions"
import {
  clearFollowedHosts,
  followedHostsStamp,
  readFollowedHosts,
  writeFollowedHosts,
} from "./followed-hosts"

import { addFeed, discoverFeeds } from "@/apis"
import FeedDiscoveryPrompt from "@/components/FeedDiscovery/FeedDiscoveryPrompt"
import AccessibleModal from "@/components/ui/AccessibleModal"
import useAppData from "@/hooks/useAppData"
import useFeedDiscoveryPrompt from "@/hooks/useFeedDiscoveryPrompt"
import { polyglotState } from "@/hooks/useLanguage"
import useScreenWidth from "@/hooks/useScreenWidth"
import { authState } from "@/store/authState"
import {
  catalogCategoriesState,
  catalogFeedsState,
  dataState,
  getDataSessionRevision,
} from "@/store/dataState"
import { settingsState, updateSettings } from "@/store/settingsState"
import formatCategoryDisplayName from "@/utils/category-display-name"
import { blockSource, isFeedUrlFollowed, pickFollowCategoryId } from "@/utils/discover"
import { discoverAndSubscribeFeed } from "@/utils/feed-discovery"

const TOAST_MS = 8000

// sessionStorage can be unavailable (private mode); the in-memory set still works for the page.
const getSessionStorage = () => {
  try {
    return globalThis.sessionStorage ?? null
  } catch {
    return null
  }
}

// Shared empty set for a session revision change; never mutated.
const NO_FOLLOWED_HOSTS = new Set()

/**
 * Follow and Block for Discover's rows (ADR 0004). Follow asks Miniflux to discover the publisher's
 * feed (POST /v1/discover), reuses Add Feed's choose / confirm dialog with a folder picker, checks
 * the exact feed URL is not already followed, then subscribes (POST /v1/feeds). Nothing else here
 * writes to Miniflux. Block stores { host, name } in the device settings.
 *
 * Returns what DiscoverPage takes (`renderActions`, `hiddenHosts`) and the dialogs to render.
 */
const useDiscoverFollow = () => {
  const { polyglot } = useStore(polyglotState)
  const categories = useStore(catalogCategoriesState)
  const feeds = useStore(catalogFeedsState)
  const { discoverBlockedSources, discoverFollowCategoryId } = useStore(settingsState, {
    keys: ["discoverBlockedSources", "discoverFollowCategoryId"],
  })
  const { isBelowMedium } = useScreenWidth()
  const { refreshFeedData } = useAppData()
  const navigate = useNavigate()
  const prompt = useFeedDiscoveryPrompt()

  const { sessionRevision } = useStore(dataState, { keys: ["sessionRevision"] })
  const auth = useStore(authState)
  // The revision restarts at 0 on reload, so the account is part of the stamp: another account
  // signing in on the same tab never inherits these hosts.
  const sessionStamp = followedHostsStamp(sessionRevision, auth)
  const [busyHost, setBusyHost] = useState(null)
  const [folderId, setFolderId] = useState(null)
  // Hosts followed in this tab, kept in sessionStorage so revisiting /discover keeps them hidden
  // even when the followed feed serves from another domain. The state is stamped with the
  // session revision it was read under.
  const [hidden, setHidden] = useState(() => ({
    revision: sessionStamp,
    hosts: new Set(readFollowedHosts(getSessionStorage(), sessionStamp)),
  }))
  const [noFeedItem, setNoFeedItem] = useState(null)
  const folderRef = useRef(null)
  const busyRef = useRef(false)

  // A new account or session drops the persisted set: the old session's stamp is cleared, and its
  // hosts no longer apply while the component is still mounted.
  useEffect(() => {
    if (hidden.revision !== sessionStamp) {
      clearFollowedHosts(getSessionStorage(), hidden.revision)
    }
  }, [hidden.revision, sessionStamp])
  const hiddenHosts = hidden.revision === sessionStamp ? hidden.hosts : NO_FOLLOWED_HOSTS

  const chooseFolder = (value) => {
    folderRef.current = value
    setFolderId(value)
  }
  const hideSource = (host) => {
    const revision = followedHostsStamp(getDataSessionRevision(), authState.get())
    setHidden((current) => {
      // A set read under another session or account never carries over.
      const hosts = new Set(current.revision === revision ? current.hosts : [])
      if (host) {
        hosts.add(host)
      }
      writeFollowedHosts(getSessionStorage(), revision, hosts)
      return { revision, hosts }
    })
  }

  const subscribe = async (feedUrl, item) => {
    if (isFeedUrlFollowed(feeds, feedUrl)) {
      Message.error(polyglot.t("main.add_feed_error_duplicate"))
      hideSource(item.sourceHost)
      return false
    }
    const categoryId = folderRef.current
    let response
    try {
      response = await addFeed(feedUrl, categoryId, false)
    } catch (error) {
      console.error("Failed to follow a Discover source:", error)
      Message.error(polyglot.t("discover.follow_error"))
      return false
    }
    updateSettings({ discoverFollowCategoryId: categoryId })
    hideSource(item.sourceHost)
    await refreshFeedData({ force: true }).catch((error) => {
      console.error("Failed to refresh data after following a source:", error)
    })
    Message.success({
      duration: TOAST_MS,
      content: (
        <span className="discover-toast">
          {polyglot.t("discover.followed_toast", { name: item.sourceName })}
          <Button
            className="discover-toast-action"
            type="text"
            onClick={() => navigate(`/feed/${response.feed_id}`)}
          >
            {polyglot.t("discover.view_feed")}
          </Button>
        </span>
      ),
    })
    return response
  }

  const follow = async (item) => {
    if (busyRef.current) {
      return
    }
    busyRef.current = true
    setBusyHost(item.sourceHost)
    chooseFolder(pickFollowCategoryId(categories, discoverFollowCategoryId))
    try {
      const result = await discoverAndSubscribeFeed({
        url: item.sourceUrl,
        categoryId: null,
        isFullText: false,
        discover: discoverFeeds,
        resolveCandidate: prompt.resolveDiscoveryCandidate,
        subscribe: (feedUrl) => subscribe(feedUrl, item),
      })
      if (result.status === "empty") {
        setNoFeedItem(item)
      }
    } catch (error) {
      console.error("Failed to discover a Discover source's feed:", error)
      Message.error(polyglot.t("main.add_feed_discover_error"))
    } finally {
      busyRef.current = false
      setBusyHost(null)
    }
  }

  const block = (item) => {
    updateSettings({
      discoverBlockedSources: blockSource(discoverBlockedSources, {
        host: item.sourceHost,
        name: item.sourceName,
      }),
    })
    Message.info(polyglot.t("discover.blocked_toast", { name: item.sourceName }))
  }

  const renderActions = (item) => (
    <DiscoverRowActions
      busy={busyHost === item.sourceHost}
      disabled={busyHost !== null}
      item={item}
      polyglot={polyglot}
      onBlock={block}
      onFollow={follow}
    />
  )

  const dialogs = (
    <>
      <FeedDiscoveryPrompt
        confirmLabel={polyglot.t("discover.follow")}
        prompt={prompt.discoveryPrompt}
        selectedUrl={prompt.selectedDiscoveryUrl}
        onAfterClose={prompt.handleDiscoveryPromptAfterClose}
        onCancel={prompt.finishDiscoveryPrompt}
        onConfirm={prompt.handleConfirmDiscoveredFeed}
        onSelectUrl={prompt.setSelectedDiscoveryUrl}
      >
        <label className="discover-folder-field">
          <span className="discover-folder-label">{polyglot.t("discover.folder_label")}</span>
          <Select
            showSearch
            aria-label={polyglot.t("discover.folder_label")}
            getPopupContainer={isBelowMedium ? () => document.body : undefined}
            value={folderId ?? undefined}
            triggerProps={{
              boundaryDistance: { bottom: 8, left: 8, right: 8, top: 8 },
              className: "add-feed-category-select-popup",
            }}
            onChange={chooseFolder}
          >
            {categories.map((category) => (
              <Select.Option key={category.id} value={category.id}>
                {formatCategoryDisplayName(category)}
              </Select.Option>
            ))}
          </Select>
        </label>
      </FeedDiscoveryPrompt>
      <AccessibleModal
        className="discover-no-feed-modal"
        title={polyglot.t("discover.no_feed_title")}
        visible={noFeedItem !== null}
        closeLabel={polyglot.t("actions.close_dialog", {
          name: polyglot.t("discover.no_feed_title"),
        })}
        footer={
          <>
            <Button onClick={() => setNoFeedItem(null)}>{polyglot.t("discover.close")}</Button>
            <Button
              data-testid="discover-open-site"
              href={noFeedItem?.sourceUrl}
              rel="noopener noreferrer"
              target="_blank"
              type="primary"
              onClick={() => setNoFeedItem(null)}
            >
              {polyglot.t("discover.open_site")}
            </Button>
          </>
        }
        onCancel={() => setNoFeedItem(null)}
      >
        <p>{polyglot.t("discover.no_feed_body", { name: noFeedItem?.sourceName ?? "" })}</p>
      </AccessibleModal>
    </>
  )

  return { dialogs, hiddenHosts, renderActions }
}

/**
 * Wraps the Discover page with Follow and Block: `children` is called with the page's `renderActions`
 * and `hiddenHosts`, and the follow dialogs render beside it.
 */
const DiscoverFollow = ({ children }) => {
  const { dialogs, hiddenHosts, renderActions } = useDiscoverFollow()
  return (
    <>
      {children({ hiddenHosts, renderActions })}
      {dialogs}
    </>
  )
}

export default DiscoverFollow
