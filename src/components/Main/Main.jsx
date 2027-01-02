import { Button, Form, Input, Message, Select, Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useCallback, useEffect, useRef, useState } from "react"
import { Outlet, useBlocker, useLocation, useNavigate, useNavigationType } from "react-router"

import { addFeed, discoverFeeds } from "@/apis"
import { ContextProvider } from "@/components/Content/ContentContext"
import FeedDiscoveryPrompt, { UrlText } from "@/components/FeedDiscovery/FeedDiscoveryPrompt"
import SettingsModalContent from "@/components/Settings/SettingsModalContent"
import SharedLinkSheet from "@/components/SharedLink/SharedLinkSheet"
import AccessibleModal from "@/components/ui/AccessibleModal"
import useAppBadge from "@/hooks/useAppBadge"
import useAppData from "@/hooks/useAppData"
import useFeedDiscoveryPrompt from "@/hooks/useFeedDiscoveryPrompt"
import { polyglotState } from "@/hooks/useLanguage"
import useModalToggle, {
  closeSettings,
  setSettingsCompactPage,
  setSettingsOpenRequested,
  setSharedFeedUrl,
} from "@/hooks/useModalToggle"
import useNotificationSaves from "@/hooks/useNotificationSaves"
import useScreenWidth from "@/hooks/useScreenWidth"
import useSettingsPanes from "@/hooks/useSettingsPanes"
import { appTourRequestedState, startRequestedAppTour } from "@/store/appTourState"
import { catalogCategoriesState, catalogFeedsState } from "@/store/dataState"
import backClosesLayer, { isStepBeingUndone } from "@/utils/back-closes-layer"
import formatCategoryDisplayName from "@/utils/category-display-name"
import { discoverAndSubscribeFeed } from "@/utils/feed-discovery"
import { getFeedSuggestions } from "@/utils/feed-suggestions"
import includesIgnoreCase from "@/utils/filter"
import { SETTINGS_PATH } from "@/utils/settings-navigation"
import "./Main.css"

const urlRule = [{ required: true }]
const categoryRule = [{ required: true }]
const crawlerRule = [{ type: "boolean" }]

// The open book's Settings sheet owns one history entry (the same address, this flag in its state),
// so Back closes the sheet first and leaves the page behind it where it was.
const SETTINGS_SHEET_HISTORY_KEY = "nfSettingsSheet"
const isSettingsSheetEntry = (history) => Boolean(history?.state?.[SETTINGS_SHEET_HISTORY_KEY])
const isSamePage = (a, b) =>
  Boolean(a && b) && a.pathname === b.pathname && a.search === b.search && a.hash === b.hash

// "Show the tour again" (Settings › Reading) closes Settings; the tour starts once the modal has
// gone, so the modal's focus lock and focus return never fight the tour's.
const handleAfterClose = () => {
  if (appTourRequestedState.get()) {
    startRequestedAppTour()
  }
}

