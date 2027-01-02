import { IconDown, IconUp } from "@arco-design/web-react/icon"
import { useEffect, useId, useState } from "react"

import SettingSection from "./SettingSection"

import { callNative, shareLink } from "@/platform/bridge"

import "./TroubleRecord.css"

const describe = (note, t) => {
  const area = note.area.startsWith("bridge.")
    ? t("bridge", { method: note.area.slice("bridge.".length) })
    : t(note.area)
  const key = note.code.toLowerCase()
  const code = /^[A-Z][A-Z_]+$/.test(note.code) ? t(key, { _: note.code }) : note.code
  const pieces = [area, code]
  if (note.sent != null) {
    pieces.push(t("queue_totals", { sent: note.sent, kept: note.kept }))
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
        {appVersion && <p>{t("app_version", { version: appVersion })}</p>}
        <button
          aria-controls={id}
          aria-describedby={descriptionId}
          aria-expanded={open}
          aria-labelledby={titleId}
          className="trouble-record-toggle"
          type="button"
          onClick={() => setOpen(!open)}
        >
          <span>
            <strong id={titleId}>{t("title")}</strong>
            <span id={descriptionId}>{t("description")}</span>
          </span>
          <Chevron aria-hidden="true" />
        </button>
        <div hidden={!open} id={id}>
          {notes.length > 0 ? (
            <ol className="trouble-record-notes">
              {notes.map((note) => (
                <li key={[note.time, note.area, note.code].join("-")}>
                  <time dateTime={new Date(note.time).toISOString()}>
                    {format.format(note.time)}
                  </time>
                  <span>{describe(note, t)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p role="status">{t("empty")}</p>
          )}
          <div className="trouble-record-actions">
            <button disabled={busy || !record} type="button" onClick={share}>
              {t("share")}
            </button>
            <button disabled={busy || notes.length === 0} type="button" onClick={erase}>
              {t("erase")}
            </button>
          </div>
          {failed && <p role="status">{t("unavailable")}</p>}
        </div>
      </div>
    </SettingSection>
  )
}

export default TroubleRecord
