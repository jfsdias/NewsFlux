import { Button, Message, Select } from "@arco-design/web-react"
import { IconCode, IconCopy, IconOrderedList } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useCallback, useEffect, useId, useMemo, useState } from "react"

import CustomTooltip from "@/components/ui/CustomTooltip"
import { polyglotState } from "@/hooks/useLanguage"
import useOptionalReaderModule from "@/hooks/useOptionalReaderModule"
import { ReaderConnectionRequired } from "@/platform/optional-reader-module"
import getCodeLineCount, {
  isCodeBlockLarge,
  shouldShowCodeLineNumbers,
  splitCodeIntoLogicalLines,
} from "@/utils/code-block"
import {
  LANGUAGE_DISPLAY_NAMES,
  normalizeCodeLanguage,
  SUPPORTED_LANGUAGES,
} from "@/utils/code-languages"
import scheduleWhenIdle from "@/utils/idle-callback"
import "./CodeBlock.css"

const loadHighlighting = () => import("./HighlightedCode")
const loadLanguageDetection = () => import("@/utils/code-language-detection")
const languageCache = new Map()
const MAX_CACHED_LANGUAGES = 100

const cacheLanguage = (code, language) => {
  if (languageCache.size >= MAX_CACHED_LANGUAGES) {
    languageCache.delete(languageCache.keys().next().value)
  }
  languageCache.set(code, language)
}

const PlainCodeBlock = ({ code, isWaiting, showLineNumbers, wrapLongLines }) => {
  const showNumbers = showLineNumbers && shouldShowCodeLineNumbers(code)
  const logicalLines = useMemo(
    () => (showNumbers && wrapLongLines ? splitCodeIntoLogicalLines(code) : null),
    [code, showNumbers, wrapLongLines],
  )
  const numberColumn = useMemo(
    () =>
      showNumbers && !wrapLongLines
        ? Array.from({ length: getCodeLineCount(code) }, (_, index) => index + 1).join("\n")
        : null,
    [code, showNumbers, wrapLongLines],
  )

  return (
    <pre aria-busy={isWaiting || undefined} className="hljs code-block-plain">
      {numberColumn !== null && (
        <span aria-hidden="true" className="code-block-line-numbers">
          {numberColumn}
        </span>
      )}
      <code>
        {logicalLines?.map((line, index) => (
          <span key={index} className="code-block-line code-block-line-numbered">
            <span aria-hidden="true" className="code-block-line-number">
              {index + 1}
            </span>
            {line}
          </span>
        )) ?? code}
      </code>
    </pre>
  )
}

