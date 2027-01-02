import { IconDown } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { cloneElement, useState } from "react"

import AccessibleModal from "@/components/ui/AccessibleModal"
import SheetScrollFade from "@/components/ui/SheetScrollFade"
import { polyglotState } from "@/hooks/useLanguage"
import { settingsState, updateSettings } from "@/store/settingsState"
import {
  chooseReaderStyle,
  findReaderStyle,
  isSameReaderStyle,
  READER_STYLE_SETTINGS,
  READER_STYLES,
} from "@/utils/reader-styles"
import {
  getReaderTheme,
  READER_LINE_HEIGHT_OPTIONS,
  READER_THEME_AUTO,
  READER_THEME_OPTIONS,
} from "@/utils/reader-themes"
import {
  createFontFamilyOptions,
  MAX_ARTICLE_FONT_SIZE,
  MIN_ARTICLE_FONT_SIZE,
} from "@/utils/settings-options"
import "./ReaderTextSheet.css"

const QUICK_FONTS = ["system-ui", "serif", "sans-serif"]
const FONT_SIZE_STEPS = [1, 1.1, 1.2, 1.3, 1.4, 1.5]
const WIDTH_PRESETS = [
  { key: "narrow", value: 55 },
  { key: "medium", value: 69 },
  { key: "wide", value: 77 },
]

// The usual dimming would hide what a style does to the story.
const STORY_IN_SIGHT = { backgroundColor: "rgb(0 0 0 / 18%)" }

const nearestIndex = (values, target) => {
  let best = 0
  for (const [index, value] of values.entries()) {
    if (Math.abs(value - target) < Math.abs(values[best] - target)) {
      best = index
    }
  }
  return best
}

const roundStep = (value) => Math.round(value * 100) / 100

