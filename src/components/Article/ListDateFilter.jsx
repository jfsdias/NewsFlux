import { Button, Trigger } from "@arco-design/web-react"
import { IconCalendar } from "@arco-design/web-react/icon"
import classNames from "classnames"
import { Suspense, useEffect, useState } from "react"

import CustomTooltip from "@/components/ui/CustomTooltip"
import RailActionCell from "@/components/ui/RailActionCell"
import { setFilterDate } from "@/store/contentState"
import { isArticleListDateFilterActive } from "@/utils/article-list-filter-scope"
import scheduleWhenIdle from "@/utils/idle-callback"
import createLateComponent from "@/utils/late-component"
import {
  getListDatePickerValue,
  getListDateRangeLabel,
  LIST_DATE_RANGES,
} from "@/utils/list-date-ranges"
import { spokenName } from "@/utils/rail-cell"

// The date picker is large and only opens on demand. Its button renders immediately and the picker
// takes its place once: when the idle browser has loaded it, or at a tap made before that.
const DatePicker = createLateComponent(() => import("@/arco-date-picker"))

const DateFilter = ({
  anchored = false,
  className,
  filterDate,
  from,
  polyglot,
  railWord = null,
  onVisibleChange,
  visible,
}) => {
  // Anchored: the compact list menu owns the open state and the picker hangs off an invisible anchor.
  const [ownVisible, setOwnVisible] = useState(false)
  const calendarVisible = anchored ? visible : ownVisible
  const setCalendarVisible = anchored ? onVisibleChange : setOwnVisible
  const t = polyglot.t.bind(polyglot)
  const selectDateLabel = t("search.select_date")
  const selectRangeLabel = t("search.select_range")

  const [isLoaded, setIsLoaded] = useState(false)
  // Stays once it is there: a button replaced at each tap would lose the focus.
  const hasPicker = isLoaded || calendarVisible

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const picker = await DatePicker.preload().catch(() => null)
      if (picker && !cancelled) {
        setIsLoaded(true)
      }
    }
    const cancelLoad = scheduleWhenIdle(() => void load())
    return () => {
      cancelled = true
      cancelLoad()
    }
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
          aria-label={spokenName(selectDateLabel, railWord)}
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

  const position = anchored ? "br" : className ? "left" : "bottom"
  const popupProps = {
    boundaryDistance: { bottom: 8, left: 8, right: 8, top: 8 },
    className: "mobile-date-picker-popup",
  }
  const picker = hasPicker ? (
    <Suspense
      fallback={
        <Trigger
          {...popupProps}
          popupVisible={calendarVisible}
          position={position}
          trigger="click"
          popup={() => (
            <div className="arco-picker-container calendar-loading" role="status">
              {t("search.loading_calendar")}
            </div>
          )}
          onVisibleChange={setCalendarVisible}
        >
          {calendarTrigger()}
        </Trigger>
      }
    >
      <DatePicker
        popupVisible={calendarVisible}
        // Arco's DatePicker declares only the six vertical positions, but it forwards `position`
        // to its Trigger, which also takes "left" — the rail hangs the picker to the left.
        position={
          /** @type {"bl" | "bottom" | "br" | "tl" | "top" | "tr"} */ (
            /** @type {unknown} */ (position)
          )
        }
        showNowBtn={false}
        triggerElement={calendarTrigger()}
        triggerProps={popupProps}
        // getListDatePickerValue answers null for ranges with no single day; Arco's CalendarValue
        // type omits null, but the picker treats it as "no day chosen" at runtime.
        value={
          /** @type {import("@arco-design/web-react/es/DatePicker/interface").CalendarValue} */ (
            getListDatePickerValue(filterDate)
          )
        }
        extra={
          <div className="calendar-actions">
            <div aria-label={selectRangeLabel} className="calendar-ranges" role="group">
              {LIST_DATE_RANGES.map((range) => (
                <Button
                  key={range}
                  aria-label={getListDateRangeLabel(range, t)}
                  aria-pressed={filterDate === range}
                  size="mini"
                  type={filterDate === range ? "primary" : "secondary"}
                  onClick={() => setDateAndClose(range)}
                >
                  {getListDateRangeLabel(range, t, { short: true })}
                </Button>
              ))}
            </div>
            <Button long disabled={!filterDate} size="mini" onClick={() => setDateAndClose(null)}>
              {polyglot.t("search.clear_date")}
            </Button>
          </div>
        }
        onChange={setFilterDate}
        onVisibleChange={setCalendarVisible}
      />
    </Suspense>
  ) : (
    calendarTrigger(() => setCalendarVisible(true))
  )

  // The anchor of More's calendar is no button, and takes no cell of the rail.
  return anchored ? picker : <RailActionCell word={railWord}>{picker}</RailActionCell>
}

export default DateFilter
