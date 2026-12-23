import { Button } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"

import { prepareDeviceIntelligence } from "@/platform/device-intelligence"
import { deviceIntelligenceState, readerAddressState } from "@/store/nativeAppState"
import phoneAiReasonKey from "@/utils/phone-ai-text"

/** Phone app: whether the phone's own AI can write, or why not. */
export const PhoneAiStatus = ({ polyglot }) => {
  const { name, progress, reason, summarize } = useStore(deviceIntelligenceState)
  const hasAddress = useStore(readerAddressState) !== ""
  const t = (key, options) => polyglot.t(`article_intelligence.device_${key}`, options)
  if (summarize) {
    return t(hasAddress ? "ready" : "ready_no_address", { name })
  }
  return t(phoneAiReasonKey({ reason, progress, hasAddress }), {
    percent: Math.round((progress ?? 0) * 100),
  })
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
