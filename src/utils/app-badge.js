// The number on the installed app's icon (Badging API). Browsers without it (Chrome on Android)
// never show the setting.
// eslint-disable-next-line import/extensions -- Node's direct unit runner requires the extension.
import { isStandaloneDisplayMode } from "./push-notifications.js"

export const isAppBadgeAvailable = (env = globalThis) =>
  typeof env.navigator?.setAppBadge === "function" && isStandaloneDisplayMode(env)

/** Shows `count` on the icon; zero or a missing count clears it. Never throws. */
export const showAppBadge = async (count, env = globalThis) => {
  if (typeof env.navigator?.setAppBadge !== "function") {
    return
  }
  try {
    await (count > 0 ? env.navigator.setAppBadge(count) : env.navigator.clearAppBadge())
  } catch {
    // Without notification permission iOS refuses the badge; the icon stays plain.
  }
}

// iOS shows a badge only with notification permission. Must run inside the tap that turns it on.
export const requestBadgePermission = async (env = globalThis) => {
  if (!("Notification" in env)) {
    return true
  }
  return (await env.Notification.requestPermission()) === "granted"
}
