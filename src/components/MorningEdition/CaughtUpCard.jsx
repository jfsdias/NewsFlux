import { IconCheckCircle } from "@arco-design/web-react/icon"
import { useEffect, useRef } from "react"

/**
 * The page after the last page — and the whole view when there is nothing new.
 * `tally`: { read, saved } for this session's stories; `empty`: there was nothing to read.
 */
const CaughtUpCard = ({ empty, onDone, onOpenLater, polyglot, tally }) => {
  const headingRef = useRef(/** @type {HTMLHeadingElement | null} */ (null))

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true })
  }, [])

  return (
    <section
      aria-labelledby="morning-caught-up-title"
      className="morning-caught-up"
      data-testid="morning-caught-up"
    >
      <IconCheckCircle aria-hidden="true" className="morning-caught-up-icon" />
      <h2 ref={headingRef} id="morning-caught-up-title" tabIndex={-1}>
        {polyglot.t("morning_edition.caught_up_title")}
      </h2>
      <p className="morning-caught-up-tally">
        {empty
          ? polyglot.t("morning_edition.caught_up_empty")
          : `${polyglot.t("morning_edition.caught_up_tally", {
              smart_count: tally.read,
            })} · ${polyglot.t("morning_edition.caught_up_saved", { smart_count: tally.saved })}`}
      </p>
      <div className="morning-caught-up-actions">
        <button className="morning-caught-up-button" type="button" onClick={onOpenLater}>
          {polyglot.t("morning_edition.open_later_list")}
        </button>
        <button
          className="morning-caught-up-button morning-caught-up-button--primary"
          type="button"
          onClick={onDone}
        >
          {polyglot.t("morning_edition.done")}
        </button>
      </div>
    </section>
  )
}

export default CaughtUpCard
