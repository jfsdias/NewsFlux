import { InputNumber, Select, Slider, Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"

import LayoutPicker from "./LayoutPicker"
import PanoramaFolders from "./PanoramaFolders"
import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import { polyglotState } from "@/hooks/useLanguage"
import { nativeBridge } from "@/platform/bridge"
import { settingsState, updateSettings } from "@/store/settingsState"
import { MAX_ENTRIES_PER_PAGE, MIN_ENTRIES_PER_PAGE } from "@/utils/constants"

const REMOVE_DUPLICATES_OPTIONS = [
  { labelKey: "settings.remove_duplicates_option_none", value: "none" },
  { labelKey: "settings.remove_duplicates_option_hash", value: "hash" },
  { labelKey: "settings.remove_duplicates_option_title", value: "title" },
  { labelKey: "settings.remove_duplicates_option_url", value: "url" },
]

const ListsPage = () => {
  const {
    articleListLayout,
    coverDisplayMode,
    feedTriage,
    groupHomeStories,
    hideCounts,
    homePanorama,
    orderBy,
    pageSize,
    removeDuplicates,
    showCardSummary,
    showDetailedRelativeTime,
    showEstimatedReadingTime,
    showFeedIcon,
    showListSummary,
    summaryLines,
    triageReviewKeepCandidates,
  } = useStore(settingsState, {
    keys: [
      "articleListLayout",
      "coverDisplayMode",
      "feedTriage",
      "groupHomeStories",
      "hideCounts",
      "homePanorama",
      "orderBy",
      "pageSize",
      "removeDuplicates",
      "showCardSummary",
      "showDetailedRelativeTime",
      "showEstimatedReadingTime",
      "showFeedIcon",
      "showListSummary",
      "summaryLines",
      "triageReviewKeepCandidates",
    ],
  })
  const { polyglot } = useStore(polyglotState)

  return (
    <>
      <SettingSection title={polyglot.t("settings.section_article_list")}>
        <SettingItem
          description={polyglot.t("appearance.article_list_layout_description")}
          title={polyglot.t("appearance.article_list_layout_label")}
        >
          <LayoutPicker
            label={polyglot.t("appearance.article_list_layout_label")}
            value={articleListLayout}
            onChange={(value) =>
              updateSettings({ articleListLayout: value, articleListLayoutChosen: true })
            }
          />
        </SettingItem>

        {articleListLayout === "column" && (
          <SettingItem
            description={polyglot.t("appearance.cover_display_mode_description")}
            title={polyglot.t("appearance.cover_display_mode_label")}
          >
            <Select
              className="input-select"
              value={coverDisplayMode}
              onChange={(value) => updateSettings({ coverDisplayMode: value })}
            >
              <Select.Option value="auto">
                {polyglot.t("appearance.cover_display_mode_auto")}
              </Select.Option>
              <Select.Option value="banner">
                {polyglot.t("appearance.cover_display_mode_banner")}
              </Select.Option>
              <Select.Option value="thumbnail">
                {polyglot.t("appearance.cover_display_mode_thumbnail")}
              </Select.Option>
              <Select.Option value="none">
                {polyglot.t("appearance.cover_display_mode_none")}
              </Select.Option>
            </Select>
          </SettingItem>
        )}

        <SettingItem
          title={polyglot.t("appearance.hide_counts_label")}
          description={polyglot.t(
            nativeBridge()
              ? "appearance.hide_counts_description_app"
              : "appearance.hide_counts_description",
          )}
        >
          <Switch
            checked={hideCounts}
            onChange={(value) => updateSettings({ hideCounts: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("appearance.show_feed_icon_description")}
          title={polyglot.t("appearance.show_feed_icon_label")}
        >
          <Switch
            checked={showFeedIcon}
            onChange={(value) => updateSettings({ showFeedIcon: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("appearance.show_detailed_relative_time_description")}
          title={polyglot.t("appearance.show_detailed_relative_time_label")}
        >
          <Switch
            checked={showDetailedRelativeTime}
            onChange={(value) => updateSettings({ showDetailedRelativeTime: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("appearance.show_estimated_reading_time_description")}
          title={polyglot.t("appearance.show_estimated_reading_time_label")}
        >
          <Switch
            checked={showEstimatedReadingTime}
            onChange={(value) => updateSettings({ showEstimatedReadingTime: value })}
          />
        </SettingItem>

        {articleListLayout === "column" && (
          <SettingItem
            description={polyglot.t("appearance.summary_lines_description")}
            title={polyglot.t("appearance.summary_lines_label")}
          >
            <Slider
              showTicks
              className="input-slider"
              max={4}
              min={0}
              step={1}
              value={summaryLines}
              onChange={(value) => updateSettings({ summaryLines: value })}
            />
          </SettingItem>
        )}

        {articleListLayout === "list" && (
          <SettingItem
            description={polyglot.t("appearance.show_list_summary_description")}
            title={polyglot.t("appearance.show_list_summary_label")}
          >
            <Switch
              checked={showListSummary}
              onChange={(value) => updateSettings({ showListSummary: value })}
            />
          </SettingItem>
        )}

        {articleListLayout === "card" && (
          <SettingItem
            description={polyglot.t("appearance.show_card_summary_description")}
            title={polyglot.t("appearance.show_card_summary_label")}
          >
            <Switch
              checked={showCardSummary}
              onChange={(value) => updateSettings({ showCardSummary: value })}
            />
          </SettingItem>
        )}
      </SettingSection>

      <SettingSection title={polyglot.t("settings.section_list_contents")}>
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
    </>
  )
}

export default ListsPage