/** What the sheet holds. Unmounted with it, so the sheet always opens short. */
const TextChoices = ({ optimizedReading }) => {
  const { polyglot } = useStore(polyglotState)
  const settings = useStore(settingsState, { keys: [...READER_STYLE_SETTINGS, "readerOwnStyle"] })
  const { articleWidth, fontFamily, fontSize, readerLineHeight, readerOwnStyle, readerTheme } =
    settings
  const [customizing, setCustomizing] = useState(false)
  const [moreFontsOpen, setMoreFontsOpen] = useState(false)

  const fontOptions = createFontFamilyOptions(polyglot)
  const quickFonts = QUICK_FONTS.map((value) =>
    fontOptions.find((option) => option.value === value),
  ).filter((option) => option !== undefined)
  const otherFonts = fontOptions.filter((option) => !QUICK_FONTS.includes(option.value))
  const usesOtherFont = !QUICK_FONTS.includes(fontFamily)
  const showOtherFonts = moreFontsOpen || usesOtherFont

  const widthIndex = nearestIndex(
    WIDTH_PRESETS.map(({ value }) => value),
    articleWidth,
  )
  // The system text size may enlarge the root (public/boot-theme.js).
  const rootSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  const sizeIndex = nearestIndex(FONT_SIZE_STEPS, fontSize)
  const currentStyle = findReaderStyle(settings)
  // The sheet wears the reading theme; the body keeps the app's own colours, which "auto" follows.
  const appColors = getComputedStyle(document.body)

  const changeSize = (direction) => {
    const next =
      direction > 0
        ? FONT_SIZE_STEPS.find((step) => step > fontSize + 0.001)
        : FONT_SIZE_STEPS.findLast((step) => step < fontSize - 0.001)
    if (next !== undefined) {
      updateSettings({ fontSize: roundStep(next) })
    }
  }

  const fontButton = ({ label, value }) => (
    <button
      key={value}
      aria-pressed={fontFamily === value}
      className="reader-sheet__font"
      type="button"
      onClick={() => updateSettings({ fontFamily: value })}
    >
      <b aria-hidden="true" style={{ fontFamily: value }}>
        Aa
      </b>
      <span>{label}</span>
    </button>
  )

  return (
    <>
      <section aria-labelledby="reader-sheet-style" className="reader-sheet__field">
        <div className="reader-sheet__label" id="reader-sheet-style">
          {polyglot.t("reader_chrome.style")}
        </div>
        <div className="reader-sheet__styles">
          {READER_STYLES.map((style) => {
            const theme = getReaderTheme(style.settings.readerTheme)
            return (
              <button
                key={style.key}
                aria-pressed={currentStyle === style.key}
                className="reader-sheet__style"
                data-leading={style.settings.readerLineHeight}
                data-reader-style={style.key}
                type="button"
                style={{
                  background:
                    theme?.background ?? appColors.getPropertyValue("--nf-surface-content"),
                  color: theme?.text ?? appColors.getPropertyValue("--nf-reader-text"),
                }}
                onClick={() => updateSettings(chooseReaderStyle(settings, style.settings))}
              >
                <span aria-hidden="true" className="reader-sheet__style-sample">
                  <b
                    style={{
                      fontFamily: style.settings.fontFamily,
                      fontSize: `${style.settings.fontSize * 1.25}rem`,
                    }}
                  >
                    Aa
                  </b>
                  <span className="reader-sheet__style-lines">
                    <i />
                    <i />
                    <i />
                  </span>
                </span>
                <span>{polyglot.t(`reader_chrome.style_${style.key}`)}</span>
              </button>
            )
          })}
        </div>
        {readerOwnStyle && !isSameReaderStyle(readerOwnStyle, settings) && (
          <button
            className="reader-sheet__own-style"
            type="button"
            onClick={() => updateSettings(chooseReaderStyle(settings, readerOwnStyle))}
          >
            {polyglot.t("reader_chrome.style_own")}
          </button>
        )}
      </section>

      <section aria-labelledby="reader-sheet-size" className="reader-sheet__field">
        <div className="reader-sheet__label" id="reader-sheet-size">
          {polyglot.t("reader_chrome.size")}
          <span className="reader-sheet__value">{Math.round(fontSize * rootSize)} px</span>
        </div>
        <div className="reader-sheet__stepper">
          <button
            aria-label={polyglot.t("reader_chrome.smaller_text")}
            className="reader-sheet__step"
            disabled={fontSize <= MIN_ARTICLE_FONT_SIZE}
            type="button"
            onClick={() => changeSize(-1)}
          >
            <span style={{ fontSize: "0.875rem" }}>A</span>
          </button>
          <div aria-hidden="true" className="reader-sheet__dots">
            {FONT_SIZE_STEPS.map((step, index) => (
              <i key={step} className={index === sizeIndex ? "on" : undefined} />
            ))}
          </div>
          <button
            aria-label={polyglot.t("reader_chrome.larger_text")}
            className="reader-sheet__step"
            disabled={fontSize >= MAX_ARTICLE_FONT_SIZE}
            type="button"
            onClick={() => changeSize(1)}
          >
            <span style={{ fontSize: "1.375rem" }}>A</span>
          </button>
        </div>
      </section>

      <button
        aria-expanded={customizing}
        className="reader-sheet__customize"
        type="button"
        onClick={() => setCustomizing((open) => !open)}
      >
        <span>{polyglot.t("reader_chrome.customize")}</span>
        <IconDown aria-hidden="true" />
      </button>

      {customizing && (
        <>
          <section aria-labelledby="reader-sheet-theme" className="reader-sheet__field">
            <div className="reader-sheet__label" id="reader-sheet-theme">
              {polyglot.t("reader_chrome.theme")}
            </div>
            <div className="reader-sheet__themes">
              {READER_THEME_OPTIONS.map(({ background, labelKey, text, value }) => (
                <button
                  key={value}
                  aria-pressed={readerTheme === value}
                  className="reader-sheet__theme"
                  type="button"
                  onClick={() => updateSettings({ readerTheme: value })}
                >
                  <span
                    aria-hidden="true"
                    className="reader-sheet__swatch"
                    data-auto={value === READER_THEME_AUTO ? "" : undefined}
                    style={background ? { background, color: text } : undefined}
                  >
                    {background ? "Aa" : ""}
                  </span>
                  <span>{polyglot.t(labelKey)}</span>
                </button>
              ))}
            </div>
          </section>

          <section aria-labelledby="reader-sheet-font" className="reader-sheet__field">
            <div className="reader-sheet__label" id="reader-sheet-font">
              {polyglot.t("reader_chrome.font")}
            </div>
            <div className="reader-sheet__fonts">
              {quickFonts.map((option) => fontButton(option))}
              <button
                aria-expanded={showOtherFonts}
                aria-pressed={usesOtherFont}
                className="reader-sheet__font"
                type="button"
                onClick={() => setMoreFontsOpen((open) => !open)}
              >
                <b aria-hidden="true">…</b>
                <span>{polyglot.t("reader_chrome.more")}</span>
              </button>
            </div>
            {showOtherFonts && (
              <div className="reader-sheet__fonts reader-sheet__fonts--more">
                {otherFonts.map((option) => fontButton(option))}
              </div>
            )}
          </section>

          <section aria-labelledby="reader-sheet-width" className="reader-sheet__field">
            <div className="reader-sheet__label" id="reader-sheet-width">
              {polyglot.t("reader_chrome.line_width")}
            </div>
            <div
              aria-labelledby="reader-sheet-width"
              className="reader-sheet__segments"
              role="group"
            >
              {WIDTH_PRESETS.map(({ key, value }, index) => (
                <button
                  key={key}
                  aria-pressed={index === widthIndex}
                  type="button"
                  onClick={() => updateSettings({ articleWidth: value })}
                >
                  {polyglot.t(`reader_chrome.width_${key}`)}
                </button>
              ))}
            </div>
          </section>

          <section aria-labelledby="reader-sheet-leading" className="reader-sheet__field">
            <div className="reader-sheet__label" id="reader-sheet-leading">
              {polyglot.t("reader_chrome.line_height")}
            </div>
            <div
              aria-labelledby="reader-sheet-leading"
              className="reader-sheet__segments"
              role="group"
            >
              {READER_LINE_HEIGHT_OPTIONS.map(({ labelKey, value }) => (
                <button
                  key={value}
                  aria-pressed={readerLineHeight === value}
                  type="button"
                  onClick={() => updateSettings({ readerLineHeight: value })}
                >
                  {polyglot.t(labelKey)}
                </button>
              ))}
            </div>
          </section>

          <div className="reader-sheet__row">
            <div className="reader-sheet__row-text">
              <span id="reader-sheet-optimized">{polyglot.t("content.optimized_reading")}</span>
              <p>{polyglot.t("reader_chrome.optimized_description")}</p>
            </div>
            <button
              aria-checked={optimizedReading.enabled}
              aria-labelledby="reader-sheet-optimized"
              className="reader-sheet__switch"
              disabled={!optimizedReading.available}
              role="switch"
              type="button"
              onClick={() => optimizedReading.onChange(!optimizedReading.enabled)}
            >
              <span className="reader-sheet__track">
                <span className="reader-sheet__knob" />
              </span>
            </button>
          </div>
        </>
      )}
    </>
  )
}

