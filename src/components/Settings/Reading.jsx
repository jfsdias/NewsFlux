import { Button, Message, Radio, Select, Slider, Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"

import NotNewsSettings from "./NotNewsSettings"
import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import { polyglotState } from "@/hooks/useLanguage"
import { closeSettings } from "@/hooks/useModalToggle"
import useScreenWidth from "@/hooks/useScreenWidth"
import { requestAppTour } from "@/store/appTourState"
import { setContentBrowsingDirection } from "@/store/contentBrowsingDirectionState"
import { settingsState, updateSettings } from "@/store/settingsState"
import {
  CONTENT_BROWSING_DIRECTION_LTR,
  CONTENT_BROWSING_DIRECTION_RTL,
} from "@/utils/content-browsing-direction"
import { DESK_CONTROLS_POSITIONS } from "@/utils/desk-posture"
import { SWIPE_LEFT_ACTIONS } from "@/utils/entry-swipe"

// The tour shows over the page, not behind Settings: close Settings, the tour follows.
const showTourAgain = () => {
  requestAppTour()
  closeSettings()
}

const Reading = () => {
  const {
    contentBrowsingDirection,
    deskControlsPosition,
    enableContextMenu,
    enableSwipeGesture,
    markAllReadJumpToNext,
    markReadBy,
    markReadOnScroll,
    openSourceOnCardClick,
    readCopiesToo,
    skipMarkAllReadConfirmation,
    swipeLeftAction,
    swipeSensitivity,
    updateContentOnFetch,
  } = useStore(settingsState, {
    keys: [
      "contentBrowsingDirection",
      "deskControlsPosition",
      "enableContextMenu",
      "enableSwipeGesture",
      "markAllReadJumpToNext",
      "markReadBy",
      "markReadOnScroll",
      "openSourceOnCardClick",
      "readCopiesToo",
      "skipMarkAllReadConfirmation",
      "swipeLeftAction",
      "swipeSensitivity",
      "updateContentOnFetch",
    ],
  })
  const { polyglot } = useStore(polyglotState)
  const { isBelowMedium } = useScreenWidth()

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
      <NotNewsSettings />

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
          description={polyglot.t("settings.read_copies_too_description")}
          title={polyglot.t("settings.read_copies_too_label")}
        >
          <Switch
            checked={readCopiesToo}
            onChange={(value) => updateSettings({ readCopiesToo: value })}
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
          <Button
            className="settings-touch-target"
            data-testid="setting-app-tour"
            size="small"
            onClick={showTourAgain}
          >
            {polyglot.t("settings.app_tour_action")}
          </Button>
        </SettingItem>
      </SettingSection>
    </>
  )
}

export default Reading