const SettingsModal = () => {
  const location = useLocation()
  const { polyglot } = useStore(polyglotState)

  const { isBelowMedium } = useScreenWidth()
  // The open book (a MEDIUM window with a vertical fold): Settings lies over both pages, clear of
  // the crease, with the list on the left one and the open category on the right one.
  const { bookPage, isPaged, isTwoPane } = useSettingsPanes()
  const {
    setSettingsModalVisible,
    setSettingsTabsActiveTab,
    settingsCompactPage,
    settingsModalVisible,
    settingsOpenRequested,
    settingsTabsActiveTab,
  } = useModalToggle()
  const previousPathnameRef = useRef(location.pathname)

  useEffect(() => {
    const hasPathnameChanged = previousPathnameRef.current !== location.pathname
    previousPathnameRef.current = location.pathname

    if (hasPathnameChanged && isBelowMedium && settingsModalVisible) {
      closeSettings()
    }
  }, [isBelowMedium, location.pathname, settingsModalVisible])

  // The open book: opening the sheet pushes its own history entry (the same address and router
  // state, this flag added, outside the router so the page behind it does not navigate). Every way
  // out leaves the history as it would have been without the sheet:
  // - Back leaves that entry: the sheet closes and the route stays;
  // - Close and Escape take the entry back off (Forward onto it opens the sheet again);
  // - a link followed from the sheet (a source, an article, the rail) takes the entry's place
  //   instead of stacking on it, and the sheet closes with it; a link to the page already behind
  //   the sheet only closes it, as Close does;
  // - a reload starts with the sheet closed, so it takes the entry it left back off.
  // A redirect the app makes while the sheet is open (deleting the source on show sends Home)
  // replaces the sheet's entry with another page: it goes through and the sheet stays, but the
  // entry is that page's now, not the sheet's. From then on the sheet has no entry: Close, Escape,
  // a link and Back only close it, as everywhere else in the app.
  const navigate = useNavigate()
  const sheetOpen = Boolean(bookPage && settingsModalVisible)
  // Set when a link replaces the sheet's entry, so closing the sheet does not step back past it
  // (and the replacing navigation itself is not blocked again).
  const leavingSheetRef = useRef(false)
  // Set when a redirect took the sheet's entry: no way out of the sheet may take an entry off.
  const sheetEntrylessRef = useRef(false)
  // A link to another page is a push; a link to the page already behind the sheet is a replace
  // (the router's own rule). A redirect to another page is a replace too, and is not blocked.
  const shouldBlockForSheet = useCallback(
    ({ currentLocation, historyAction, nextLocation }) =>
      sheetOpen &&
      !leavingSheetRef.current &&
      (sheetEntrylessRef.current || isSettingsSheetEntry(globalThis.history)) &&
      (historyAction === "PUSH" ||
        (historyAction === "REPLACE" && isSamePage(currentLocation, nextLocation))),
    [sheetOpen],
  )
  // The router takes one blocker only, so this one also answers Back for everything else that opens
  // over a page.
  const layerClosedRef = useRef(false)
  const shouldBlock = useCallback(
    (step) => {
      if (shouldBlockForSheet(step)) {
        return true
      }
      layerClosedRef.current = backClosesLayer(step)
      return layerClosedRef.current
    },
    [shouldBlockForSheet],
  )
  const blocker = useBlocker(shouldBlock)

  useEffect(() => {
    if (blocker.state !== "blocked") {
      return
    }
    if (layerClosedRef.current) {
      layerClosedRef.current = false
      blocker.reset()
      return
    }
    if (sheetEntrylessRef.current) {
      // No entry of the sheet's to replace: the link goes as it would without the sheet, which
      // closes.
      closeSettings()
      blocker.proceed()
      return
    }
    const { hash, pathname, search, state } = blocker.location
    const samePage = isSamePage(location, blocker.location)
    // Leaving to another page replaces the sheet's entry; staying on this page only closes the
    // sheet, which takes its entry back off as Close does.
    leavingSheetRef.current = !samePage
    blocker.reset()
    closeSettings()
    if (!samePage) {
      navigate({ hash, pathname, search }, { replace: true, state })
    }
  }, [blocker, location, navigate])

  // The router's index of the entry the app last stood on, to tell Forward from Back.
  const historyIndexRef = useRef(globalThis.history?.state?.idx)
  const navigationType = useNavigationType()
  // Only a change of address counts below: the sheet marks the entry it pushes itself when it opens.
  const lastLocationRef = useRef(location)
  useEffect(() => {
    if (lastLocationRef.current === location) {
      return
    }
    lastLocationRef.current = location
    const { history } = globalThis
    historyIndexRef.current = history?.state?.idx
    // A redirect that replaced the open sheet's entry dropped its mark: the entry is the new
    // page's, and the sheet has none from now on (it is not marked again).
    if (
      navigationType === "REPLACE" &&
      sheetOpen &&
      !leavingSheetRef.current &&
      history &&
      !isSettingsSheetEntry(history)
    ) {
      sheetEntrylessRef.current = true
    }
  }, [location, navigationType, sheetOpen])

  // Only an open sheet can be without an entry: the next one starts with its own.
  useEffect(() => {
    if (!settingsModalVisible) {
      sheetEntrylessRef.current = false
    }
  }, [settingsModalVisible])

  // The open book's sheet always starts closed: an entry of its own found at start (a reload with
  // the sheet open) would be an extra step for Back and would open Settings when reached again.
  // Outside the open book a mark left over is ignored: nothing opens and the history stays as it is.
  const orphanClearedRef = useRef(false)
  useEffect(() => {
    const { history } = globalThis
    if (orphanClearedRef.current || !history) {
      return
    }
    orphanClearedRef.current = true
    if (bookPage && isSettingsSheetEntry(history) && !settingsModalVisible) {
      history.back()
    }
  }, [bookPage, settingsModalVisible])

  useEffect(() => {
    const { history } = globalThis
    if (!bookPage || !history) {
      return
    }
    if (!settingsModalVisible) {
      // Forward onto an entry the sheet left behind (closed with Close or Escape) opens it again;
      // Back onto one (never left by the sheet itself) steps over it to the page it duplicates.
      const handleForward = () => {
        if (isStepBeingUndone()) {
          return
        }
        const previousIndex = historyIndexRef.current
        const index = history.state?.idx
        historyIndexRef.current = index
        if (!isSettingsSheetEntry(history)) {
          return
        }
        const forward =
          !Number.isInteger(index) || !Number.isInteger(previousIndex) || index > previousIndex
        if (forward) {
          setSettingsModalVisible(true)
        } else {
          history.back()
        }
      }
      globalThis.addEventListener("popstate", handleForward)
      return () => globalThis.removeEventListener("popstate", handleForward)
    }
    leavingSheetRef.current = false
    if (!sheetEntrylessRef.current && !isSettingsSheetEntry(history)) {
      // One past the page's own index, as a push through the router would number it.
      const index = Number.isInteger(history.state?.idx) ? history.state.idx + 1 : undefined
      history.pushState({ ...history.state, idx: index, [SETTINGS_SHEET_HISTORY_KEY]: true }, "")
    }
    let leftByBack = false
    const handlePopState = () => {
      if (!isStepBeingUndone() && !isSettingsSheetEntry(history)) {
        leftByBack = true
        closeSettings()
      }
    }
    globalThis.addEventListener("popstate", handlePopState)
    return () => {
      globalThis.removeEventListener("popstate", handlePopState)
      const leftByLink = leavingSheetRef.current
      leavingSheetRef.current = false
      if (
        !leftByBack &&
        !leftByLink &&
        !sheetEntrylessRef.current &&
        isSettingsSheetEntry(history)
      ) {
        history.back()
      }
    }
  }, [bookPage, setSettingsModalVisible, settingsModalVisible])

  // The /settings link redirects home and asks for Settings: open it once the redirect landed, so
  // the route change above does not close it again.
  useEffect(() => {
    if (settingsOpenRequested && location.pathname !== SETTINGS_PATH) {
      setSettingsOpenRequested(false)
      setSettingsModalVisible(true)
    }
  }, [location.pathname, setSettingsModalVisible, settingsOpenRequested])

  const settingsTitle = polyglot.t("sidebar.settings")

  // Escape (and any other cancel) steps back from a subpage before it closes Settings.
  const handleCancel = () => {
    if (isPaged && !isTwoPane && settingsCompactPage) {
      setSettingsCompactPage(null)
      return
    }
    closeSettings()
  }

  return (
    <AccessibleModal
      unmountOnExit
      afterClose={handleAfterClose}
      alignCenter={false}
      className={classNames("settings-modal", { "settings-modal--compact": isPaged })}
      closable={!isPaged}
      closeLabel={polyglot.t("actions.close_dialog", { name: settingsTitle })}
      dialogLabel={settingsTitle}
      fallbackFocusSelector=".sidebar-profile-trigger"
      footer={null}
      title={null}
      visible={settingsModalVisible}
      wrapClassName={classNames("settings-modal-wrapper", {
        "settings-modal-wrapper--compact": isPaged,
      })}
      onCancel={handleCancel}
    >
      <SettingsModalContent
        activeTab={settingsTabsActiveTab}
        compactPage={settingsCompactPage}
        onClose={closeSettings}
        onCompactPageChange={setSettingsCompactPage}
        onTabChange={setSettingsTabsActiveTab}
      />
    </AccessibleModal>
  )
}

