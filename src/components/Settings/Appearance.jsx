import { Button, InputNumber, Message, Select, Slider, Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"

import BottomBarPicker from "./BottomBarPicker"
import LayoutPicker from "./LayoutPicker"
import ListButtonsPicker from "./ListButtonsPicker"
import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import { polyglotState } from "@/hooks/useLanguage"
import useScreenWidth from "@/hooks/useScreenWidth"
import { useDarkMode } from "@/hooks/useTheme"
import { nativeBridge } from "@/platform/bridge"
import { replayReaderCoach } from "@/store/readerCoachState"
import { settingsState, updateSettings } from "@/store/settingsState"
import { applyColor, colors, getDisplayColorValue } from "@/utils/colors"
import { WIDE_SCREEN_MODES } from "@/utils/immersive-reader"
import { READER_LINE_HEIGHT_OPTIONS, READER_THEME_OPTIONS } from "@/utils/reader-themes"
import {
  createFontFamilyOptions,
  MAX_ARTICLE_FONT_SIZE,
  MAX_ARTICLE_WIDTH,
  MIN_ARTICLE_FONT_SIZE,
  MIN_ARTICLE_WIDTH,
  THEME_MODE_OPTIONS,
  TITLE_ALIGNMENT_OPTIONS,
} from "@/utils/settings-options"
import { INTERFACE_LANGUAGES } from "@/utils/settings-schema"

import "./Appearance.css"

const handleConfigChange = (settingsChanges) => {
  updateSettings(settingsChanges)
  if (settingsChanges.themeColor) {
    applyColor(settingsChanges.themeColor)
  }
}

const Appearance = () => {
  const {
    articleListLayout,
    articleWidth,
    compactSidebarGroups,
    coverDisplayMode,
    edgeToEdgeImages,
    fontFamily,
    fontSize,
    hideCounts,
    immersiveReader,
    language,
    lightboxSlideAnimation,
    pureBlack,
    readerLineHeight,
    readerTheme,
    readerWideMode,
    showCardSummary,
    showDetailedRelativeTime,
    showEstimatedReadingTime,
    showFeedIcon,
    showListSummary,
    summaryLines,
    themeColor,
    themeMode,
    titleAlignment,
  } = useStore(settingsState, {
    keys: [
      "articleListLayout",
      "articleWidth",
      "compactSidebarGroups",
      "coverDisplayMode",
      "edgeToEdgeImages",
      "fontFamily",
      "fontSize",
      "hideCounts",
      "immersiveReader",
      "language",
      "lightboxSlideAnimation",
      "pureBlack",
      "readerLineHeight",
      "readerTheme",
      "readerWideMode",
      "showCardSummary",
      "showDetailedRelativeTime",
      "showEstimatedReadingTime",
      "showFeedIcon",
      "showListSummary",
      "summaryLines",
      "themeColor",
      "themeMode",
      "titleAlignment",
    ],
  })
  const isDarkMode = useDarkMode(themeMode)
  const { polyglot } = useStore(polyglotState)
  const { isBelowMedium } = useScreenWidth()
  const fontFamilyOptions = createFontFamilyOptions(polyglot)

  return (
    <>
      <SettingSection title={polyglot.t("appearance.section_theme_interface")}>
        <SettingItem
          description={polyglot.t("appearance.language_description")}
          title={polyglot.t("appearance.language_label")}
        >
          <Select
            className="input-select"
            value={language}
            onChange={(value) => handleConfigChange({ language: value, languageChosen: true })}
          >
            {INTERFACE_LANGUAGES.map((value) => (
              <Select.Option key={value} value={value}>
                {polyglot.t(`appearance.language_option_${value.replace("-", "_")}`)}
              </Select.Option>
            ))}
          </Select>
        </SettingItem>

        <SettingItem
          description={polyglot.t("appearance.theme_mode_description")}
          title={polyglot.t("appearance.theme_mode_label")}
        >
          <Select
            className="input-select"
            value={themeMode}
            onChange={(value) => handleConfigChange({ themeMode: value })}
          >
            {THEME_MODE_OPTIONS.map(({ labelKey, value }) => (
              <Select.Option key={value} value={value}>
                {polyglot.t(labelKey)}
              </Select.Option>
            ))}
          </Select>
        </SettingItem>

        <SettingItem
          description={polyglot.t("appearance.pure_black_description")}
          title={polyglot.t("appearance.pure_black_label")}
        >
          <Switch
            aria-label={polyglot.t("appearance.pure_black_label")}
            checked={pureBlack}
            disabled={!isDarkMode}
            onChange={(value) => handleConfigChange({ pureBlack: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("appearance.theme_color_description")}
          title={polyglot.t("appearance.theme_color_label")}
        >
          <fieldset className="theme-color-options">
            <legend className="visually-hidden">
              {polyglot.t("appearance.theme_color_label")}
            </legend>
            {Object.keys(colors).map((colorName) => {
              const localizedColorName = polyglot.t(
                `appearance.theme_color_${colorName.toLowerCase()}`,
              )

              return (
                <label key={colorName} className="theme-color-option">
                  <input
                    checked={colorName === themeColor}
                    className="theme-color-input visually-hidden"
                    name="theme-color"
                    type="radio"
                    value={colorName}
                    onChange={() => handleConfigChange({ themeColor: colorName })}
                  />
                  <span
                    aria-hidden="true"
                    className="theme-color-swatch"
                    style={{ "--theme-color": getDisplayColorValue(colorName) }}
                  />
                  <span className="visually-hidden">
                    {polyglot.t("appearance.theme_color_aria_label", {
                      color: localizedColorName,
                    })}
                  </span>
                </label>
              )
            })}
          </fieldset>
        </SettingItem>

        <SettingItem
          description={polyglot.t("settings.compact_sidebar_groups_description")}
          title={polyglot.t("settings.compact_sidebar_groups_label")}
        >
          <Switch
            checked={compactSidebarGroups}
            onChange={(value) => handleConfigChange({ compactSidebarGroups: value })}
          />
        </SettingItem>
      </SettingSection>

      <SettingSection title={polyglot.t("appearance.section_bottom_bar")}>
        <SettingItem
          description={polyglot.t("appearance.bottom_bar_description")}
          title={polyglot.t("appearance.bottom_bar_title")}
        >
          <BottomBarPicker />
        </SettingItem>

        <SettingItem
          description={polyglot.t("appearance.list_buttons_description")}
          title={polyglot.t("appearance.list_buttons_title")}
        >
          <ListButtonsPicker />
        </SettingItem>
      </SettingSection>

      <SettingSection title={polyglot.t("settings.section_article_list")}>
        <SettingItem
          description={polyglot.t("appearance.article_list_layout_description")}
          title={polyglot.t("appearance.article_list_layout_label")}
        >
          <LayoutPicker
            label={polyglot.t("appearance.article_list_layout_label")}
            value={articleListLayout}
            onChange={(value) =>
              handleConfigChange({ articleListLayout: value, articleListLayoutChosen: true })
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
              onChange={(value) => handleConfigChange({ coverDisplayMode: value })}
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
            onChange={(value) => handleConfigChange({ hideCounts: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("appearance.show_feed_icon_description")}
          title={polyglot.t("appearance.show_feed_icon_label")}
        >
          <Switch
            checked={showFeedIcon}
            onChange={(value) => handleConfigChange({ showFeedIcon: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("appearance.show_detailed_relative_time_description")}
          title={polyglot.t("appearance.show_detailed_relative_time_label")}
        >
          <Switch
            checked={showDetailedRelativeTime}
            onChange={(value) => handleConfigChange({ showDetailedRelativeTime: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("appearance.show_estimated_reading_time_description")}
          title={polyglot.t("appearance.show_estimated_reading_time_label")}
        >
          <Switch
            checked={showEstimatedReadingTime}
            onChange={(value) => handleConfigChange({ showEstimatedReadingTime: value })}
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
              onChange={(value) => handleConfigChange({ summaryLines: value })}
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
              onChange={(value) => handleConfigChange({ showListSummary: value })}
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
              onChange={(value) => handleConfigChange({ showCardSummary: value })}
            />
          </SettingItem>
        )}
      </SettingSection>

      <SettingSection title={polyglot.t("appearance.section_article_view")}>
        <SettingItem
          description={polyglot.t("appearance.immersive_reader_description")}
          title={polyglot.t("appearance.immersive_reader_label")}
        >
          <Switch
            aria-label={polyglot.t("appearance.immersive_reader_label")}
            checked={immersiveReader}
            data-testid="setting-immersive-reader"
            onChange={(value) => handleConfigChange({ immersiveReader: value })}
          />
        </SettingItem>

        {immersiveReader && (
          <SettingItem
            description={polyglot.t("appearance.wide_mode_description")}
            title={polyglot.t("appearance.wide_mode_label")}
          >
            <Select
              aria-label={polyglot.t("appearance.wide_mode_label")}
              className="input-select"
              data-testid="setting-reader-wide-mode"
              value={readerWideMode}
              onChange={(value) => handleConfigChange({ readerWideMode: value })}
            >
              {WIDE_SCREEN_MODES.map((mode) => (
                <Select.Option key={mode} value={mode}>
                  {polyglot.t(`appearance.wide_mode_${mode}`)}
                </Select.Option>
              ))}
            </Select>
          </SettingItem>
        )}

        {immersiveReader && (
          <SettingItem
            description={polyglot.t("appearance.reader_tour_description")}
            title={polyglot.t("appearance.reader_tour_label")}
          >
            <Button
              className="settings-touch-target"
              data-testid="setting-reader-tour"
              size="small"
              onClick={() => {
                replayReaderCoach()
                Message.success(polyglot.t("appearance.reader_tour_done"))
              }}
            >
              {polyglot.t("appearance.reader_tour_action")}
            </Button>
          </SettingItem>
        )}

        <SettingItem
          description={polyglot.t("appearance.reader_theme_description")}
          title={polyglot.t("appearance.reader_theme_label")}
        >
          <Select
            className="input-select"
            value={readerTheme}
            onChange={(value) => handleConfigChange({ readerTheme: value })}
          >
            {READER_THEME_OPTIONS.map(({ labelKey, value }) => (
              <Select.Option key={value} value={value}>
                {polyglot.t(labelKey)}
              </Select.Option>
            ))}
          </Select>
        </SettingItem>

        <SettingItem
          description={polyglot.t("appearance.font_family_description")}
          title={polyglot.t("appearance.font_family_label")}
        >
          <Select
            className="input-select"
            value={fontFamily}
            onChange={(value) => handleConfigChange({ fontFamily: value })}
          >
            {fontFamilyOptions.map(({ label, value }) => (
              <Select.Option key={value} value={value}>
                {label}
              </Select.Option>
            ))}
          </Select>
        </SettingItem>

        <SettingItem
          description={polyglot.t("appearance.font_size_description")}
          title={polyglot.t("appearance.font_size_label")}
        >
          <InputNumber
            className="input-number"
            max={MAX_ARTICLE_FONT_SIZE}
            min={MIN_ARTICLE_FONT_SIZE}
            mode="button"
            size="small"
            step={0.05}
            suffix="rem"
            value={fontSize}
            onChange={(value) => handleConfigChange({ fontSize: value })}
          />
        </SettingItem>

        <SettingItem
          description={polyglot.t("appearance.reader_line_height_description")}
          title={polyglot.t("appearance.reader_line_height_label")}
        >
          <Select
            className="input-select"
            value={readerLineHeight}
            onChange={(value) => handleConfigChange({ readerLineHeight: value })}
          >
            {READER_LINE_HEIGHT_OPTIONS.map(({ labelKey, value }) => (
              <Select.Option key={value} value={value}>
                {polyglot.t(labelKey)}
              </Select.Option>
            ))}
          </Select>
        </SettingItem>

        {!isBelowMedium && (
          <SettingItem
            description={polyglot.t("appearance.article_width_description")}
            title={polyglot.t("appearance.article_width_label")}
          >
            <InputNumber
              className="input-number"
              max={MAX_ARTICLE_WIDTH}
              min={MIN_ARTICLE_WIDTH}
              mode="button"
              size="small"
              step={5}
              suffix="ch"
              value={articleWidth}
              onChange={(value) => handleConfigChange({ articleWidth: value })}
            />
          </SettingItem>
        )}

        <SettingItem
          description={polyglot.t("appearance.title_alignment_description")}
          title={polyglot.t("appearance.title_alignment_label")}
        >
          <Select
            className="input-select"
            value={titleAlignment}
            onChange={(value) => handleConfigChange({ titleAlignment: value })}
          >
            {TITLE_ALIGNMENT_OPTIONS.map(({ labelKey, value }) => (
              <Select.Option key={value} value={value}>
                {polyglot.t(labelKey)}
              </Select.Option>
            ))}
          </Select>
        </SettingItem>

        {isBelowMedium && (
          <SettingItem
            description={polyglot.t("appearance.edge_to_edge_images_description")}
            title={polyglot.t("appearance.edge_to_edge_images_label")}
          >
            <Switch
              checked={edgeToEdgeImages}
              onChange={(value) => handleConfigChange({ edgeToEdgeImages: value })}
            />
          </SettingItem>
        )}

        <SettingItem
          description={polyglot.t("appearance.lightbox_animation_description")}
          title={polyglot.t("appearance.lightbox_animation_label")}
        >
          <Switch
            checked={lightboxSlideAnimation}
            onChange={(value) => handleConfigChange({ lightboxSlideAnimation: value })}
          />
        </SettingItem>
      </SettingSection>
    </>
  )
}

export default Appearance
