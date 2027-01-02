import { Input } from "@arco-design/web-react"
import { IconCheck, IconFolder } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useMemo, useState } from "react"

import AccessibleModal from "@/components/ui/AccessibleModal"
import FeedSourceMark from "@/components/ui/FeedSourceMark"
import { polyglotState } from "@/hooks/useLanguage"
import useScreenWidth from "@/hooks/useScreenWidth"
import { feedsState } from "@/store/dataState"
import formatCategoryDisplayName from "@/utils/category-display-name"
import includesIgnoreCase from "@/utils/filter"

import "./HomePagePicker.css"

/**
 * @param {{ checked: boolean | "mixed", detail?: string, icon: import("react").ReactNode,
 *   label: string, onToggle: () => void }} props
 */
const Row = ({ checked, detail, icon, label, onToggle }) => (
  <button
    aria-checked={checked}
    className={`home-page-target phone-source-row${checked === true ? " home-page-target-current" : ""}`}
    role="checkbox"
    type="button"
    onClick={onToggle}
  >
    <span aria-hidden="true" className="home-page-target-icon-slot">
      {icon}
    </span>
    <span className="home-page-target-copy">
      <span className="home-page-target-label">{label}</span>
      {detail && <span className="home-page-target-detail">{detail}</span>}
    </span>
    {checked === true && <IconCheck aria-hidden="true" className="home-page-target-check" />}
  </button>
)

/** Which sources may notify: every source by category; a category's row takes or drops all of it. */
const NotificationSourcePicker = ({ selected, visible, onChange, onClose }) => {
  const { polyglot } = useStore(polyglotState)
  const feeds = useStore(feedsState)
  const { isBelowMedium } = useScreenWidth()
  const [search, setSearch] = useState("")
  const chosen = useMemo(() => new Set(selected), [selected])

  const groups = useMemo(() => {
    const byCategory = new Map()
    const text = search.trim()
    for (const feed of feeds) {
      const name = formatCategoryDisplayName(feed.category)
      if (text && !includesIgnoreCase(`${name} / ${feed.title}`, text)) {
        continue
      }
      const group = byCategory.get(feed.category.id) ?? { id: feed.category.id, name, feeds: [] }
      group.feeds.push(feed)
      byCategory.set(feed.category.id, group)
    }
    return [...byCategory.values()]
  }, [feeds, search])

  const toggle = (ids, on) => {
    const next = new Set(chosen)
    for (const id of ids) {
      if (on) {
        next.add(id)
      } else {
        next.delete(id)
      }
    }
    onChange([...next])
  }

  // On a phone the list comes first: focusing the search would open the keyboard over it.
  const handleOpen = () => {
    if (isBelowMedium) {
      globalThis.setTimeout(() =>
        /** @type {HTMLElement | null} */ (
          document.querySelector(".phone-source-modal .accessible-modal-close-button")
        )?.focus(),
      )
    }
  }

  const title = polyglot.t("phone.sources_label")
  return (
    <AccessibleModal
      unmountOnExit
      afterClose={() => setSearch("")}
      afterOpen={handleOpen}
      alignCenter={!isBelowMedium}
      className="home-page-picker-modal phone-source-modal"
      closeLabel={polyglot.t("actions.close_dialog", { name: title })}
      dialogLabel={title}
      footer={null}
      title={title}
      visible={visible}
      wrapClassName="home-page-picker-modal-wrapper"
      onCancel={onClose}
    >
      <Input.Search
        allowClear
        aria-label={polyglot.t("phone.sources_search")}
        placeholder={polyglot.t("phone.sources_search")}
        value={search}
        onChange={setSearch}
      />
      <div className="home-page-picker-content">
        {groups.length === 0 && (
          <div className="home-page-picker-empty" role="status">
            {polyglot.t("home_page.no_results")}
          </div>
        )}
        {groups.map((group) => {
          const ids = group.feeds.map(({ id }) => id)
          const count = ids.filter((id) => chosen.has(id)).length
          const all = count === ids.length
          return (
            <div
              key={group.id}
              aria-label={group.name}
              className="home-page-category-group"
              role="group"
            >
              <Row
                checked={all ? true : count > 0 ? "mixed" : false}
                detail={polyglot.t("phone.sources_count", { count, total: ids.length })}
                icon={<IconFolder className="home-page-target-icon" />}
                label={group.name}
                onToggle={() => toggle(ids, !all)}
              />
              <div className="home-page-feed-list">
                {group.feeds.map((feed) => (
                  <Row
                    key={feed.id}
                    checked={chosen.has(feed.id)}
                    icon={<FeedSourceMark feed={feed} size={16} />}
                    label={feed.title}
                    onToggle={() => toggle([feed.id], !chosen.has(feed.id))}
                  />
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </AccessibleModal>
  )
}

export default NotificationSourcePicker
