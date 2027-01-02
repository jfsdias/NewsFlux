import { Radio, Typography } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import SettingItem from "./SettingItem"

import { polyglotState } from "@/hooks/useLanguage"
import { authState } from "@/store/authState"
import { settingsState, updateSettings } from "@/store/settingsState"
import { storyCandidateState } from "@/store/storyCandidateState"
import { getAuthSessionKey } from "@/utils/auth"
import { getStoryProfiles, storyCandidateRankingEndpoint } from "@/utils/story-candidate-api"
import { isKnownProfileReasonCode } from "@/utils/story-candidate-request"

import "./SimilarityProfileSetting.css"

// The similarity model list in Settings > AI & Summaries. The server declares the profiles
// (GET /v1/profiles); this list only chooses among them, it never names a model freely. The
// section renders only in builds with VITE_STORY_CANDIDATE_RANKING=1.
const SimilarityProfileSetting = () => {
  const { polyglot } = useStore(polyglotState)
  const auth = useStore(authState)
  const { similarityProfile } = useStore(settingsState, { keys: ["similarityProfile"] })
  const { profileFallback } = useStore(storyCandidateState, { keys: ["profileFallback"] })
  const [state, setState] = useState(
    /** @type {{ status: string, profiles: Object[] | null, defaultId: string | null }} */ ({
      status: "loading",
      profiles: null,
      defaultId: null,
    }),
  )
  const enabled = storyCandidateRankingEndpoint() !== null
  const authSessionKey = getAuthSessionKey(auth)

  useEffect(() => {
    if (!enabled) {
      return
    }
    const controller = new AbortController()
    const load = async () => {
      try {
        const document = await getStoryProfiles({
          signal: controller.signal,
          auth: authState.get(),
        })
        if (!controller.signal.aborted) {
          setState({ status: "ready", profiles: document.profiles, defaultId: document.default })
        }
      } catch {
        if (!controller.signal.aborted) {
          setState({ status: "error", profiles: null, defaultId: null })
        }
      }
    }
    void load()
    return () => controller.abort()
  }, [enabled, authSessionKey])

  if (!enabled) {
    return null
  }

  const value = similarityProfile ?? state.defaultId ?? undefined
  // The server answered PROFILE_UNAVAILABLE for the chosen profile and fell back to the default.
  const showFallbackWarning = Boolean(similarityProfile) && profileFallback

  return (
    <SettingItem
      description={polyglot.t("similarity_profile.description")}
      title={polyglot.t("similarity_profile.label")}
    >
      {state.status === "loading" && (
        <Typography.Text role="status" type="secondary">
          {polyglot.t("similarity_profile.loading")}
        </Typography.Text>
      )}
      {state.status === "error" && (
        <Typography.Text role="status" type="error">
          {polyglot.t("similarity_profile.error")}
        </Typography.Text>
      )}
      {state.profiles && (
        <Radio.Group
          aria-label={polyglot.t("similarity_profile.label")}
          className="similarity-profile-list"
          direction="vertical"
          value={value}
          onChange={(next) =>
            updateSettings({ similarityProfile: next === state.defaultId ? null : next })
          }
        >
          {state.profiles.map((profile) => (
            <Radio
              key={profile.id}
              className="similarity-profile-option"
              disabled={!profile.available}
              value={profile.id}
            >
              <span className="similarity-profile-option__label">{profile.label}</span>
              <span className="similarity-profile-option__seals">
                <span className="similarity-profile-seal">
                  {polyglot.t(
                    profile.locality === "local"
                      ? "similarity_profile.seal_local"
                      : "similarity_profile.seal_hosted",
                  )}
                </span>
                {profile.calibration.status === "provisional" && (
                  <span className="similarity-profile-seal similarity-profile-seal--warning">
                    {polyglot.t("similarity_profile.calibration_provisional")}
                  </span>
                )}
                {profile.id === state.defaultId && (
                  <span className="similarity-profile-seal">
                    {polyglot.t("similarity_profile.server_default")}
                  </span>
                )}
                {!profile.available && (
                  <span className="similarity-profile-seal similarity-profile-seal--error">
                    {/* Only locale strings keyed by a known reason code: raw server text never renders. */}
                    {polyglot.t(
                      isKnownProfileReasonCode(profile.reasonCode)
                        ? `similarity_profile.reasons.${profile.reasonCode}`
                        : "similarity_profile.unavailable",
                    )}
                  </span>
                )}
              </span>
            </Radio>
          ))}
        </Radio.Group>
      )}
      {showFallbackWarning && (
        <Typography.Text className="ai-preference-status" role="status" type="warning">
          {polyglot.t("similarity_profile.fallback_warning")}
        </Typography.Text>
      )}
    </SettingItem>
  )
}

export default SimilarityProfileSetting
