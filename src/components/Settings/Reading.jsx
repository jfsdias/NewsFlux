import { Button, InputNumber, Message, Radio, Select, Slider, Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"

import PanoramaFolders from "./PanoramaFolders"
import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import { polyglotState } from "@/hooks/useLanguage"
import useModalToggle from "@/hooks/useModalToggle"
import useScreenWidth from "@/hooks/useScreenWidth"
import { requestAppTour } from "@/store/appTourState"
import { setContentBrowsingDirection } from "@/store/contentBrowsingDirectionState"
import { settingsState, updateSettings } from "@/store/settingsState"
import { MAX_ENTRIES_PER_PAGE, MIN_ENTRIES_PER_PAGE } from "@/utils/constants"
import {
  CONTENT_BROWSING_DIRECTION_LTR,
  CONTENT_BROWSING_DIRECTION_RTL,
} from "@/utils/content-browsing-direction"
import { DESK_CONTROLS_POSITIONS } from "@/utils/desk-posture"
import { SWIPE_LEFT_ACTIONS } from "@/utils/entry-swipe"
import { DEFAULT_SETTINGS_TAB } from "@/utils/settings-navigation"

const REMOVE_DUPLICATES_OPTIONS = [
  { labelKey: "settings.remove_duplicates_option_none", value: "none" },
  { labelKey: "settings.remove_duplicates_option_hash", value: "hash" },
  { labelKey: "settings.remove_duplicates_option_title", value: "title" },
  { labelKey: "settings.remove_duplicates_option_url", value: "url" },
]

// Reading & Gestures tab: article list, read status, content interaction and gestures. Mutes
// follow on the same tab (ReadingPage); AI & Summaries and Offline & Data have their own tabs.
const Reading = () => {
  const {
    contentBrowsingDirection,
    deskControlsPosition,
    enableContextMenu,
    enableSwipeGesture,
    feedTriage,
    groupHomeStories,
    hideClickbait,
    homePanorama,
    markAllReadJumpToNext,
    markReadBy,
    markReadOnScroll,
    openSourceOnCardClick,
    orderBy,
    pageSize,
    removeDuplicates,
    skipMarkAllReadConfirmation,
    swipeLeftAction,
    swipeSensitivity,
    triageReviewKeepCandidates,
    updateContentOnFetch,
  } = useStore(settingsState, {
    keys: [
      "contentBrowsingDirection",
      "deskControlsPosition",
      "enableContextMenu",
      "enableSwipeGesture",
      "feedTriage",
      "groupHomeStories",
      "hideClickbait",
      "homePanorama",
      "markAllReadJumpToNext",
      "markReadBy",
      "markReadOnScroll",
      "openSourceOnCardClick",
      "orderBy",
      "pageSize",
      "removeDuplicates",
      "skipMarkAllReadConfirmation",
      "swipeLeftAction",
      "swipeSensitivity",
      "triageReviewKeepCandidates",
      "updateContentOnFetch",
    ],
  })
  const { polyglot } = useStore(polyglotState)
  const { isBelowMedium } = useScreenWidth()
  const { setSettingsModalVisible, setSettingsTabsActiveTab } = useModalToggle()
  // The tour shows over the page, not behind Settings: close Settings, the tour follows.
  const showTourAgain = () => {
    requestAppTour()
    setSettingsModalVisible(false)
    setSettingsTabsActiveTab(DEFAULT_SETTINGS_TAB)
  }

  const handleContentBrowsingDirectionChange = (value) => {
    const { conflicts } = setContentBrowsingDirection(value)
    if (conflicts.length > 0) {
      Message.error(
        polyglot.t("settings.content_browsing_direction_conflict_description", {
          keys: conflicts.join(", "),
        }),
      )
    }
  }

  return (
    <>
      <SettingSection title={polyglot.t("settings.section_article_list")}>
        <SettingItem
          description={polyglot.t("settings.entries_order_description")}
          title={polyglot.t("settings.entries_order_label")}
        >
          <Select
            className="input-select"
            value={orderBy}
            onChange={(value) => updateSettings({ orderBy: value })}
          >
            <Select.Option value="published_at">
              {polyglot.t("settings.entries_order_option_published_at")}
            </Select.Option>
            <Select.Option value="created_at">
              {polyglot.t("settings.entries_order_option_created_at")}
            </Select.Option>
          </Select>
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.entries_per_page_description")}
          title={polyglot.t("settings.entries_per_page_label")}
        >
          <InputNumber
            className="input-number input-number-compact"
            max={MAX_ENTRIES_PER_PAGE}
            min={MIN_ENTRIES_PER_PAGE}
            mode="button"
            precision={0}
            size="small"
            value={pageSize}
            onChange={(value) => updateSettings({ pageSize: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.remove_duplicates_description")}
          title={polyglot.t("settings.remove_duplicates_label")}
        >
          <Select
            className="input-select"
            value={removeDuplicates}
            onChange={(value) => updateSettings({ removeDuplicates: value })}
          >
            {REMOVE_DUPLICATES_OPTIONS.map(({ labelKey, value }) => (
              <Select.Option key={value} value={value}>
                {polyglot.t(labelKey)}
              </Select.Option>
            ))}
          </Select>
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.group_home_stories_description")}
          title={polyglot.t("settings.group_home_stories_label")}
        >
          <Switch
            checked={groupHomeStories}
            onChange={(value) => updateSettings({ groupHomeStories: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.home_panorama_description")}
          title={polyglot.t("settings.home_panorama_label")}
        >
          <Switch
            checked={homePanorama}
            disabled={!groupHomeStories}
            onChange={(value) => updateSettings({ homePanorama: value })}
          />
        </SettingItem>

        {groupHomeStories && homePanorama && <PanoramaFolders />}

        <SettingItem
          description={polyglot.t("settings.feed_triage_description")}
          title={polyglot.t("settings.feed_triage_label")}
        >
          <Switch
            checked={feedTriage}
            data-testid="setting-feed-triage"
            onChange={(value) => updateSettings({ feedTriage: value })}
          />
        </SettingItem>

        {feedTriage && (
          <SettingItem
            description={polyglot.t("settings.hide_clickbait_description")}
            title={polyglot.t("settings.hide_clickbait_label")}
          >
            <Switch
              checked={hideClickbait}
              data-testid="setting-hide-clickbait"
              onChange={(value) => updateSettings({ hideClickbait: value })}
            />
          </SettingItem>
        )}

        {feedTriage && (
          <SettingItem
            description={polyglot.t("settings.triage_review_keep_candidates_description")}
            title={polyglot.t("settings.triage_review_keep_candidates_label")}
          >
            <Switch
              checked={triageReviewKeepCandidates}
              data-testid="setting-triage-review-keep-candidates"
              onChange={(value) => updateSettings({ triageReviewKeepCandidates: value })}
            />
          </SettingItem>
        )}
      </SettingSection>

      <SettingSection title={polyglot.t("settings.section_read_status")}>
        <SettingItem
          description={polyglot.t("settings.mark_read_by_description")}
          title={polyglot.t("settings.mark_read_by_label")}
        >
          <Select
            className="input-select"
            value={markReadBy}
            onChange={(value) => updateSettings({ markReadBy: value })}
          >
            <Select.Option value="view">{polyglot.t("settings.mark_read_on_view")}</Select.Option>
            <Select.Option value="manually">
              {polyglot.t("settings.mark_read_manually")}
            </Select.Option>
          </Select>
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.mark_read_on_scroll_description")}
          title={polyglot.t("settings.mark_read_on_scroll_label")}
        >
          <Switch
            checked={markReadOnScroll}
            onChange={(value) => updateSettings({ markReadOnScroll: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.skip_mark_all_read_confirmation_description")}
          title={polyglot.t("settings.skip_mark_all_read_confirmation_label")}
        >
          <Switch
            checked={skipMarkAllReadConfirmation}
            onChange={(value) => updateSettings({ skipMarkAllReadConfirmation: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.mark_all_read_jump_to_next_description")}
          title={polyglot.t("settings.mark_all_read_jump_to_next_label")}
        >
          <Switch
            checked={markAllReadJumpToNext}
            onChange={(value) => updateSettings({ markAllReadJumpToNext: value })}
          />
        </SettingItem>
      </SettingSection>

      <SettingSection title={polyglot.t("settings.section_content_interaction")}>
        <SettingItem
          description={polyglot.t("settings.content_browsing_direction_description")}
          title={polyglot.t("settings.content_browsing_direction_label")}
        >
          <Select
            className="input-select"
            value={contentBrowsingDirection}
            onChange={handleContentBrowsingDirectionChange}
          >
            <Select.Option value={CONTENT_BROWSING_DIRECTION_LTR}>
              {polyglot.t("settings.content_browsing_direction_option_ltr")}
            </Select.Option>
            <Select.Option value={CONTENT_BROWSING_DIRECTION_RTL}>
              {polyglot.t("settings.content_browsing_direction_option_rtl")}
            </Select.Option>
          </Select>
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.open_source_on_card_click_description")}
          title={polyglot.t("settings.open_source_on_card_click_label")}
        >
          <Switch
            checked={openSourceOnCardClick}
            onChange={(value) => updateSettings({ openSourceOnCardClick: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.update_content_on_fetch_description")}
          title={polyglot.t("settings.update_content_on_fetch_label")}
        >
          <Switch
            checked={updateContentOnFetch}
            onChange={(value) => updateSettings({ updateContentOnFetch: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.enable_context_menu_description")}
          title={polyglot.t("settings.enable_context_menu_label")}
        >
          <Switch
            checked={enableContextMenu}
            onChange={(value) => updateSettings({ enableContextMenu: value })}
          />
        </SettingItem>

        {isBelowMedium && (
          <SettingItem
            description={polyglot.t("settings.enable_swipe_gesture_description")}
            title={polyglot.t("settings.enable_swipe_gesture_label")}
          >
            <Switch
              checked={enableSwipeGesture}
              onChange={(value) => updateSettings({ enableSwipeGesture: value })}
            />
          </SettingItem>
        )}

        {isBelowMedium && enableSwipeGesture && (
          <SettingItem
            description={polyglot.t("settings.swipe_sensitivity_description")}
            title={polyglot.t("settings.swipe_sensitivity_label")}
          >
            <Slider
              showTicks
              className="input-slider"
              max={1.5}
              min={0.5}
              step={0.25}
              value={swipeSensitivity}
              onChange={(value) => updateSettings({ swipeSensitivity: value })}
            />
          </SettingItem>
        )}
      </SettingSection>

      <SettingSection title={polyglot.t("settings.section_gestures")}>
        <SettingItem
          description={polyglot.t("settings.swipe_left_action_description")}
          title={polyglot.t("settings.swipe_left_action_label")}
        >
          <Radio.Group
            aria-label={polyglot.t("settings.swipe_left_action_label")}
            data-testid="setting-swipe-left-action"
            type="button"
            value={swipeLeftAction}
            onChange={(value) => updateSettings({ swipeLeftAction: value })}
          >
            {SWIPE_LEFT_ACTIONS.map((value) => (
              <Radio key={value} value={value}>
                {polyglot.t(`settings.swipe_left_action_option_${value}`)}
              </Radio>
            ))}
          </Radio.Group>
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.desk_controls_description")}
          title={polyglot.t("settings.desk_controls_label")}
        >
          <Radio.Group
            aria-label={polyglot.t("settings.desk_controls_label")}
            data-testid="setting-desk-controls"
            type="button"
            value={deskControlsPosition}
            onChange={(value) => updateSettings({ deskControlsPosition: value })}
          >
            {DESK_CONTROLS_POSITIONS.map((value) => (
              <Radio key={value} value={value}>
                {polyglot.t(`settings.desk_controls_option_${value}`)}
              </Radio>
            ))}
          </Radio.Group>
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.app_tour_description")}
          title={polyglot.t("settings.app_tour_label")}
        >
          <Button data-testid="setting-app-tour" size="small" onClick={showTourAgain}>
            {polyglot.t("settings.app_tour_action")}
          </Button>
        </SettingItem>
      </SettingSection>
    </>
  )
}

export default Reading
