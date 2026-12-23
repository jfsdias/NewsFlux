import { Button, Input, Message, Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useEffect, useRef, useState } from "react"

import NotificationSourcePicker from "./NotificationSourcePicker"
import { PhoneAiDownload, PhoneAiStatus } from "./PhoneAiStatus"
import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import { useTimeLabels } from "@/hooks/useDateLabels"
import { polyglotState } from "@/hooks/useLanguage"
import { callNative } from "@/platform/bridge"
import { feedsState } from "@/store/dataState"
import {
  addableItemsState,
  normalizeReaderAddress,
  readerAddressState,
} from "@/store/nativeAppState"

import "./PhoneSettings.css"

const PRIORITY_CATEGORY = "priority"
const MAX_DIGESTS = 3
const EMPTY = { enabled: false, newStories: false, feedIds: [], digest: false, digestTimes: [] }

const priorityFeedIds = (feeds) =>
  feeds
    .filter((feed) => feed.category?.title?.trim().toLowerCase() === PRIORITY_CATEGORY)
    .map((feed) => feed.id)

const openPhoneSettings = () => void callNative("openNotificationSettings")

const Notice = ({ children, onOpenSettings, t }) => (
  <div className="phone-settings-notice" role="status">
    <p>{children}</p>
    {onOpenSettings && <Button onClick={onOpenSettings}>{t("open_system_settings")}</Button>}
  </div>
)

// What decides whether a notification can arrive at all, then when the phone last looked.
const NotificationsNotice = ({ settings, status, t }) => {
  const { generateRelativeTime } = useTimeLabels()
  if (status?.permission === "denied") {
    return (
      <Notice t={t} onOpenSettings={openPhoneSettings}>
        {t("notifications_blocked")}
      </Notice>
    )
  }
  if (!settings.newStories) {
    return null
  }
  if (status?.background === false) {
    return (
      <Notice t={t} onOpenSettings={openPhoneSettings}>
        {t("background_blocked")}
      </Notice>
    )
  }
  return status?.lastCheck ? (
    <Notice t={t}>{t("last_check", { time: generateRelativeTime(status.lastCheck) })}</Notice>
  ) : null
}

const PhoneNotifications = ({ polyglot }) => {
  const t = (key, options) => polyglot.t(`phone.${key}`, options)
  const feeds = useStore(feedsState)
  const [status, setStatus] = useState(null)
  const [picking, setPicking] = useState(false)
  const saveCount = useRef(0)
  const settings = { ...EMPTY, ...status?.settings }

  useEffect(() => {
    const read = async () => {
      const next = await callNative("notificationStatus")
      if (next) {
        setStatus(next)
      }
    }
    const readWhenVisible = () => {
      if (document.visibilityState === "visible") {
        void read()
      }
    }
    void read()
    // Coming back from the system's own settings may have changed the permission.
    document.addEventListener("visibilitychange", readWhenVisible)
    return () => document.removeEventListener("visibilitychange", readWhenVisible)
  }, [])

  const save = async (patch) => {
    const next = { ...settings, ...patch }
    next.enabled = next.newStories || next.digest
    let permission = status?.permission
    if (next.enabled && permission !== "granted") {
      const asked = await callNative("requestNotifications")
      permission = asked?.permission ?? permission
      if (permission !== "granted") {
        setStatus((current) => ({ ...current, permission }))
        Message.warning(t("notifications_blocked"))
        return
      }
    }
    setStatus((current) => ({ ...current, permission, settings: next }))
    const turn = ++saveCount.current
    if ((await callNative("setNotifications", next)) === null) {
      // The native side answers with nothing on success too; the stored settings decide, unless
      // another choice was made meanwhile.
      const stored = await callNative("notificationStatus")
      if (stored && turn === saveCount.current) {
        setStatus(stored)
      }
    }
  }

  return (
    <SettingSection
      footer={<NotificationsNotice settings={settings} status={status} t={t} />}
      title={polyglot.t("settings.section_notifications")}
    >
      <SettingItem description={t("new_stories_description")} title={t("new_stories_label")}>
        <Switch
          aria-label={t("new_stories_label")}
          checked={settings.newStories}
          onChange={(newStories) =>
            void save({
              newStories,
              feedIds:
                newStories && settings.feedIds.length === 0
                  ? priorityFeedIds(feeds)
                  : settings.feedIds,
            })
          }
        />
      </SettingItem>
      {settings.newStories && (
        <SettingItem
          description={t(settings.feedIds.length > 0 ? "sources_description" : "sources_none")}
          title={t("sources_label")}
        >
          <Button onClick={() => setPicking(true)}>
            {settings.feedIds.length > 0
              ? t("sources_change", { count: settings.feedIds.length })
              : t("sources_choose")}
          </Button>
          <NotificationSourcePicker
            selected={settings.feedIds}
            visible={picking}
            onChange={(feedIds) => void save({ feedIds })}
            onClose={() => setPicking(false)}
          />
        </SettingItem>
      )}
      <SettingItem description={t("digest_description")} title={t("digest_label")}>
        <Switch
          aria-label={t("digest_label")}
          checked={settings.digest}
          onChange={(digest) =>
            void save({
              digest,
              digestTimes:
                digest && settings.digestTimes.length === 0 ? ["08:00"] : settings.digestTimes,
            })
          }
        />
      </SettingItem>
      {settings.digest && (
        <SettingItem description={t("digest_times_description")} title={t("digest_times_label")}>
          <div className="phone-settings-times">
            {settings.digestTimes.map((time, index) => (
              <input
                key={index}
                aria-label={polyglot.t("phone.digest_time", { number: index + 1 })}
                type="time"
                value={time}
                onChange={({ target }) => {
                  const times = settings.digestTimes.with(index, target.value).filter(Boolean)
                  void save({ digest: times.length > 0, digestTimes: times })
                }}
              />
            ))}
            {settings.digestTimes.length < MAX_DIGESTS && (
              <Button
                onClick={() => void save({ digestTimes: [...settings.digestTimes, "19:00"] })}
              >
                {t("digest_add")}
              </Button>
            )}
            {settings.digestTimes.length > 1 && (
              <Button
                type="text"
                onClick={() => void save({ digestTimes: settings.digestTimes.slice(0, -1) })}
              >
                {t("digest_remove")}
              </Button>
            )}
          </div>
        </SettingItem>
      )}
      <SettingItem
        description={polyglot.t("settings.notifications_test_description")}
        title={polyglot.t("settings.notifications_test_label")}
      >
        <Button
          disabled={status?.permission !== "granted"}
          onClick={() => void callNative("testNotification")}
        >
          {polyglot.t("settings.notifications_test_button")}
        </Button>
      </SettingItem>
    </SettingSection>
  )
}

