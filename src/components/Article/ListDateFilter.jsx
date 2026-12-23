import { Button } from "@arco-design/web-react"
import { IconCalendar } from "@arco-design/web-react/icon"
import classNames from "classnames"
import { lazy, Suspense, useEffect, useState } from "react"

import CustomTooltip from "@/components/ui/CustomTooltip"
import { setFilterDate } from "@/store/contentState"
import { isArticleListDateFilterActive } from "@/utils/article-list-filter-scope"
import { getStartOfToday } from "@/utils/date"

// The date picker is large and only opens on demand. Its trigger renders immediately and the
// picker module is requested as soon as the browser is idle, so it is normally ready before use.
const loadDatePicker = () => import("@/arco-date-picker")
const DatePicker = lazy(loadDatePicker)

const DateFilter = ({
  anchored = false,
  className,
  filterDate,
  from,
  polyglot,
  onVisibleChange,
  visible,
}) => {
  // Anchored: the compact list menu owns the open state and the picker hangs off an invisible anchor.
  const [ownVisible, setOwnVisible] = useState(false)
  const calendarVisible = anchored ? visible : ownVisible
  const setCalendarVisible = anchored ? onVisibleChange : setOwnVisible
  const selectDateLabel = polyglot.t("search.select_date")

  useEffect(() => {
    const request = globalThis.requestIdleCallback ?? ((callback) => setTimeout(callback, 200))
    const cancel = globalThis.cancelIdleCallback ?? clearTimeout
    const handle = request(() => void loadDatePicker())
    return () => cancel(handle)
  }, [])

  const setDateAndClose = (date) => {
    setFilterDate(date)
    setCalendarVisible(false)
  }

  const calendarTrigger = (onClick) =>
    anchored ? (
      <span aria-hidden="true" className="list-header-date-anchor" />
    ) : (
      <CustomTooltip mini content={selectDateLabel}>
        <Button
          aria-expanded={calendarVisible}
          aria-haspopup="dialog"
          aria-label={selectDateLabel}
          icon={<IconCalendar aria-hidden="true" />}
          shape="circle"
          size="small"
          className={classNames("nf-glass-control", className, {
            "nf-glass-control-active": isArticleListDateFilterActive({ from, filterDate }),
          })}
          onClick={onClick}
        />
      </CustomTooltip>
    )

  return (
    // The fallback is the same trigger, so nothing shifts while the picker loads; a click made
    // before then opens the picker as soon as it arrives.
    <Suspense fallback={calendarTrigger(() => setCalendarVisible(true))}>
      <DatePicker
        popupVisible={calendarVisible}
        position={anchored ? "br" : className ? "left" : "bottom"}
        showNowBtn={false}
        triggerElement={calendarTrigger()}
        value={filterDate}
        extra={
          <div className="calendar-actions">
            <Button
              long
              size="mini"
              type="primary"
              onClick={() => setDateAndClose(getStartOfToday())}
            >
              {polyglot.t("search.today")}
            </Button>
            <Button long size="mini" onClick={() => setDateAndClose(null)}>
              {polyglot.t("search.clear_date")}
            </Button>
          </div>
        }
        triggerProps={{
          boundaryDistance: { bottom: 8, left: 8, right: 8, top: 8 },
          className: "mobile-date-picker-popup",
        }}
        onChange={setFilterDate}
        onVisibleChange={setCalendarVisible}
      />
    </Suspense>
  )
}

export default DateFilter
