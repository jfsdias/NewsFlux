import { Button, Message, Spin, Typography } from "@arco-design/web-react"
import { IconClockCircle } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useEffect, useMemo, useState } from "react"

import SettingItem from "./SettingItem"

import { fetchReadingAffinity, fetchReadingExport } from "@/apis/reading-signals"
import FeedSourceMark from "@/components/ui/FeedSourceMark"
import { polyglotState } from "@/hooks/useLanguage"
import { catalogFeedsByIdState } from "@/store/dataState"
import { learnFromReadingState, readingSignalsRejectedState } from "@/store/readingSignalsState"
import { downloadFile } from "@/utils/file"
import {
  AFFINITY_MIN_IMPRESSIONS,
  buildAffinityRows,
  describeAffinityWindow,
  exportFilename,
  sanitizeExportPayload,
} from "@/utils/reading-affinity"
import { REJECTED_REASON_CODES } from "@/utils/reading-signals"

import "./YourReading.css"

const PAGE_SIZE = 30
const SourceRow = ({ feed, polyglot, row }) => {
  const isLearning = row.state === "learning"
  const text = isLearning
    ? polyglot.t("settings.your_reading_still_learning")
    : (row.relativeText ?? null)
  const counts = isLearning
    ? polyglot.t("settings.your_reading_learning_progress", {
        min: AFFINITY_MIN_IMPRESSIONS,
        seen: row.seen,
      })
    : polyglot.t("settings.your_reading_recent", { opened: row.opened, seen: row.seen })
  const meterProps = isLearning
    ? {
        "aria-valuemax": AFFINITY_MIN_IMPRESSIONS,
        "aria-valuenow": Math.min(row.seen, AFFINITY_MIN_IMPRESSIONS),
      }
    : {
        "aria-valuemax": 3,
        "aria-valuenow": row.relative === null ? 0 : Math.round(row.relative * 10) / 10,
      }
  return (
    <li className="your-reading-row">
      <div className="your-reading-row__head">
        {feed && <FeedSourceMark className="your-reading-row__mark" feed={feed} size={20} />}
        <span className="your-reading-row__name">{row.name}</span>
        <span className={`your-reading-pill your-reading-pill--${row.state}`}>
          {isLearning && <IconClockCircle aria-hidden="true" />}
          {polyglot.t(`settings.affinity.state.${row.state}`)}
        </span>
      </div>
      <div
        aria-valuemin={0}
        className={`your-reading-meter${isLearning ? " your-reading-meter--learning" : ""}`}
        role="meter"
        aria-label={polyglot.t("settings.your_reading_meter_label", {
          name: row.name,
          text: text ?? counts,
        })}
        {...meterProps}
      >
        {!isLearning && (
          <div className="your-reading-meter__fill" style={{ width: `${row.meterPercent}%` }} />
        )}
        <span aria-hidden="true" className="your-reading-meter__average" />
      </div>
      <p className="your-reading-row__summary">
        {text && <strong>{text}</strong>}
        {text && " · "}
        {counts}
      </p>
      <p className="your-reading-row__reason">{row.reason}</p>
    </li>
  )
}

// Quiet diagnostic: the service skipped some rows (a date outside its window, malformed data). They are
// counted here so they do not vanish silently; nothing is asked of the reader.
const SkippedNote = ({ polyglot, rejected }) => {
  if (rejected.total === 0) {
    return null
  }
  const details = REJECTED_REASON_CODES.filter((code) => rejected.reasons[code])
    .map((code) =>
      polyglot.t(`settings.your_reading_skipped_${code}`, { count: rejected.reasons[code] }),
    )
    .join(", ")
  return (
    <p className="your-reading-note your-reading-skipped">
      {polyglot.t("settings.your_reading_skipped", { details })}
    </p>
  )
}

