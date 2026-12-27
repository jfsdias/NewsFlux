import { useStore } from "@nanostores/react"
import classNames from "classnames"
import { useEffect, useRef } from "react"

import { showCountsState } from "@/store/settingsState"

/**
 * The magazine's table of contents: one chip per section (a Miniflux folder with stories in this
 * session), plus All. A chip jumps to the section's first page; the current page's section is
 * pressed. The outer screen has no room for a row, so the same choice is a compact pill (a native
 * select, which phones present as their own picker). CSS shows one or the other by height.
 *
 * `folders`: [{ id: "all" | "<category id>", name, count }], first one is All. Discover reuses the
 * chips for its topics: without a `count` a chip is just its name, and `label` names the group.
 */
// Overflow cue: `data-fade-start` / `data-fade-end` are set while chips are hidden before / after the
// visible ones, and the CSS fades those edges. Plain scroll and resize listeners, so it works in every
// engine (iOS Safari included). Chips that come or go start it over: the row keeps its own size then,
// and nothing else would tell.
const useOverflowCue = (ref, chips) => {
  useEffect(() => {
    const row = ref.current
    if (!row) {
      return
    }
    const update = () => {
      const max = row.scrollWidth - row.clientWidth
      row.toggleAttribute("data-fade-start", max > 1 && row.scrollLeft > 1)
      row.toggleAttribute("data-fade-end", max > 1 && row.scrollLeft < max - 1)
    }
    update()
    row.addEventListener("scroll", update, { passive: true })
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update)
    observer?.observe(row)
    for (const child of row.children) {
      observer?.observe(child)
    }
    return () => {
      row.removeEventListener("scroll", update)
      observer?.disconnect()
    }
  }, [chips, ref])
}

export const FolderChips = ({
  folders,
  label,
  onSelect,
  polyglot,
  selected,
  className = "morning-chips",
}) => {
  const showCounts = useStore(showCountsState)
  const rowRef = useRef(null)
  useOverflowCue(rowRef, folders.map(({ id }) => id).join(" "))
  return (
    <div
      ref={rowRef}
      aria-label={label ?? polyglot.t("morning_edition.sections")}
      className={className}
      role="group"
    >
      {folders.map(({ count, id, name }) => {
        const isActive = id === selected
        return (
          <button
            key={id}
            aria-pressed={isActive}
            className={classNames("morning-chip", { "morning-chip--active": isActive })}
            type="button"
            aria-label={
              !showCounts || count === undefined
                ? undefined
                : polyglot.t("sidebar.unread_count_aria", { label: name, count })
            }
            onClick={() => onSelect(id)}
          >
            <span className="morning-chip-name">{name}</span>
            {showCounts && count !== undefined && (
              <span className="morning-chip-count">{count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

export const FolderPill = ({ folders, onSelect, polyglot, selected }) => {
  const showCounts = useStore(showCountsState)
  return (
    <label className="morning-folder-pill">
      <span className="a11y-visually-hidden">{polyglot.t("morning_edition.section")}</span>
      <select value={selected} onChange={(event) => onSelect(event.target.value)}>
        {folders.map(({ count, id, name }) => (
          <option key={id} value={id}>
            {showCounts ? polyglot.t("morning_edition.folder_option", { name, count }) : name}
          </option>
        ))}
      </select>
    </label>
  )
}
