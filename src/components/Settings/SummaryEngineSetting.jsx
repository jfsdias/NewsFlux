import { Input, Radio, Typography } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useId, useState } from "react"

import { PhoneAiDownload, PhoneAiStatus } from "./PhoneAiStatus"
import SettingItem from "./SettingItem"

import { polyglotState } from "@/hooks/useLanguage"
import useServerAiReady from "@/hooks/useServerAiReady"
import { isNative } from "@/platform/runtime"
import { deviceIntelligenceState } from "@/store/nativeAppState"
import { settingsState, updateSettings } from "@/store/settingsState"
import { canRunShortcuts, offersShortcuts, openShortcutUrl } from "@/utils/shortcut-launch"
import {
  buildShortcutPayload,
  buildShortcutPrompt,
  buildShortcutUrl,
  createNonce,
  parseShortcutResult,
  sanitizeShortcutName,
  SUMMARY_ENGINE_DEVICE,
  SUMMARY_ENGINE_SERVER,
  SUMMARY_ENGINE_SHORTCUT,
} from "@/utils/shortcut-summary"

import "./SummaryEngineSetting.css"

const GUIDE_STEPS = [
  "guide_step_create",
  "guide_step_dictionary",
  "guide_step_prompt",
  "guide_step_model",
  "guide_step_nonce",
  "guide_step_text",
  "guide_step_copy",
  "guide_step_output",
]

const TEST_MESSAGES = {
  sent: "guide_test_sent",
  format: "guide_test_format",
  mismatch: "guide_test_mismatch",
  no_clipboard: "guide_test_no_clipboard",
  not_apple: "guide_test_not_apple",
}

// Runs the Shortcut on a fixed sample article and checks what it pastes back. The test never
// touches a real article and keeps its nonce in this component only.
const ShortcutTest = ({ language, length, name, polyglot }) => {
  const [test, setTest] = useState({ nonce: null, status: null, answer: null })

  const start = () => {
    if (!canRunShortcuts()) {
      setTest({ nonce: null, status: "not_apple", answer: null })
      return
    }
    const nonce = createNonce()
    const prompt = buildShortcutPrompt({
      title: polyglot.t("article_intelligence.guide_sample_title"),
      text: polyglot.t("article_intelligence.guide_sample_text"),
      language,
      length,
    })
    setTest({ nonce, status: "sent", answer: null })
    openShortcutUrl(buildShortcutUrl({ name, payload: buildShortcutPayload({ nonce, prompt }) }))
  }

  const check = async () => {
    let clipboard
    try {
      clipboard = await globalThis.navigator.clipboard.readText()
    } catch {
      setTest((current) => ({ ...current, status: "no_clipboard" }))
      return
    }
    const parsed = parseShortcutResult(clipboard)
    setTest((current) => {
      if (!parsed) {
        return { ...current, status: "format", answer: null }
      }
      if (parsed.nonce !== current.nonce) {
        return { ...current, status: "mismatch", answer: null }
      }
      return { nonce: null, status: "ok", answer: parsed.summary }
    })
  }

  return (
    <div className="summary-engine-test">
      <div className="summary-engine-test__actions">
        <button className="summary-engine__button" type="button" onClick={start}>
          {polyglot.t("article_intelligence.guide_test")}
        </button>
        {test.nonce && (
          <button className="summary-engine__button" type="button" onClick={() => void check()}>
            {polyglot.t("article_intelligence.guide_test_paste")}
          </button>
        )}
      </div>
      {test.status && test.status !== "ok" && (
        <p className="summary-engine__note" role="status">
          {polyglot.t(`article_intelligence.${TEST_MESSAGES[test.status]}`)}
        </p>
      )}
      {test.status === "ok" && (
        <div className="summary-engine-test__ok" role="status">
          <p>{polyglot.t("article_intelligence.guide_test_ok")}</p>
          <p className="summary-engine-test__answer">{test.answer}</p>
        </div>
      )}
    </div>
  )
}

const ShortcutGuide = ({ name, polyglot }) => (
  <div className="summary-engine-guide" data-testid="shortcut-setup-guide">
    <p>{polyglot.t("article_intelligence.guide_requirements")}</p>
    <ol className="summary-engine-guide__steps">
      {GUIDE_STEPS.map((step) => (
        <li key={step}>{polyglot.t(`article_intelligence.${step}`, { name })}</li>
      ))}
    </ol>
    <h4>{polyglot.t("article_intelligence.guide_model_title")}</h4>
    <p>{polyglot.t("article_intelligence.guide_model_body")}</p>
    <h4>{polyglot.t("article_intelligence.guide_use_title")}</h4>
    <p>{polyglot.t("article_intelligence.guide_use_body")}</p>
    <p className="summary-engine__note">{polyglot.t("article_intelligence.guide_limits")}</p>
  </div>
)