const ReaderAddress = ({ polyglot }) => {
  const saved = useStore(readerAddressState)
  const [draft, setDraft] = useState(null)
  const commit = () => {
    if (draft === null) {
      return
    }
    const address = normalizeReaderAddress(draft)
    if (address === null) {
      Message.error(polyglot.t("login.reader_address_error"))
      return
    }
    readerAddressState.set(address)
    setDraft(null)
  }
  return (
    <SettingItem
      description={polyglot.t("login.reader_address_hint")}
      title={polyglot.t("login.reader_address_label")}
    >
      <Input
        aria-label={polyglot.t("login.reader_address_label")}
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect="off"
        className="phone-settings-address"
        inputMode="url"
        placeholder={polyglot.t("login.reader_address_placeholder")}
        spellCheck={false}
        value={draft ?? saved}
        onBlur={commit}
        onChange={setDraft}
        onPressEnter={commit}
      />
    </SettingItem>
  )
}

// Android only: the system adds these when asked. On the iPhone they come from its own gallery.
const HomeScreenItems = ({ polyglot }) => {
  // The icon of a source is added from the menu of that source.
  const kinds = useStore(addableItemsState).filter((kind) => kind !== "shortcut")
  if (kinds.length === 0) {
    return null
  }
  return (
    <SettingSection title={polyglot.t("phone.widgets_section")}>
      {kinds.map((kind) => {
        const title = polyglot.t(`phone.widget_${kind}_label`)
        return (
          <SettingItem
            key={kind}
            description={polyglot.t(`phone.widget_${kind}_description`)}
            title={title}
          >
            <Button
              aria-label={polyglot.t("phone.widget_add_label", { name: title })}
              onClick={() => void callNative("addItem", { kind })}
            >
              {polyglot.t("phone.widget_add")}
            </Button>
          </SettingItem>
        )
      })}
    </SettingSection>
  )
}

/** Settings › General in the phone app: its notifications, Home screen items, own AI and the services' address. */
const PhoneSettings = () => {
  const { polyglot } = useStore(polyglotState)
  return (
    <>
      <PhoneNotifications polyglot={polyglot} />
      <HomeScreenItems polyglot={polyglot} />
      <SettingSection title={polyglot.t("phone.ai_section")}>
        <SettingItem
          description={<PhoneAiStatus polyglot={polyglot} />}
          title={polyglot.t("phone.ai_label")}
        >
          <PhoneAiDownload polyglot={polyglot} />
        </SettingItem>
      </SettingSection>
      <SettingSection title={polyglot.t("phone.services_section")}>
        <ReaderAddress polyglot={polyglot} />
      </SettingSection>
    </>
  )
}

export default PhoneSettings
