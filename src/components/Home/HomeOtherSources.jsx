import { IconDown, IconUp } from "@arco-design/web-react/icon"
import { useId, useState } from "react"

import SourceChip from "./HomeSourceChip"

import useSourceNames from "@/hooks/useHomeSourceNames"
import { getEditorialTitle } from "@/utils/home-editorial-intelligence"

/**
 * "+N more" under a Home row whose story other articles also ran (other sources or copies): Home shows the story once
 * and keeps the other articles one tap away, as Essentials does.
 */
const HomeOtherSources = ({ articleActivation, others, polyglot }) => {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const resolveSource = useSourceNames()
  if (!others || others.length === 0) {
    return null
  }
  return (
    <div className="home-other-sources">
      <button
        aria-controls={listId}
        aria-expanded={open}
        className="home-other-sources-toggle"
        type="button"
        aria-label={polyglot.t("home_page.other_sources_label", {
          smart_count: others.length,
        })}
        onClick={() => setOpen((value) => !value)}
      >
        {polyglot.t("home_page.essentials_other_sources", { smart_count: others.length })}
        {open ? <IconUp aria-hidden="true" /> : <IconDown aria-hidden="true" />}
      </button>
      {open && (
        <ul className="home-essentials-others" id={listId}>
          {others.map((other) => {
            const { feed, name } = resolveSource(other)
            return (
              <li key={other.id}>
                <a {...articleActivation.getPrimaryLinkProps(other)}>
                  <SourceChip feed={feed} name={name} />
                  <span className="home-essentials-other-title">
                    {getEditorialTitle(other, polyglot.t("article_card.untitled_article"))}
                  </span>
                </a>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export default HomeOtherSources
