import { Button } from "@arco-design/web-react"
import { IconDelete, IconDown, IconShareAlt, IconUp } from "@arco-design/web-react/icon"
import { useEffect, useId, useState } from "react"

import SettingSection from "./SettingSection"

import { callNative, shareLink } from "@/platform/bridge"

import "./TroubleRecord.css"

const networkCauses = {
  "URL-1009": "no_connection",
  UnknownHostException: "no_connection",
  ConnectException: "no_connection",
  "URL-1001": "no_answer",
  SocketTimeoutException: "no_answer",
}

const describe = (note, t) => {
  const oneChange = note.area === "queue" && !note.how
  const area = note.area.startsWith("bridge.")
    ? t("bridge", { method: note.area.slice("bridge.".length) })
    : t(oneChange ? "one_change" : note.area)
  const cause = Object.hasOwn(networkCauses, note.code) ? networkCauses[note.code] : null
  const code = /^[1-5][0-9]{2}$/.test(note.code)
    ? t("http_error", { code: note.code })
    : cause
      ? t(cause, { code: note.code })
      : t(note.code.toLowerCase(), { _: note.code })
  const pieces = [area]
  // Waiting changes are sent in one way only.
  if (note.how && note.area !== "queue") {
    pieces.push(t(note.how.toLowerCase(), { _: note.how }))
  }
  pieces.push(code)
  const { sent = 0, kept = 0 } = note
  if (sent > 0 || kept > 0) {
    pieces.push(t("queue_totals", { sent, kept }))
  }
  if (note.count > 1) {
    pieces.push(t("count", { count: note.count }))
  }
  return pieces.join(" · ")
}

const TroubleRecord = ({ polyglot }) => {
  const [open, setOpen] = useState(false)
  const [record, setRecord] = useState(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const id = useId()
  const titleId = `${id}-title`
  const descriptionId = `${id}-description`
  const t = (key, options) => polyglot.t(`phone.trouble.${key}`, options)

  useEffect(() => {
    let active = true
    const load = async () => {
      const data = await callNative("getTroubleRecord")
      if (active) {
        setRecord(data)
        setFailed(data === null)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [open])

  const { appVersion = "", systemVersion = "", notes: oldestFirst = [] } = record ?? {}
  const notes = oldestFirst.toReversed()
  const format = new Intl.DateTimeFormat(polyglot.locale(), {
    dateStyle: "medium",
    timeStyle: "short",
  })

  const share = async () => {
    const text = [
      t("app_version", { version: appVersion }),
      t("system_version", { version: systemVersion }),
      "",
      ...(notes.length > 0
        ? notes.map((note) => [new Date(note.time).toISOString(), describe(note, t)].join(" · "))
        : [t("empty")]),
    ].join("\n")
    setFailed(false)
    try {
      await shareLink({ text })
    } catch {
      setFailed(true)
    }
  }

  const erase = async () => {
    setBusy(true)
    setFailed(false)
    const result = await callNative("eraseTroubleRecord")
    setFailed(result === null)
    if (result !== null) {
      setRecord(await callNative("getTroubleRecord"))
    }
    setBusy(false)
  }

  const Chevron = open ? IconUp : IconDown

  return (
    <SettingSection title={polyglot.t("about.title")}>
      <div className="trouble-record">
        {appVersion && (
          <p className="trouble-record-version">{t("app_version", { version: appVersion })}</p>
        )}
        <button
          aria-controls={id}
          aria-describedby={descriptionId}
          aria-expanded={open}
          aria-labelledby={titleId}
          className="setting-row trouble-record-toggle"
          type="button"
          onClick={() => setOpen(!open)}
        >
          <span className="setting-row-header">
            <strong className="arco-typography" id={titleId}>
              {t("title")}
            </strong>
            <span className="arco-typography arco-typography-secondary" id={descriptionId}>
              {t("description")}
            </span>
          </span>
          <Chevron aria-hidden="true" />
        </button>
        <div className="trouble-record-details" hidden={!open} id={id}>
          {notes.length > 0 ? (
            <ol className="trouble-record-notes">
              {notes.map((note, position) => (
                <li key={[note.time, note.area, note.code, note.how, position].join("-")}>
                  <time dateTime={new Date(note.time).toISOString()}>
                    {format.format(note.time)}
                  </time>
                  <span>{describe(note, t)}</span>
                </li>
              ))}
            </ol>
          ) : (
            record && <p role="status">{t("empty")}</p>
          )}
          <div className="settings-transfer-actions">
            <Button
              disabled={busy || !record}
              icon={<IconShareAlt aria-hidden="true" />}
              onClick={share}
            >
              {t("share")}
            </Button>
            <Button
              disabled={busy || notes.length === 0}
              icon={<IconDelete aria-hidden="true" />}
              onClick={erase}
            >
              {t("erase")}
            </Button>
          </div>
          {failed && <p role="status">{t("unavailable")}</p>}
        </div>
      </div>
    </SettingSection>
  )
}

export default TroubleRecord
