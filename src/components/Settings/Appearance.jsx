import { Button, Select, Switch, Tooltip } from "@arco-design/web-react"
import { IconRight } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useState } from "react"

import BottomBarPicker from "./BottomBarPicker"
import HomePagePicker from "./HomePagePicker"
import ListButtonsPicker from "./ListButtonsPicker"
import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import useHomePage from "@/hooks/useHomePage"
import { polyglotState } from "@/hooks/useLanguage"
import useScreenWidth from "@/hooks/useScreenWidth"
import { useDarkMode } from "@/hooks/useTheme"
import { settingsState, updateSettings } from "@/store/settingsState"
import { applyColor, colors, getDisplayColorValue } from "@/utils/colors"
import { THEME_MODE_OPTIONS } from "@/utils/settings-options"
import { INTERFACE_LANGUAGES } from "@/utils/settings-schema"

import "./Appearance.css"

const handleConfigChange = (settingsChanges) => {
  updateSettings(settingsChanges)
  if (settingsChanges.themeColor) {
    applyColor(settingsChanges.themeColor)
  }
}

const Appearance = () => {
  const { compactSidebarGroups, language, pureBlack, themeColor, themeMode } = useStore(
    settingsState,
    {
      keys: ["compactSidebarGroups", "language", "pureBlack", "themeColor", "themeMode"],
    },
  )
  const isDarkMode = useDarkMode(themeMode)
  const { polyglot } = useStore(polyglotState)
  const { isBelowMedium } = useScreenWidth()
  const [homePagePickerVisible, setHomePagePickerVisible] = useState(false)
  const { identityError, identityReady, label: homePageLabel } = useHomePage()

  let homePageSummaryLabel = homePageLabel
  if (!identityReady) {
    const statusKey = identityError
      ? "home_page.identity_unavailable"
      : "home_page.identity_loading"
    homePageSummaryLabel = polyglot.t(statusKey)
  }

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

        <SettingItem
          description={polyglot.t("settings.post_login_page_description")}
          title={polyglot.t("settings.post_login_page_label")}
        >
          <Tooltip
            content={homePageSummaryLabel}
            disabled={isBelowMedium || !identityReady}
            trigger={["hover", "focus"]}
          >
            <Button
              aria-expanded={homePagePickerVisible}
              aria-haspopup="dialog"
              className="home-page-summary"
              disabled={!identityReady}
              onClick={() => setHomePagePickerVisible(true)}
            >
              <span>{homePageSummaryLabel}</span>
              <IconRight aria-hidden="true" />
            </Button>
          </Tooltip>
          <HomePagePicker
            visible={homePagePickerVisible}
            onClose={() => setHomePagePickerVisible(false)}
          />
        </SettingItem>
      </SettingSection>
    </>
  )
}

export default Appearance
