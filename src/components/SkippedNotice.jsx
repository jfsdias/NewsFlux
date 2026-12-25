import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import { contentState } from "@/store/contentState"

const SkippedNotice = () => {
  const { hasSkipped } = useStore(contentState, { keys: ["hasSkipped"] })
  const { polyglot } = useStore(polyglotState)
  return hasSkipped ? (
    <span
      className="skipped-notice"
      role="status"
      style={{
        display: "block",
        color: "var(--nf-text-secondary, var(--color-text-2))",
        fontSize: "0.8125rem",
        lineHeight: 1.4,
      }}
    >
      {polyglot.t("article_list.skipped")}
    </span>
  ) : null
}
export default SkippedNotice