const YourReadingPanel = ({ polyglot }) => {
  const feedsById = useStore(catalogFeedsByIdState)
  const rejected = useStore(readingSignalsRejectedState)
  const [status, setStatus] = useState("loading")
  const [payload, setPayload] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [visible, setVisible] = useState(PAGE_SIZE)

  useEffect(() => {
    const controller = new AbortController()
    const load = async () => {
      setStatus("loading")
      try {
        const data = await fetchReadingAffinity({ signal: controller.signal })
        if (!controller.signal.aborted) {
          setPayload(data)
          setStatus("ready")
        }
      } catch {
        if (!controller.signal.aborted) {
          setStatus("error")
        }
      }
    }
    void load()
    return () => controller.abort()
  }, [attempt])

  const rows = useMemo(
    () => buildAffinityRows(payload, feedsById, polyglot),
    [payload, feedsById, polyglot],
  )

  if (status === "loading") {
    return (
      <div aria-live="polite" className="your-reading-note" role="status">
        <Spin aria-hidden="true" size={16} /> {polyglot.t("settings.your_reading_loading")}
      </div>
    )
  }
  if (status === "error") {
    return (
      <div className="your-reading-note" role="alert">
        <p>{polyglot.t("settings.your_reading_error")}</p>
        <Button className="your-reading-button" onClick={() => setAttempt((value) => value + 1)}>
          {polyglot.t("settings.your_reading_retry")}
        </Button>
      </div>
    )
  }
  if (rows.length === 0) {
    return (
      <>
        <p className="your-reading-note">{polyglot.t("settings.your_reading_empty")}</p>
        <SkippedNote polyglot={polyglot} rejected={rejected} />
      </>
    )
  }
  return (
    <div className="your-reading-panel">
      <Typography.Paragraph className="your-reading-window" type="secondary">
        {describeAffinityWindow(payload, polyglot)}
      </Typography.Paragraph>
      <div aria-hidden="true" className="your-reading-scale">
        <span>0×</span>
        <span>{polyglot.t("settings.your_reading_scale_average")}</span>
        <span>3×</span>
      </div>
      <ul aria-label={polyglot.t("settings.your_reading_sources")} className="your-reading-list">
        {rows.slice(0, visible).map((row) => (
          <SourceRow
            key={row.feedId}
            feed={feedsById.get(String(row.feedId))}
            polyglot={polyglot}
            row={row}
          />
        ))}
      </ul>
      {visible < rows.length && (
        <Button
          className="your-reading-button"
          onClick={() => setVisible((value) => value + PAGE_SIZE)}
        >
          {polyglot.t("settings.your_reading_show_more")}
        </Button>
      )}
      <SkippedNote polyglot={polyglot} rejected={rejected} />
    </div>
  )
}

const YourReading = () => {
  const { polyglot } = useStore(polyglotState)
  const enabled = useStore(learnFromReadingState)
  const [open, setOpen] = useState(false)
  const [exporting, setExporting] = useState(false)

  const handleExport = async () => {
    setExporting(true)
    try {
      const cleaned = sanitizeExportPayload(await fetchReadingExport())
      if (!cleaned) {
        throw new Error("Unexpected export")
      }
      const text = JSON.stringify(cleaned, null, 2)
      if (await downloadFile(text, exportFilename(), "application/json")) {
        Message.success(polyglot.t("settings.your_reading_export_done"))
      }
    } catch {
      Message.error(polyglot.t("settings.your_reading_export_error"))
    } finally {
      setExporting(false)
    }
  }

  return (
    <SettingItem
      description={polyglot.t("settings.your_reading_description")}
      title={polyglot.t("settings.your_reading_label")}
    >
      <div className="your-reading-actions">
        <Button
          aria-expanded={open}
          className="your-reading-button"
          disabled={!enabled}
          onClick={() => setOpen((value) => !value)}
        >
          {polyglot.t(open ? "settings.your_reading_close" : "settings.your_reading_open")}
        </Button>
        <Button
          className="your-reading-button"
          disabled={!enabled}
          loading={exporting}
          onClick={handleExport}
        >
          {polyglot.t("settings.your_reading_export")}
        </Button>
      </div>
      {!enabled && <p className="your-reading-note">{polyglot.t("settings.your_reading_off")}</p>}
      {enabled && open && <YourReadingPanel polyglot={polyglot} />}
    </SettingItem>
  )
}

export default YourReading
