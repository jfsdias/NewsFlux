import { Button, Radio } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { Fragment } from "react"

import AccessibleModal from "@/components/ui/AccessibleModal"
import { polyglotState } from "@/hooks/useLanguage"
import { getDiscoveryCandidateLabels } from "@/utils/feed-discovery"

// <wbr> after path punctuation lets a long URL wrap at segment boundaries instead of mid-word.
export const UrlText = ({ value }) =>
  (value.match(/[^/?&=#]+[/?&=#]*|[/?&=#]+/g) ?? []).map((part, index) => (
    <Fragment key={`${index}:${part}`}>
      {index > 0 && <wbr />}
      {part}
    </Fragment>
  ))

const DiscoveryCandidateLabel = ({ candidate }) => {
  const { primary, secondary } = getDiscoveryCandidateLabels(candidate)

  return (
    <>
      <span className="add-feed-discovery-candidate-title">
        {secondary === null ? <UrlText value={primary} /> : primary}
      </span>
      {secondary !== null && (
        <span className="add-feed-discovery-candidate-url">
          <UrlText value={secondary} />
        </span>
      )}
    </>
  )
}

/**
 * The "Subscribe to this source?" / "Choose a source" dialog shared by Add Feed and Discover's Follow.
 * `prompt` and the selection come from useFeedDiscoveryPrompt; `children` render under the
 * candidates (Discover puts its folder picker there).
 *
 * @param {{ children?: import("react").ReactNode, confirmDisabled?: boolean, confirmLabel?: string,
 *   fallbackFocusSelector?: string, onAfterClose: () => void, onCancel: () => void,
 *   onConfirm: () => void, onSelectUrl: (url: string) => void,
 *   prompt: { candidates: import("@/utils/feed-discovery").DiscoveryCandidate[], mode: string,
 *   visible: boolean } | null, selectedUrl: string }} props
 */
const FeedDiscoveryPrompt = ({
  children = null,
  confirmDisabled = false,
  confirmLabel,
  fallbackFocusSelector,
  onAfterClose,
  onCancel,
  onConfirm,
  onSelectUrl,
  prompt,
  selectedUrl,
}) => {
  const { polyglot } = useStore(polyglotState)
  const discoveryTitle = polyglot.t(
    prompt?.mode === "confirm"
      ? "main.add_feed_discover_single_title"
      : "main.add_feed_discover_multiple_title",
  )

  return (
    <AccessibleModal
      afterClose={onAfterClose}
      className="add-feed-discovery-modal"
      closeLabel={polyglot.t("actions.close_dialog", { name: discoveryTitle })}
      dialogLabel={discoveryTitle}
      fallbackFocusSelector={fallbackFocusSelector}
      maskStyle={{ zIndex: 1010 }}
      title={discoveryTitle}
      visible={Boolean(prompt?.visible)}
      wrapStyle={{ zIndex: 1011 }}
      footer={
        <>
          <Button onClick={() => onCancel()}>{polyglot.t("main.add_feed_discover_cancel")}</Button>
          <Button disabled={!selectedUrl || confirmDisabled} type="primary" onClick={onConfirm}>
            {confirmLabel ?? polyglot.t("main.add_feed_discover_subscribe")}
          </Button>
        </>
      }
      onCancel={() => onCancel()}
    >
      {prompt?.mode === "confirm" ? (
        <>
          <p>{polyglot.t("main.add_feed_discover_single_description")}</p>
          <div className="add-feed-discovery-candidates">
            {prompt.candidates.map((candidate) => (
              <div key={candidate.url} className="add-feed-discovery-candidate">
                <DiscoveryCandidateLabel candidate={candidate} />
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <p>{polyglot.t("main.add_feed_discover_multiple_description")}</p>
          <Radio.Group
            aria-label={discoveryTitle}
            className="add-feed-discovery-candidates"
            direction="vertical"
            value={selectedUrl}
            onChange={onSelectUrl}
          >
            {prompt?.candidates.map((candidate) => (
              <Radio
                key={candidate.url}
                className="add-feed-discovery-candidate"
                value={candidate.url}
              >
                <DiscoveryCandidateLabel candidate={candidate} />
              </Radio>
            ))}
          </Radio.Group>
        </>
      )}
      {children}
    </AccessibleModal>
  )
}

export default FeedDiscoveryPrompt