const AddFeedModal = () => {
  const { polyglot } = useStore(polyglotState)
  const categories = useStore(catalogCategoriesState)
  const feeds = useStore(catalogFeedsState)
  const { isBelowMedium } = useScreenWidth()

  const [suggestionsOpen, setSuggestionsOpen] = useState(false)
  const [suggestionTopic, setSuggestionTopic] = useState("")
  const [suggestionLanguage, setSuggestionLanguage] = useState("")
  const resetSuggestions = () => {
    setSuggestionsOpen(false)
    setSuggestionTopic("")
    setSuggestionLanguage("")
  }
  const [feedModalLoading, setFeedModalLoading] = useState(false)
  const [discoveryLoading, setDiscoveryLoading] = useState(false)
  const {
    discoveryPrompt,
    finishDiscoveryPrompt,
    handleConfirmDiscoveredFeed,
    handleDiscoveryPromptAfterClose,
    resolveDiscoveryCandidate,
    selectedDiscoveryUrl,
    setSelectedDiscoveryUrl,
  } = useFeedDiscoveryPrompt()
  const [feedForm] = Form.useForm()
  const feedUrlInputRef = useRef(null)
  const discoveryTriggerRef = useRef(null)
  const discoveryRequestIdRef = useRef(0)

  const { refreshFeedData } = useAppData()
  const { addFeedModalVisible, setAddFeedModalVisible, sharedFeedUrl } = useModalToggle()
  const { pathname } = useLocation()
  useEffect(() => {
    if (pathname !== "/" || sharedFeedUrl === null) {
      return
    }
    if (!addFeedModalVisible) {
      setAddFeedModalVisible(true)
      return
    }
    feedForm.setFieldsValue({ url: sharedFeedUrl })
    setSharedFeedUrl(null)
  }, [pathname, sharedFeedUrl, addFeedModalVisible, feedForm, setAddFeedModalVisible])

  const navigate = useNavigate()
  const modalTitle = polyglot.t("main.add_feed_modal_title")
  const suggestions = getFeedSuggestions(suggestionTopic, suggestionLanguage, feeds)
  const topicLabels = { brazil: "brazil", tech: "tech", science: "science", economy: "economy" }
  const languageLabels = { pt: "portuguese", en: "english" }

  const handleAfterOpen = () =>
    /** @type {import("@arco-design/web-react/es/Input").RefInputType | null} */ (
      feedUrlInputRef.current
    )?.focus()
  const handleAddFeed = async (url, categoryId, isFullText) => {
    setFeedModalLoading(true)
    const id = "add-feed-loading"

    try {
      if (feeds.some((feed) => feed.feed_url === url)) {
        Message.error(polyglot.t("main.add_feed_error_duplicate"))
        return false
      }

      const response = await addFeed(url, categoryId, isFullText)
      Message.loading({ id, duration: 0, content: polyglot.t("main.add_feed_loading") })

      await refreshFeedData({ force: true }).catch((error) => {
        console.error("Failed to refresh data after adding a feed:", error)
      })
      Message.success({ id, content: polyglot.t("main.add_feed_success") })
      setAddFeedModalVisible(false)
      resetSuggestions()
      navigate(`/feed/${response.feed_id}`)
      feedForm.resetFields()
      return true
    } catch (error) {
      console.error("Failed to add a feed:", error)
      Message.error({ id, content: polyglot.t("main.add_feed_error") })
      return false
    } finally {
      setFeedModalLoading(false)
    }
  }

  const handleDiscoverFromWebsite = async () => {
    let values
    try {
      values = await feedForm.validate()
    } catch {
      return
    }

    const url = values.url?.trim()
    if (!url) {
      Message.error(polyglot.t("main.add_feed_url_empty"))
      return
    }

    ;/** @type {HTMLElement | null} */ (discoveryTriggerRef.current)?.focus({ preventScroll: true })
    const requestId = ++discoveryRequestIdRef.current
    setDiscoveryLoading(true)
    try {
      const result = await discoverAndSubscribeFeed({
        url,
        categoryId: values.category,
        isFullText: Boolean(values.crawler),
        discover: async (websiteUrl) => {
          const candidates = await discoverFeeds(websiteUrl)
          return requestId === discoveryRequestIdRef.current ? candidates : []
        },
        resolveCandidate: (candidates) => {
          if (requestId !== discoveryRequestIdRef.current) {
            return null
          }
          ;/** @type {HTMLElement | null} */ (discoveryTriggerRef.current)?.focus({
            preventScroll: true,
          })
          return resolveDiscoveryCandidate(candidates)
        },
        subscribe: handleAddFeed,
      })

      if (requestId === discoveryRequestIdRef.current && result.status === "empty") {
        Message.error(polyglot.t("main.add_feed_discover_no_results"))
      }
    } catch (error) {
      if (requestId === discoveryRequestIdRef.current) {
        console.error("Failed to discover feeds:", error)
        Message.error(polyglot.t("main.add_feed_discover_error"))
      }
    } finally {
      if (requestId === discoveryRequestIdRef.current) {
        setDiscoveryLoading(false)
      }
    }
  }

  const cancelAddFeed = () => {
    discoveryRequestIdRef.current += 1
    setDiscoveryLoading(false)
    finishDiscoveryPrompt(null)
    setAddFeedModalVisible(false)
    resetSuggestions()
    feedForm.resetFields()
  }

  return (
    <>
      <AccessibleModal
        unmountOnExit
        afterOpen={handleAfterOpen}
        className="add-feed-modal"
        closeLabel={polyglot.t("actions.close_dialog", { name: modalTitle })}
        confirmLoading={feedModalLoading}
        okButtonProps={{ disabled: discoveryLoading || feedModalLoading }}
        title={modalTitle}
        visible={addFeedModalVisible}
        onCancel={cancelAddFeed}
        onOk={feedForm.submit}
      >
        <Form
          form={feedForm}
          labelCol={{ span: 7 }}
          layout="vertical"
          wrapperCol={{ span: 17 }}
          onSubmit={async (values) => {
            const url = values.url.trim()
            if (url) {
              await handleAddFeed(url, values.category, values.crawler)
            } else {
              Message.error(polyglot.t("main.add_feed_url_empty"))
            }
          }}
        >
          <Form.Item label={polyglot.t("main.add_feed_modal_feed_url_label")}>
            <Form.Item noStyle field="url" rules={urlRule}>
              <Input
                ref={feedUrlInputRef}
                autoCapitalize="none"
                autoCorrect="off"
                inputMode="url"
                placeholder={polyglot.t("main.add_feed_modal_feed_url_placeholder")}
                spellCheck={false}
              />
            </Form.Item>
            <Button
              ref={discoveryTriggerRef}
              className="add-feed-discover-trigger"
              disabled={feedModalLoading}
              loading={discoveryLoading}
              type="secondary"
              onClick={handleDiscoverFromWebsite}
            >
              {polyglot.t("main.add_feed_discover_button")}
            </Button>
          </Form.Item>
          <div className="feed-suggestions">
            <Button
              aria-expanded={suggestionsOpen}
              type="text"
              onClick={() => setSuggestionsOpen(!suggestionsOpen)}
            >
              {polyglot.t("main.suggestions_toggle")}
            </Button>
            {suggestionsOpen && (
              <div>
                <p>{polyglot.t("main.suggestions_explanation")}</p>
                <label>
                  {polyglot.t("main.suggestions_topic")}{" "}
                  <select
                    value={suggestionTopic}
                    onChange={(event) => setSuggestionTopic(event.target.value)}
                  >
                    <option value="">{polyglot.t("main.suggestions_choose")}</option>
                    <option value="brazil">{polyglot.t("main.suggestions_brazil")}</option>
                    <option value="tech">{polyglot.t("main.suggestions_tech")}</option>
                    <option value="science">{polyglot.t("main.suggestions_science")}</option>
                    <option value="economy">{polyglot.t("main.suggestions_economy")}</option>
                  </select>
                </label>{" "}
                <label>
                  {polyglot.t("main.suggestions_language")}{" "}
                  <select
                    value={suggestionLanguage}
                    onChange={(event) => setSuggestionLanguage(event.target.value)}
                  >
                    <option value="">{polyglot.t("main.suggestions_choose")}</option>
                    <option value="pt">{polyglot.t("main.suggestions_portuguese")}</option>
                    <option value="en">{polyglot.t("main.suggestions_english")}</option>
                    <option value="any">{polyglot.t("main.suggestions_any")}</option>
                  </select>
                </label>
                {suggestionTopic && suggestionLanguage && (
                  <div aria-live="polite" role="status">
                    {suggestions.length === 0 ? (
                      <p>{polyglot.t("main.suggestions_empty")}</p>
                    ) : (
                      <ul className="feed-suggestions-list">
                        {suggestions.map((item) => (
                          <li key={item.url}>
                            <Button
                              className="feed-suggestion-choice"
                              type="text"
                              onClick={() => feedForm.setFieldValue("url", item.url)}
                            >
                              {item.title}
                            </Button>
                            <div>
                              {polyglot.t("main.suggestions_reason", {
                                topic: polyglot.t(`main.suggestions_${topicLabels[item.topic]}`),
                                language: polyglot.t(
                                  `main.suggestions_${languageLabels[item.language]}`,
                                ),
                              })}
                            </div>
                            <div>
                              <UrlText value={item.url} />
                            </div>
                            <div>
                              Plenary: <UrlText value={item.source} />
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                <a
                  href="https://github.com/plenaryapp/awesome-rss-feeds/tree/9ab2482cae9031a5a39635c887fcfc8ece7e130a"
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {polyglot.t("main.suggestions_source")}
                </a>
              </div>
            )}
          </div>
          <Form.Item
            required
            field="category"
            label={polyglot.t("main.add_feed_modal_category_label")}
            rules={categoryRule}
          >
            <Select
              showSearch
              getPopupContainer={isBelowMedium ? () => document.body : undefined}
              placeholder={polyglot.t("main.add_feed_modal_category_placeholder")}
              filterOption={(inputValue, option) =>
                includesIgnoreCase(
                  /** @type {{ props: { children: string } }} */ (option).props.children,
                  inputValue,
                )
              }
              triggerProps={{
                boundaryDistance: { bottom: 8, left: 8, right: 8, top: 8 },
                className: "add-feed-category-select-popup",
              }}
            >
              {categories.map((category) => (
                <Select.Option key={category.id} value={category.id}>
                  {formatCategoryDisplayName(category)}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item
            field="crawler"
            initialValue={false}
            label={polyglot.t("main.add_feed_modal_crawler_label")}
            rules={crawlerRule}
            style={{ marginBottom: 0 }}
            triggerPropName="checked"
          >
            <Switch className="add-feed-switch" />
          </Form.Item>
        </Form>
      </AccessibleModal>
      <FeedDiscoveryPrompt
        confirmDisabled={feedModalLoading}
        fallbackFocusSelector=".add-feed-discover-trigger"
        prompt={discoveryPrompt}
        selectedUrl={selectedDiscoveryUrl}
        onAfterClose={handleDiscoveryPromptAfterClose}
        onCancel={finishDiscoveryPrompt}
        onConfirm={handleConfirmDiscoveredFeed}
        onSelectUrl={setSelectedDiscoveryUrl}
      />
    </>
  )
}

// The installed app's ties to the system: its icon and its notifications.
const SystemTies = () => {
  useAppBadge()
  useNotificationSaves()
  return null
}

const Main = () => (
  <main className="main" id="main-content" tabIndex={-1}>
    <ContextProvider>
      <Outlet />
    </ContextProvider>
    <SystemTies />
    <SettingsModal />
    <AddFeedModal />
    <SharedLinkSheet />
  </main>
)

export default Main
