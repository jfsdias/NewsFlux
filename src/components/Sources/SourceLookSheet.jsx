import { IconCheck } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import HomeSheet from "@/components/Home/HomeSheet"
import FeedSourceMark from "@/components/ui/FeedSourceMark"
import { polyglotState } from "@/hooks/useLanguage"
import bookFoldState from "@/store/bookFoldState"
import { sourceTintsState, updateSettings } from "@/store/settingsState"
import { closeSourceLook, sourceLookState } from "@/store/sourceLookState"
import {
  getSourceTintChoice,
  setSourceTintChoice,
  SOURCE_TINT_CHOICES,
  SOURCE_TINT_HUES,
} from "@/utils/source-tint"

import "./SourceLookSheet.css"

/** How one source looks, kept on this device: the colour of its mark. Opened by `openSourceLook`. */
const SourceLookSheet = () => {
  const { polyglot } = useStore(polyglotState)
  const sourceTints = useStore(sourceTintsState)
  const look = useStore(sourceLookState)
  const bookFold = useStore(bookFoldState)
  if (!look) {
    return null
  }
  const { feed, open, x } = look
  const current = getSourceTintChoice(sourceTints, feed.id)

  return (
    <HomeSheet
      fallbackFocusSelector={`[data-feed-edit-id="${feed.id}"], .list-title-button`}
      page={bookFold && x > bookFold.hingeLeft ? "right" : "left"}
      title={polyglot.t("sources.look_title")}
      visible={open}
      onClose={closeSourceLook}
    >
      <p className="source-look-name">
        <FeedSourceMark feed={feed} size={24} />
        <span>{feed.title}</span>
      </p>
      <h3 className="source-look-heading">{polyglot.t("sources.look_color")}</h3>
      <p className="source-look-hint">{polyglot.t("sources.look_color_hint")}</p>
      <div
        aria-label={polyglot.t("sources.look_color")}
        className="source-look-choices"
        role="radiogroup"
      >
        {SOURCE_TINT_CHOICES.map((choice) => {
          const checked = choice === current
          const hue = SOURCE_TINT_HUES[choice]
          return (
            <button
              key={choice}
              aria-checked={checked}
              className="source-look-choice"
              role="radio"
              type="button"
              onClick={() =>
                updateSettings({
                  sourceTints: setSourceTintChoice(sourceTintsState.get(), feed.id, choice),
                })
              }
            >
              <span
                aria-hidden="true"
                className="source-look-swatch"
                data-choice={choice}
                style={hue === undefined ? undefined : { "--source-look-hue": hue }}
              >
                {checked && <IconCheck />}
              </span>
              <span>{polyglot.t(`sources.look_color_${choice}`)}</span>
            </button>
          )
        })}
      </div>
    </HomeSheet>
  )
}

export default SourceLookSheet
