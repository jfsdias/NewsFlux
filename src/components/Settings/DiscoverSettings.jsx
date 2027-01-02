import { Button, Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useEffect, useRef } from "react"

import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import { polyglotState } from "@/hooks/useLanguage"
import { settingsState, updateSettings } from "@/store/settingsState"
import {
  DISCOVER_REFRESH_MINUTES,
  DISCOVER_REGIONS,
  DISCOVER_TOPICS,
  DISCOVER_WORLD_EDITIONS,
  MAX_WORLD_EDITIONS,
  toggleListValue,
  unblockSource,
} from "@/utils/discover"

import "./DiscoverSettings.css"

/**
 * @param {{ all: readonly string[], label: string, labelOf: (value: string) => string, max?: number,
 *   onChange: (value: string[]) => void, selected: readonly string[] }} props
 */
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
  const {
    discoverAutoRefresh,
    discoverBlockedSources,
    discoverEnabled,
    discoverRefreshMinutes,
    discoverRegions,
    discoverTopics,
    discoverWorldEditions,
  } = useStore(settingsState, {
    keys: [
      "discoverAutoRefresh",
      "discoverBlockedSources",
      "discoverEnabled",
      "discoverRefreshMinutes",
      "discoverRegions",
      "discoverTopics",
      "discoverWorldEditions",
    ],
  })

  const blockedRef = useRef(null)
  const unblockedIndexRef = useRef(null)

  // The pressed Unblock button leaves with its row. Focus moves to the button that takes its place,
  // or to the empty message, so it never falls to <body>, where Escape no longer closes Settings.
  useEffect(() => {
    const index = unblockedIndexRef.current
    if (index === null) {
      return
    }
    unblockedIndexRef.current = null
    // The list, or the sentence in its place.
    const list = /** @type {HTMLElement | null} */ (blockedRef.current)
    const buttons = list?.querySelectorAll(".discover-unblock-button") ?? []
    const target = /** @type {HTMLElement | null} */ (
      buttons[Math.min(index, buttons.length - 1)] ?? list
    )
    target?.focus({ preventScroll: true })
  }, [discoverBlockedSources])

  const unblock = (host, index) => {
    unblockedIndexRef.current = index
    updateSettings({ discoverBlockedSources: unblockSource(discoverBlockedSources, host) })
  }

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
      {discoverEnabled && (
        <SettingItem
          description={polyglot.t("discover.auto_refresh_description")}
          title={polyglot.t("discover.auto_refresh_label")}
        >
          <Switch
            aria-label={polyglot.t("discover.auto_refresh_label")}
            checked={discoverAutoRefresh}
            onChange={(value) => updateSettings({ discoverAutoRefresh: value })}
          />
        </SettingItem>
      )}
      {discoverEnabled && discoverAutoRefresh && (
        <SettingItem
          description={polyglot.t("discover.auto_refresh_description")}
          title={polyglot.t("discover.refresh_every")}
        >
          <div
            aria-label={polyglot.t("discover.refresh_every")}
            className="discover-settings-options"
            role="group"
          >
            {DISCOVER_REFRESH_MINUTES.map((minutes) => (
              <button
                key={minutes}
                aria-pressed={minutes === discoverRefreshMinutes}
                type="button"
                className={classNames("discover-settings-option", {
                  "discover-settings-option--on": minutes === discoverRefreshMinutes,
                })}
                onClick={() => updateSettings({ discoverRefreshMinutes: minutes })}
              >
                {polyglot.t(`discover.refresh_${minutes}`)}
              </button>
            ))}
          </div>
        </SettingItem>
      )}
      {discoverEnabled && (
        <SettingItem
          description={polyglot.t("discover.blocked_description")}
          title={polyglot.t("discover.blocked_label")}
        >
          {discoverBlockedSources.length === 0 ? (
            <span ref={blockedRef} className="discover-settings-empty" tabIndex={-1}>
              {polyglot.t("discover.blocked_empty")}
            </span>
          ) : (
            <ul
              ref={blockedRef}
              aria-label={polyglot.t("discover.blocked_label")}
              className="discover-blocked-list"
            >
              {discoverBlockedSources.map(({ host, name }, index) => (
                <li key={host} className="discover-blocked-item" data-blocked-host={host}>
                  <span className="discover-blocked-name">
                    <span>{name}</span>
                    {name !== host && <span className="discover-blocked-host">{host}</span>}
                  </span>
                  <Button
                    aria-label={polyglot.t("discover.unblock_aria", { name })}
                    className="discover-unblock-button"
                    onClick={() => unblock(host, index)}
                  >
                    {polyglot.t("discover.unblock")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </SettingItem>
      )}
    </SettingSection>
  )
}

export default DiscoverSettings
