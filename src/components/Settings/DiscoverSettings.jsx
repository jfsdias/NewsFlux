import { Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import classNames from "classnames"

import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import { polyglotState } from "@/hooks/useLanguage"
import { settingsState, updateSettings } from "@/store/settingsState"
import {
  DISCOVER_REGIONS,
  DISCOVER_TOPICS,
  DISCOVER_WORLD_EDITIONS,
  MAX_WORLD_EDITIONS,
  toggleListValue,
} from "@/utils/discover"

import "./DiscoverSettings.css"

const OptionToggles = ({ all, label, labelOf, max, onChange, selected }) => (
  <div aria-label={label} className="discover-settings-options" role="group">
    {all.map((value) => {
      const pressed = selected.includes(value)
      const locked = pressed ? selected.length === 1 : selected.length >= (max ?? all.length)
      return (
        <button
          key={value}
          aria-disabled={locked || undefined}
          aria-pressed={pressed}
          type="button"
          className={classNames("discover-settings-option", {
            "discover-settings-option--on": pressed,
          })}
          onClick={() => onChange(toggleListValue(selected, value, all, max))}
        >
          {labelOf(value)}
        </button>
      )
    })}
  </div>
)

// Settings > Discover (ADR 0004). Shown only in builds with Discover; turning it off removes every
// entry point but keeps this tab, so it can be turned back on.
const DiscoverSettings = () => {
  const { polyglot } = useStore(polyglotState)
  const { discoverEnabled, discoverRegions, discoverTopics, discoverWorldEditions } = useStore(
    settingsState,
    {
      keys: ["discoverEnabled", "discoverRegions", "discoverTopics", "discoverWorldEditions"],
    },
  )

  return (
    <SettingSection title={polyglot.t("discover.settings_section")}>
      <SettingItem
        description={polyglot.t("discover.enabled_description")}
        title={polyglot.t("discover.enabled_label")}
      >
        <Switch
          aria-label={polyglot.t("discover.enabled_label")}
          checked={discoverEnabled}
          onChange={(value) => updateSettings({ discoverEnabled: value })}
        />
      </SettingItem>
      {discoverEnabled && (
        <SettingItem
          description={polyglot.t("discover.regions_description")}
          title={polyglot.t("discover.regions_label")}
        >
          <OptionToggles
            all={DISCOVER_REGIONS}
            label={polyglot.t("discover.regions_label")}
            labelOf={(value) => polyglot.t(`discover.region_${value}`)}
            selected={discoverRegions}
            onChange={(value) => updateSettings({ discoverRegions: value })}
          />
        </SettingItem>
      )}
      {discoverEnabled && discoverRegions.includes("WORLD") && (
        <SettingItem
          description={polyglot.t("discover.editions_description")}
          title={polyglot.t("discover.editions_label")}
        >
          <OptionToggles
            all={DISCOVER_WORLD_EDITIONS}
            label={polyglot.t("discover.editions_label")}
            labelOf={(value) => polyglot.t(`discover.edition_${value}`)}
            max={MAX_WORLD_EDITIONS}
            selected={discoverWorldEditions}
            onChange={(value) => updateSettings({ discoverWorldEditions: value })}
          />
        </SettingItem>
      )}
      {discoverEnabled && (
        <SettingItem
          description={polyglot.t("discover.topics_description")}
          title={polyglot.t("discover.topics_label")}
        >
          <OptionToggles
            all={DISCOVER_TOPICS}
            label={polyglot.t("discover.topics_label")}
            labelOf={(value) => polyglot.t(`discover.topic_${value}`)}
            selected={discoverTopics}
            onChange={(value) => updateSettings({ discoverTopics: value })}
          />
        </SettingItem>
      )}
    </SettingSection>
  )
}

export default DiscoverSettings
