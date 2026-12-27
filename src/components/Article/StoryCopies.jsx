import { Menu } from "@arco-design/web-react/es"
import { IconStorage } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useLayoutEffect, useMemo, useRef, useState } from "react"

import ReaderActionSheet from "./ReaderActionSheet"

import FeedSourceMark from "@/components/ui/FeedSourceMark"
import TimeLabel from "@/components/ui/TimeLabel"
import useSourceNames from "@/hooks/useHomeSourceNames"
import { polyglotState } from "@/hooks/useLanguage"
import { differentHeadline, groupStoryCopies, storyCopiesLabel } from "@/store/storyCopiesState"

import "./StoryCopies.css"

// How the button gives way on a line with little room: first the reading time leaves, then a "+" before the icons says
// it, then "+2" alone. The number counts every other source, so it never stands beside icons that are part of it.
const FITS = ["full", "no-reading", "no-reading short", "no-reading short number"]
const ONE_LINE = 22
const ICONS = 3

/** @returns {HTMLElement} */
const part = (line, selector) => line.querySelector(selector)

/**
 * The first form that makes the card no taller than it is without the button. In the list layout the button lies over
 * the line, outside its link, and the line keeps that room free.
 *
 * @param {HTMLElement} button
 * @param {HTMLElement} line
 */
const fitButton = (button, line) => {
  const inList = line.classList.contains("list-entry-shell")
  const meta = inList ? part(line, ".list-entry-meta") : line
  const content = inList ? part(line, ".list-entry-content") : line
  line.dataset.fit = "none"
  line.style.removeProperty("--copies-space")
  const room = Math.max(content.offsetHeight, ONE_LINE)
  for (const form of FITS) {
    line.dataset.fit = form
    if (inList) {
      line.style.setProperty("--copies-space", `${button.offsetWidth + 8}px`)
    }
    if (content.offsetHeight <= room && meta.scrollWidth <= meta.clientWidth) {
      break
    }
  }
  if (inList) {
    const box = meta.getBoundingClientRect()
    const center = box.top + box.height / 2 - line.getBoundingClientRect().top
    line.style.setProperty("--copies-center", `${center}px`)
  }
}

const CopiesButton = ({ count, label, onOpen, resolveSource, sources, title }) => {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const button = /** @type {HTMLElement} */ (/** @type {unknown} */ (ref.current))
    const line = /** @type {HTMLElement} */ (button.parentElement)
    const fit = () => fitButton(button, line)
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(line)
    observer.observe(button) // a font that arrives late changes the text, not the line
    return () => {
      observer.disconnect()
      delete line.dataset.fit
      line.style.removeProperty("--copies-space")
    }
  }, [count, label, sources.length])
  return (
    <button
      ref={ref}
      aria-haspopup="dialog"
      aria-label={`${label} — ${title}`}
      className="story-copies-button"
      type="button"
      onClick={onOpen}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <span
        className="story-copies-pill"
        data-many={count > ICONS || sources.length === 0 || undefined}
      >
        <span className="story-copies-plus">
          +<span className="story-copies-number">{count}</span>
        </span>
        <span className="story-copies-icons">
          {sources.slice(0, ICONS).map(([copy]) => (
            <FeedSourceMark key={copy.id} feed={resolveSource(copy).feed} size={16} />
          ))}
        </span>
        <span className="story-copies-label">{label}</span>
      </span>
    </button>
  )
}

/** What a card shows of the versions of its story that the list hides: a button, a menu item and their sheet. */
export const useStoryCopies = ({ articleActivation, copies, displayTitle, entry, hasMenu }) => {
  const { polyglot } = useStore(polyglotState)
  const [open, setOpen] = useState(false)
  const resolveSource = useSourceNames()
  const groups = useMemo(
    () => (copies?.length > 0 ? groupStoryCopies(entry, copies) : null),
    [entry, copies],
  )
  if (!groups) {
    return {}
  }
  const { sources, versions } = groups
  const otherVersions = polyglot.t("article_card.other_versions")
  const label =
    sources.length > 0
      ? storyCopiesLabel(
          (key, args) => polyglot.t(key, args),
          sources.length,
          resolveSource(sources[0][0]).name,
        )
      : otherVersions
  const show = () => setOpen(true)
  const close = () => setOpen(false)
  const renderCopy = (copy) => {
    const { feed, name } = resolveSource(copy)
    const link = articleActivation.getPrimaryLinkProps(copy)
    const unread = copy.status === "unread"
    const headline = differentHeadline(entry.title, copy.title) ? copy.title : null
    const title = [name, headline].filter(Boolean).join(" — ")
    const timeId = `story-copy-time-${copy.id}`
    return (
      <a
        {...link}
        key={copy.id}
        aria-describedby={timeId}
        className="story-copy"
        data-copy-id={copy.id}
        aria-label={
          unread ? polyglot.t("article_card.unread_article_aria_label", { title }) : title
        }
        onClick={(event) => {
          close()
          link.onClick(event)
        }}
      >
        <FeedSourceMark feed={feed} size={28} />
        <span className="story-copy-name">{name}</span>
        <span className="story-copy-time" id={timeId}>
          {unread && <span className="story-copy-dot" />}
          <TimeLabel compact value={copy.published_at} />
        </span>
        {headline && <span className="story-copy-headline">{headline}</span>}
      </a>
    )
  }
  return {
    // Copies of the same source say nothing about other sources: the card stays silent and its menu has them. With the
    // menu turned off, the button is the only way to them.
    button: (sources.length > 0 || !hasMenu) && (
      <CopiesButton
        count={sources.length || versions.length}
        label={label}
        resolveSource={resolveSource}
        sources={sources}
        title={displayTitle}
        onOpen={show}
      />
    ),
    menuItem: sources.length === 0 && (
      <Menu.Item key="other-versions" onClick={show}>
        <div className="settings-menu-item">
          <span>{otherVersions}</span>
          <IconStorage aria-hidden="true" />
        </div>
      </Menu.Item>
    ),
    sheet: (
      <ReaderActionSheet
        listPane
        closeLabel={polyglot.t("reader_chrome.close")}
        label={label}
        title={label}
        visible={open}
        onClose={close}
      >
        {open && (
          <>
            {sources.flat().map((copy) => renderCopy(copy))}
            {sources.length > 0 && versions.length > 0 && (
              <h3 className="reader-action-sheet__heading">{otherVersions}</h3>
            )}
            {versions.map((copy) => renderCopy(copy))}
          </>
        )}
      </ReaderActionSheet>
    ),
  }
}