/**
 * "Aa" sheet: ready-made styles and the text size, short enough to see the story change behind it.
 * Customize opens the other choices a style is made of (reader theme, font, line width, line height)
 * and Optimized reading. It edits the same persisted reader settings the Appearance tab uses; the
 * Optimized reading choice stays owned by ArticleDetail.
 */
const ReaderTextSheet = ({ onClose, optimizedReading, visible }) => {
  const { polyglot } = useStore(polyglotState)
  const { readerTheme } = useStore(settingsState, { keys: ["readerTheme"] })

  return (
    <AccessibleModal
      maskClosable
      unmountOnExit
      className="reader-sheet reader-scroll-sheet"
      closeLabel={polyglot.t("reader_chrome.close")}
      dialogLabel={polyglot.t("reader_chrome.text_options")}
      fallbackFocusSelector="[data-reader-text-trigger]"
      footer={null}
      maskStyle={STORY_IN_SIGHT}
      title={polyglot.t("reader_chrome.text_title")}
      visible={visible}
      wrapClassName="reader-sheet-wrap"
      modalRender={(modal) =>
        cloneElement(modal, {
          "data-reader-theme": readerTheme === READER_THEME_AUTO ? undefined : readerTheme,
        })
      }
      onCancel={onClose}
    >
      <div className="reader-sheet-scroll-content">
        <TextChoices optimizedReading={optimizedReading} />
      </div>
      <SheetScrollFade scrollerSelector=".arco-modal" />
    </AccessibleModal>
  )
}

export default ReaderTextSheet