/**
 * Settings › Summaries › Summary engine: the NewsFlux server (default) or a Shortcut on this
 * iPhone, with the Shortcut's name, its setup guide and a test.
 */
const SummaryEngineSetting = () => {
  const { polyglot } = useStore(polyglotState)
  const { aiSummaryEngine, aiSummaryLanguage, aiSummaryLength, aiSummaryShortcutName } = useStore(
    settingsState,
    {
      keys: ["aiSummaryEngine", "aiSummaryLanguage", "aiSummaryLength", "aiSummaryShortcutName"],
    },
  )
  const [guideOpen, setGuideOpen] = useState(false)
  const [nameDraft, setNameDraft] = useState(null)
  const guideId = useId()
  const nameId = useId()
  const shortcutOffered = !isNative && offersShortcuts()
  const stored =
    aiSummaryEngine === SUMMARY_ENGINE_SHORTCUT && !shortcutOffered
      ? SUMMARY_ENGINE_SERVER
      : aiSummaryEngine
  const shortcut = stored === SUMMARY_ENGINE_SHORTCUT
  const { name: deviceName, summarize, translate } = useStore(deviceIntelligenceState)
  const deviceReady = summarize || translate
  // Always true on the web, where this page does not exist without the server.
  const serverReady = useServerAiReady()
  const engine = serverReady ? stored : SUMMARY_ENGINE_DEVICE

  const commitName = () => {
    if (nameDraft !== null) {
      updateSettings({
        aiSummaryShortcutName: sanitizeShortcutName(nameDraft, aiSummaryShortcutName),
      })
      setNameDraft(null)
    }
  }

  return (
    <SettingItem
      description={polyglot.t("article_intelligence.engine_description")}
      title={polyglot.t("article_intelligence.engine_label")}
    >
      <div className="summary-engine" data-testid="summary-engine-setting">
        <Radio.Group
          aria-label={polyglot.t("article_intelligence.engine_label")}
          className="summary-engine__choices"
          direction="vertical"
          value={engine}
          onChange={(value) => updateSettings({ aiSummaryEngine: value })}
        >
          <Radio disabled={!serverReady} value={SUMMARY_ENGINE_SERVER}>
            {polyglot.t("article_intelligence.engine_server")}
          </Radio>
          {isNative ? (
            <Radio disabled={!deviceReady} value={SUMMARY_ENGINE_DEVICE}>
              {polyglot.t("article_intelligence.engine_device", { name: deviceName })}
            </Radio>
          ) : shortcutOffered ? (
            <Radio value={SUMMARY_ENGINE_SHORTCUT}>
              {polyglot.t("article_intelligence.engine_shortcut")}
            </Radio>
          ) : null}
        </Radio.Group>
        {/* What the phone's AI does when it is the choice, or why it cannot be. */}
        {isNative && (engine === SUMMARY_ENGINE_DEVICE || !summarize) && (
          <>
            <Typography.Text className="summary-engine__note" type="secondary">
              <PhoneAiStatus polyglot={polyglot} />
            </Typography.Text>
            <PhoneAiDownload polyglot={polyglot} />
          </>
        )}
        {shortcut && (
          <>
            <Typography.Text className="summary-engine__note" type="secondary">
              {polyglot.t("article_intelligence.engine_shortcut_note")}
            </Typography.Text>
            {!canRunShortcuts() && (
              <Typography.Text className="summary-engine__note" role="status" type="warning">
                {polyglot.t("article_intelligence.engine_not_apple")}
              </Typography.Text>
            )}
            <div className="summary-engine__name">
              <label htmlFor={nameId}>
                {polyglot.t("article_intelligence.shortcut_name_label")}
              </label>
              <Input
                autoComplete="off"
                className="summary-engine__name-input"
                id={nameId}
                maxLength={64}
                value={nameDraft ?? aiSummaryShortcutName}
                onBlur={commitName}
                onChange={(value) => setNameDraft(value)}
                onPressEnter={commitName}
              />
              <Typography.Text className="summary-engine__note" type="secondary">
                {polyglot.t("article_intelligence.shortcut_name_hint")}
              </Typography.Text>
            </div>
            <button
              aria-controls={guideId}
              aria-expanded={guideOpen}
              className="summary-engine__button summary-engine__guide-toggle"
              type="button"
              onClick={() => setGuideOpen((open) => !open)}
            >
              {polyglot.t(
                guideOpen ? "article_intelligence.guide_hide" : "article_intelligence.guide_show",
              )}
            </button>
            <div hidden={!guideOpen} id={guideId}>
              {guideOpen && (
                <>
                  <ShortcutGuide name={aiSummaryShortcutName} polyglot={polyglot} />
                  <ShortcutTest
                    language={aiSummaryLanguage}
                    length={aiSummaryLength}
                    name={aiSummaryShortcutName}
                    polyglot={polyglot}
                  />
                </>
              )}
            </div>
          </>
        )}
      </div>
    </SettingItem>
  )
}

export default SummaryEngineSetting
