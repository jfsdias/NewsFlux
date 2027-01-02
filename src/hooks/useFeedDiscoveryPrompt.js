import { useRef, useState } from "react"

import { buildDiscoveryPrompt } from "@/utils/feed-discovery"

/**
 * The candidate choose / confirm prompt shared by Add Feed and Discover's Follow. The prompt keeps
 * its content while its dialog plays the exit transition (`visible: false`) and is cleared only
 * after it closes; the pending discovery resolves as soon as the user answers.
 */
const useFeedDiscoveryPrompt = () => {
  const [discoveryPrompt, setDiscoveryPrompt] = useState(
    /** @type {{ candidates: import("@/utils/feed-discovery").DiscoveryCandidate[], mode: string, visible: boolean } | null} */ (
      null
    ),
  )
  const [selectedDiscoveryUrl, setSelectedDiscoveryUrl] = useState("")
  const discoveryResolverRef = useRef(
    /** @type {((value: import("@/utils/feed-discovery").DiscoveryCandidate | null) => void) | null} */ (
      null
    ),
  )

  const handleDiscoveryPromptAfterClose = () => {
    setDiscoveryPrompt(null)
    setSelectedDiscoveryUrl("")
  }

  const resolveDiscoveryCandidate = (candidates) =>
    new Promise((resolve) => {
      discoveryResolverRef.current = resolve
      const { mode, selectedUrl } = buildDiscoveryPrompt(candidates)
      setSelectedDiscoveryUrl(selectedUrl)
      setDiscoveryPrompt({
        candidates,
        mode,
        visible: true,
      })
    })

  /**
   * @param {import("@/utils/feed-discovery").DiscoveryCandidate | null} [candidate]
   */
  const finishDiscoveryPrompt = (candidate = null) => {
    const resolve = discoveryResolverRef.current
    discoveryResolverRef.current = null
    setDiscoveryPrompt((current) => (current ? { ...current, visible: false } : current))
    resolve?.(candidate)
  }

  const handleConfirmDiscoveredFeed = () => {
    const candidate = discoveryPrompt?.candidates.find(({ url }) => url === selectedDiscoveryUrl)
    if (candidate) {
      finishDiscoveryPrompt(candidate)
    }
  }

  return {
    discoveryPrompt,
    finishDiscoveryPrompt,
    handleConfirmDiscoveredFeed,
    handleDiscoveryPromptAfterClose,
    resolveDiscoveryCandidate,
    selectedDiscoveryUrl,
    setSelectedDiscoveryUrl,
  }
}

export default useFeedDiscoveryPrompt
