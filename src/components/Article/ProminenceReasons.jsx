import { useStore } from "@nanostores/react"

import ReaderActionSheet from "./ReaderActionSheet"

import { polyglotState } from "@/hooks/useLanguage"
import { PROMINENCE_WEIGHTS } from "@/utils/prominence/score"

function prominenceReasons({ components, otherSources, affinityFromServer }) {
  const keys = Object.keys(components)
    .filter((key) => components[key] * PROMINENCE_WEIGHTS[key] > 0)
    .toSorted(
      (a, b) => components[b] * PROMINENCE_WEIGHTS[b] - components[a] * PROMINENCE_WEIGHTS[a],
    )
    .slice(0, 3)
  return keys.length > 0
    ? keys.map((key) =>
        key === "coverage" && otherSources === 1
          ? "one"
          : key === "affinity" && affinityFromServer
            ? "affinity_server"
            : key,
      )
    : ["fallback"]
}

/** "Why is this large?": the three reasons that weigh the most. */
const ProminenceReasons = ({ prominence, onClose }) => {
  const { polyglot } = useStore(polyglotState)
  return (
    <ReaderActionSheet
      visible
      closeLabel={polyglot.t("reader_chrome.close")}
      label={polyglot.t("prominence.why")}
      title={polyglot.t("prominence.why")}
      onClose={onClose}
    >
      <ul className="prominence-reasons">
        {prominenceReasons(prominence).map((key) => (
          <li key={key}>{polyglot.t(`prominence.${key}`, { n: prominence.otherSources })}</li>
        ))}
      </ul>
    </ReaderActionSheet>
  )
}

export default ProminenceReasons
