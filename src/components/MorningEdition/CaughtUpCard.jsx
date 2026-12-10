import { IconCheckCircle } from "@arco-design/web-react/icon"
import { useEffect, useRef } from "react"

/**
 * The explicit end of the queue — and the whole view when nothing arrived overnight.
 * `tally`: { decided, later } for this session; `empty`: nothing was there to decide.
 */
const CaughtUpCard = ({ empty, onDone, onOpenLater, polyglot, tally }) => {
  const headingRef = useRef(null)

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
              smart_count: tally.decided,
            })} · ${polyglot.t("morning_edition.caught_up_saved", { smart_count: tally.later })}`}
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