const CodeBlock = ({ children: code, inView = true, languageHint }) => {
  const { polyglot } = useStore(polyglotState)
  const isLargeBlock = useMemo(() => isCodeBlockLarge(code), [code])
  const canAutoDetect = !isLargeBlock && /\S/.test(code)
  const sourceLanguage = normalizeCodeLanguage(languageHint)
  const [selectedLanguage, setSelectedLanguage] = useState(
    () => sourceLanguage ?? (canAutoDetect ? "auto" : "plaintext"),
  )
  const [detectedLanguage, setDetectedLanguage] = useState(() => languageCache.get(code) ?? null)
  const [highlightingEnabled, setHighlightingEnabled] = useState(
    () => !isLargeBlock && sourceLanguage !== "plaintext",
  )
  const [showLineNumbers, setShowLineNumbers] = useState(true)
  const [wrapLongLines, setWrapLongLines] = useState(false)
  const [isHighlightReady, setIsHighlightReady] = useState(false)
  const noticeId = useId()
  const language =
    selectedLanguage === "auto" ? (detectedLanguage ?? "plaintext") : selectedLanguage
  const shouldDetect =
    inView &&
    highlightingEnabled &&
    selectedLanguage === "auto" &&
    canAutoDetect &&
    detectedLanguage === null
  const {
    module: detector,
    error: detectionError,
    retry: retryDetection,
  } = useOptionalReaderModule("detect", loadLanguageDetection, shouldDetect, true)
  const isDetectionPending = shouldDetect && !detectionError
  const detectionNeedsConnection =
    shouldDetect && detectionError instanceof ReaderConnectionRequired
  const isUnknownLanguage =
    selectedLanguage === "auto" &&
    (detectedLanguage === "unknown" ||
      detectedLanguage === "plaintext" ||
      (shouldDetect && detectionError && !detectionNeedsConnection))
  const canHighlight = selectedLanguage !== "plaintext" && !isUnknownLanguage
  const highlightActive = highlightingEnabled && canHighlight
  const shouldHighlight =
    inView && highlightActive && !isDetectionPending && language !== "plaintext"
  const {
    module: highlighter,
    error: highlightError,
    retry: retryHighlight,
  } = useOptionalReaderModule("highlight", loadHighlighting, shouldHighlight && isHighlightReady)
  const HighlightedCode = highlighter?.default
  const needsConnection =
    detectionNeedsConnection ||
    (shouldHighlight && highlightError instanceof ReaderConnectionRequired)
  const isWaiting = isDetectionPending || (shouldHighlight && !HighlightedCode && !highlightError)
  const canShowLineNumbers = shouldShowCodeLineNumbers(code)
  const lineNumberWidth = useMemo(
    () => `${Math.max(2, String(getCodeLineCount(code)).length)}ch`,
    [code],
  )

  useEffect(() => {
    if (!shouldDetect || !detector) {
      return
    }
    return scheduleWhenIdle(() => {
      try {
        const detected = normalizeCodeLanguage(detector.default(code)) ?? "unknown"
        cacheLanguage(code, detected)
        setDetectedLanguage(detected)
      } catch (error) {
        console.error("Failed to detect code language:", error)
        cacheLanguage(code, "unknown")
        setDetectedLanguage("unknown")
      }
    })
  }, [code, detector, shouldDetect])

  useEffect(() => {
    if (!needsConnection) {
      return
    }
    const retry = detectionNeedsConnection ? retryDetection : retryHighlight
    globalThis.addEventListener("online", retry)
    return () => globalThis.removeEventListener("online", retry)
  }, [detectionNeedsConnection, needsConnection, retryDetection, retryHighlight])

  useEffect(() => {
    if (!shouldHighlight || isHighlightReady) {
      return
    }
    return scheduleWhenIdle(() => setIsHighlightReady(true))
  }, [isHighlightReady, shouldHighlight])

  const copyToClipboard = useCallback(() => {
    navigator.clipboard
      .writeText(code)
      .then(() => Message.success(polyglot.t("actions.copied")))
      .catch((error) => {
        console.error(error)
        Message.error(polyglot.t("actions.copy_failed"))
      })
  }, [code, polyglot])

  const highlightingLabel = polyglot.t(
    highlightActive ? "actions.disable_syntax_highlighting" : "actions.enable_syntax_highlighting",
  )
  const notice = needsConnection
    ? polyglot.t("actions.code_highlighting_offline")
    : isUnknownLanguage
      ? polyglot.t("actions.code_language_unknown")
      : null
  const plainCode = (
    <PlainCodeBlock
      code={code}
      isWaiting={isWaiting}
      showLineNumbers={showLineNumbers && canShowLineNumbers}
      wrapLongLines={wrapLongLines}
    />
  )
  const handleLanguageChange = (nextLanguage) => {
    setSelectedLanguage(nextLanguage)
    setHighlightingEnabled(nextLanguage !== "plaintext")
  }

  return (
    <div
      className={classNames("code-block-container", { "code-block-wrap": wrapLongLines })}
      style={{ "--code-line-number-width": lineNumberWidth }}
    >
      <div className="code-block-header">
        <LanguageSelector
          canAutoDetect={canAutoDetect}
          label={polyglot.t("actions.code_language")}
          language={selectedLanguage}
          polyglot={polyglot}
          setLanguage={handleLanguageChange}
        />
        <div className="code-block-actions">
          <CustomTooltip mini content={highlightingLabel}>
            <Button
              aria-describedby={notice ? noticeId : undefined}
              aria-label={highlightingLabel}
              aria-pressed={highlightActive}
              className="code-highlighting-toggle"
              disabled={!canHighlight}
              htmlType="button"
              icon={<IconCode aria-hidden="true" />}
              onClick={() => setHighlightingEnabled((enabled) => !enabled)}
            />
          </CustomTooltip>
          <CustomTooltip mini content={polyglot.t("actions.code_line_numbers")}>
            <Button
              aria-label={polyglot.t("actions.code_line_numbers")}
              aria-pressed={showLineNumbers && canShowLineNumbers}
              className="line-numbers-toggle"
              disabled={!canShowLineNumbers}
              htmlType="button"
              icon={<IconOrderedList aria-hidden="true" />}
              onClick={() => setShowLineNumbers((shown) => !shown)}
            />
          </CustomTooltip>
          <CustomTooltip mini content={polyglot.t("actions.code_word_wrap")}>
            <Button
              aria-label={polyglot.t("actions.code_word_wrap")}
              aria-pressed={wrapLongLines}
              className="word-wrap-toggle"
              htmlType="button"
              icon={
                <svg
                  aria-hidden="true"
                  className="arco-icon"
                  fill="none"
                  focusable="false"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="4"
                  viewBox="0 0 48 48"
                >
                  <path d="M6 10h36M6 22h28a8 8 0 0 1 0 16H22m6-6-6 6 6 6M6 38h8" />
                </svg>
              }
              onClick={() => setWrapLongLines((wrapped) => !wrapped)}
            />
          </CustomTooltip>
          <CustomTooltip mini content={polyglot.t("actions.copy_to_clipboard_tooltip")}>
            <Button
              aria-label={polyglot.t("actions.copy_to_clipboard_tooltip")}
              className="copy-button"
              htmlType="button"
              icon={<IconCopy aria-hidden="true" />}
              onClick={copyToClipboard}
            />
          </CustomTooltip>
        </div>
      </div>
      {notice && (
        <p
          className="code-block-notice"
          id={noticeId}
          role={needsConnection ? "status" : undefined}
        >
          {notice}
        </p>
      )}
      {shouldHighlight && isHighlightReady && HighlightedCode ? (
        <HighlightedCode
          language={language}
          showLineNumbers={showLineNumbers && canShowLineNumbers}
          wrapLongLines={wrapLongLines}
        >
          {code}
        </HighlightedCode>
      ) : (
        plainCode
      )}
    </div>
  )
}

const LanguageSelector = ({ canAutoDetect, label, language, polyglot, setLanguage }) => (
  <Select
    showSearch
    aria-label={label}
    className="language-selector"
    value={language}
    triggerProps={{
      autoAlignPopupWidth: false,
      autoAlignPopupMinWidth: true,
      boundaryDistance: { bottom: 8, left: 8, right: 8, top: 8 },
      className: "code-language-select-popup",
      position: "bl",
    }}
    onChange={setLanguage}
  >
    <Select.Option disabled={!canAutoDetect} value="auto">
      {polyglot.t("actions.code_language_auto")}
    </Select.Option>
    {SUPPORTED_LANGUAGES.map((lang) => (
      <Select.Option key={lang} value={lang}>
        {LANGUAGE_DISPLAY_NAMES[lang]}
      </Select.Option>
    ))}
  </Select>
)

export default CodeBlock
