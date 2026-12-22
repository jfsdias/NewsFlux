import { Button, Message, Switch } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import SettingItem from "./SettingItem"
import SettingSection from "./SettingSection"

import { polyglotState } from "@/hooks/useLanguage"
import { authState } from "@/store/authState"
import { settingsState, updateSettings } from "@/store/settingsState"
import { isAppBadgeAvailable, requestBadgePermission } from "@/utils/app-badge"
import {
  deletePushSubscription,
  getPushPublicKey,
  putPushSubscription,
  sendPushTest,
} from "@/utils/push-api"
import {
  base64UrlToUint8Array,
  isValidApplicationServerKey,
  isWebPushAvailable,
} from "@/utils/push-notifications"

import "./Notifications.css"

// Owner-only Web Push (ADR 0003). The controls exist only where Web Push can actually work: a
// PushManager and a standalone (Home Screen) install. Everywhere else the section shows the
// install hint. The switch state always derives from pushManager.getSubscription(); nothing else
// is persisted.
const Notifications = () => {
  const { polyglot } = useStore(polyglotState)
  const { appIconBadge } = useStore(settingsState, { keys: ["appIconBadge"] })
  const supported = isWebPushAvailable()
  const [registration, setRegistration] = useState(null)
  const [subscription, setSubscription] = useState(null)
  const [busy, setBusy] = useState(false)
  const [sendingTest, setSendingTest] = useState(false)

  useEffect(() => {
    if (!("serviceWorker" in globalThis.navigator)) {
      return () => {}
    }
    let active = true
    globalThis.navigator.serviceWorker.ready
      .then((ready) => {
        if (active) {
          setRegistration(ready)
        }
        return null
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!registration?.pushManager) {
      return () => {}
    }
    let active = true
    registration.pushManager
      .getSubscription()
      .then((current) => {
        if (active) {
          setSubscription(current)
        }
        return null
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [registration])

  const refreshSubscription = async () => {
    const ready = registration ?? (await globalThis.navigator.serviceWorker.ready)
    const current = (await ready.pushManager?.getSubscription()) ?? null
    setSubscription(current)
    return current
  }

  // Turning the switch on, in contract order: permission from this tap, then the VAPID key, then
  // subscribe, then PUT the subscription to the server.
  const handleEnable = async () => {
    setBusy(true)
    try {
      const permission = await Notification.requestPermission()
      if (permission !== "granted") {
        Message.warning(polyglot.t("settings.notifications_permission_denied"))
        return
      }
      const auth = authState.get()
      const applicationServerKey = base64UrlToUint8Array(await getPushPublicKey({ auth }))
      if (!isValidApplicationServerKey(applicationServerKey)) {
        throw new TypeError("The push server key is not a P-256 public key")
      }
      const ready = registration ?? (await globalThis.navigator.serviceWorker.ready)
      const next = await ready.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      })
      try {
        await putPushSubscription(next, { auth })
      } catch (error) {
        // The server never stored it: drop the local subscription so the switch stays honest.
        await next.unsubscribe().catch(() => {})
        throw error
      }
      setSubscription(next)
    } catch {
      Message.error(polyglot.t("settings.notifications_enable_error"))
      await refreshSubscription().catch(() => {})
    } finally {
      setBusy(false)
    }
  }

  // Turning the switch off: DELETE the subscription on the server first, then unsubscribe locally.
  const handleDisable = async () => {
    setBusy(true)
    try {
      const auth = authState.get()
      const current = subscription ?? (await refreshSubscription())
      if (current) {
        await deletePushSubscription(current.endpoint, { auth })
        await current.unsubscribe()
      }
      setSubscription(null)
    } catch {
      Message.error(polyglot.t("settings.notifications_disable_error"))
      await refreshSubscription().catch(() => {})
    } finally {
      setBusy(false)
    }
  }

  const handleToggle = (value) => {
    if (value) {
      void handleEnable()
    } else {
      void handleDisable()
    }
  }

  const handleBadgeToggle = async (value) => {
    if (value && !(await requestBadgePermission())) {
      Message.warning(polyglot.t("settings.notifications_permission_denied"))
      return
    }
    updateSettings({ appIconBadge: value })
  }

  const handleTest = async () => {
    if (!subscription) {
      return
    }
    setSendingTest(true)
    try {
      await sendPushTest(subscription.endpoint, { auth: authState.get() })
      Message.success(polyglot.t("settings.notifications_test_sent"))
    } catch (error) {
      if (error?.status === 429) {
        Message.warning(polyglot.t("settings.notifications_test_rate_limited"))
      } else {
        Message.error(polyglot.t("settings.notifications_test_error"))
      }
    } finally {
      setSendingTest(false)
    }
  }

  return (
    <SettingSection
      title={polyglot.t("settings.section_notifications")}
      footer={
        supported ? null : (
          <p className="notifications-hint" role="status">
            {polyglot.t("settings.notifications_install_hint")}
          </p>
        )
      }
    >
      {supported ? (
        <>
          <SettingItem
            description={polyglot.t("settings.notifications_priority_description")}
            title={polyglot.t("settings.notifications_priority_label")}
          >
            <Switch
              aria-label={polyglot.t("settings.notifications_priority_label")}
              checked={Boolean(subscription)}
              loading={busy}
              onChange={handleToggle}
            />
          </SettingItem>
          <SettingItem
            description={polyglot.t("settings.notifications_test_description")}
            title={polyglot.t("settings.notifications_test_label")}
          >
            <Button
              disabled={!subscription || sendingTest}
              loading={sendingTest}
              onClick={handleTest}
            >
              {polyglot.t("settings.notifications_test_button")}
            </Button>
          </SettingItem>
        </>
      ) : null}
      {isAppBadgeAvailable() ? (
        <SettingItem
          description={polyglot.t("settings.app_icon_badge_description")}
          title={polyglot.t("settings.app_icon_badge_label")}
        >
          <Switch checked={appIconBadge} onChange={handleBadgeToggle} />
        </SettingItem>
      ) : null}
    </SettingSection>
  )
}

export default Notifications
