const REASONS = new Set([
  "UNSUPPORTED_DEVICE",
  "TURNED_OFF",
  "PREPARING",
  "NEEDS_DOWNLOAD",
  "NEEDS_UPDATE",
])

// These say the server writes meanwhile, which is only true once the app has its address.
const NAMES_THE_SERVER = new Set(["downloading", "unsupported_device", "preparing"])

/** The text key (after `article_intelligence.device_`) for why the phone's AI cannot write. */
const phoneAiReasonKey = ({ reason, progress, hasAddress }) => {
  let key = REASONS.has(reason) ? reason.toLowerCase() : "unavailable"
  if (reason === "PREPARING" && progress !== null) {
    key = "downloading"
  }
  return `reason_${key}${!hasAddress && NAMES_THE_SERVER.has(key) ? "_no_address" : ""}`
}

export default phoneAiReasonKey
