import { Button, Message, Spin, Tag, Typography } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import { useEffect, useMemo, useState } from "react"

import SettingItem from "./SettingItem"

import { fetchReadingAffinity, fetchReadingExport } from "@/apis/reading-signals"
import { polyglotState } from "@/hooks/useLanguage"
import { catalogFeedsByIdState } from "@/store/dataState"
import { learnFromReadingState } from "@/store/readingSignalsState"
import { downloadFile } from "@/utils/file"
import {
  AFFINITY_STATE_LABELS,
  buildAffinityRows,
  describeAffinityWindow,
  exportFilename,
  sanitizeExportPayload,
} from "@/utils/reading-affinity"

import "./YourReading.css"

const PAGE_SIZE = 30
const TAG_COLORS = {
  boosted: "green",
  neutral: "gray",
  rarely_opened: "orange",
  learning: "arcoblue",
}

const SourceRow = ({ polyglot, row }) => (
  <li className="your-reading-row">
    <div className="your-reading-row__head">
      <span className="your-reading-row__name">{row.name}</span>
      <Tag className="your-reading-row__state" color={TAG_COLORS[row.state]} size="small">
        {AFFINITY_STATE_LABELS[row.state]}
      </Tag>
    </div>
    <div className="your-reading-row__counts">
      {polyglot.t("settings.your_reading_seen_opened", {
        opened: row.opened,
        seen: row.seen,
        readToEnd: row.readToEnd,
      })}
    </div>
    <div className="your-reading-row__meter-line">
      <div
        aria-label={polyglot.t("settings.your_reading_affinity", { percent: row.affinityPercent })}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={row.affinityPercent}
        className="your-reading-meter"
        role="meter"
      >
        <div className="your-reading-meter__fill" style={{ width: `${row.affinityPercent}%` }} />
      </div>
      <span className="your-reading-row__affinity">
        {polyglot.t("settings.your_reading_affinity", { percent: row.affinityPercent })}
      </span>
    </div>
    <div className="your-reading-row__reason">{row.reason}</div>
  </li>
)

const YourReadingPanel = ({ polyglot }) => {
  const feedsById = useStore(catalogFeedsByIdState)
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

  const rows = useMemo(() => buildAffinityRows(payload, feedsById), [payload, feedsById])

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
    return <p className="your-reading-note">{polyglot.t("settings.your_reading_empty")}</p>
  }
  return (
    <div className="your-reading-panel">
      <Typography.Paragraph className="your-reading-window" type="secondary">
        {describeAffinityWindow(payload)}
      </Typography.Paragraph>
      <ul aria-label={polyglot.t("settings.your_reading_sources")} className="your-reading-list">
        {rows.slice(0, visible).map((row) => (
          <SourceRow key={row.feedId} polyglot={polyglot} row={row} />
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
      downloadFile(JSON.stringify(cleaned, null, 2), exportFilename(), "application/json")
      Message.success(polyglot.t("settings.your_reading_export_done"))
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
