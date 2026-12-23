import { Button } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"

import { prepareDeviceIntelligence } from "@/platform/device-intelligence"
import { deviceIntelligenceState } from "@/store/nativeAppState"

const REASONS = new Set([
  "UNSUPPORTED_DEVICE",
  "TURNED_OFF",
  "PREPARING",
  "NEEDS_DOWNLOAD",
  "NEEDS_UPDATE",
])

/** Phone app: whether the phone's own AI can write, or why not. */
export const PhoneAiStatus = ({ polyglot }) => {
  const { name, progress, reason, summarize } = useStore(deviceIntelligenceState)
  const t = (key, options) => polyglot.t(`article_intelligence.device_${key}`, options)
  if (summarize) {
    return t("ready", { name })
  }
  if (reason === "PREPARING" && progress !== null) {
    return t("reason_downloading", { percent: Math.round(progress * 100) })
  }
  return t(`reason_${REASONS.has(reason) ? reason.toLowerCase() : "unavailable"}`)
}

/** Android downloads its model once, and only when asked. */
export const PhoneAiDownload = ({ polyglot }) => {
  const { reason } = useStore(deviceIntelligenceState)
  return reason === "NEEDS_DOWNLOAD" ? (
    <Button onClick={() => void prepareDeviceIntelligence()}>
      {polyglot.t("article_intelligence.device_download")}
    </Button>
  ) : null
}
