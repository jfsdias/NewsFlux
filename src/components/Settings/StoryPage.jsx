import { Button, InputNumber, Message, Select, Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"

import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import { polyglotState } from "@/hooks/useLanguage"
import useScreenWidth from "@/hooks/useScreenWidth"
import { replayReaderCoach } from "@/store/readerCoachState"
import { settingsState, updateSettings } from "@/store/settingsState"
import { WIDE_SCREEN_MODES } from "@/utils/immersive-reader"
import { READER_LINE_HEIGHT_OPTIONS, READER_THEME_OPTIONS } from "@/utils/reader-themes"
import {
  createFontFamilyOptions,
  MAX_ARTICLE_FONT_SIZE,
  MAX_ARTICLE_WIDTH,
  MIN_ARTICLE_FONT_SIZE,
  MIN_ARTICLE_WIDTH,
  TITLE_ALIGNMENT_OPTIONS,
} from "@/utils/settings-options"

const StoryPage = () => {
  const {
    articleWidth,
    edgeToEdgeImages,
    fontFamily,
    fontSize,
    immersiveReader,
    lightboxSlideAnimation,
    readerLineHeight,
    readerTheme,
    readerWideMode,
    titleAlignment,
  } = useStore(settingsState, {
    keys: [
      "articleWidth",
      "edgeToEdgeImages",
      "fontFamily",
      "fontSize",
      "immersiveReader",
      "lightboxSlideAnimation",
      "readerLineHeight",
      "readerTheme",
      "readerWideMode",
      "titleAlignment",
    ],
  })
  const { polyglot } = useStore(polyglotState)
  const { isBelowMedium } = useScreenWidth()
  const fontFamilyOptions = createFontFamilyOptions(polyglot)

  return (
    <SettingSection title={polyglot.t("appearance.section_article_view")}>
      <SettingItem
        description={polyglot.t("appearance.immersive_reader_description")}
        title={polyglot.t("appearance.immersive_reader_label")}
      >
        <Switch
          aria-label={polyglot.t("appearance.immersive_reader_label")}
          checked={immersiveReader}
          data-testid="setting-immersive-reader"
          onChange={(value) => updateSettings({ immersiveReader: value })}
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
            onChange={(value) => updateSettings({ readerWideMode: value })}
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
          onChange={(value) => updateSettings({ readerTheme: value })}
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
          onChange={(value) => updateSettings({ fontFamily: value })}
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
          onChange={(value) => updateSettings({ fontSize: value })}
        />
      </SettingItem>

      <SettingItem
        description={polyglot.t("appearance.reader_line_height_description")}
        title={polyglot.t("appearance.reader_line_height_label")}
      >
        <Select
          className="input-select"
          value={readerLineHeight}
          onChange={(value) => updateSettings({ readerLineHeight: value })}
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
            onChange={(value) => updateSettings({ articleWidth: value })}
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
          onChange={(value) => updateSettings({ titleAlignment: value })}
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
            onChange={(value) => updateSettings({ edgeToEdgeImages: value })}
          />
        </SettingItem>
      )}

      <SettingItem
        description={polyglot.t("appearance.lightbox_animation_description")}
        title={polyglot.t("appearance.lightbox_animation_label")}
      >
        <Switch
          checked={lightboxSlideAnimation}
          onChange={(value) => updateSettings({ lightboxSlideAnimation: value })}
        />
      </SettingItem>
    </SettingSection>
  )
}

export default StoryPage
