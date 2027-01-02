import { Button, Input, Message } from "@arco-design/web-react"
import { IconDownload, IconEdit, IconHighlight, IconSearch } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useEffect, useRef, useState } from "react"
import { Link, useNavigate } from "react-router"

import HighlightSheet from "./HighlightSheet"

import StateNotice from "@/components/ui/StateNotice"
import TimeLabel from "@/components/ui/TimeLabel"
import useChoicesPlace from "@/hooks/useChoicesPlace"
import { polyglotState } from "@/hooks/useLanguage"
import { getKeptView, useDirectoryTabPlace } from "@/hooks/useTabPlace"
import { accountHighlightsState } from "@/store/highlightsState"
import { PRODUCT_NAME } from "@/utils/constants"
import { downloadFile } from "@/utils/file"
import {
  filterHighlights,
  formatHighlightsAsMarkdown,
  groupHighlightsByStory,
} from "@/utils/highlights"
import { getSafeExternalUrl } from "@/utils/url"

import "./Highlights.css"

const PAGE = "/highlights"
// A list this short is read faster than a search is typed (DESIGN.md, selectors).
const SEARCH_FROM = 12

const StoryGroup = ({ group: { highlights, story }, onOpen, polyglot }) => {
  const title = story.title || polyglot.t("article_card.untitled_article")
  const originalUrl = getSafeExternalUrl(story.url)
  return (
    <section className="highlights-story">
      <h2 className="highlights-story__title" data-tab-anchor={story.entryId ?? story.url}>
        {story.entryId ? (
          <Link state={{ returnTo: PAGE }} to={`/entry/${story.entryId}`}>
            {title}
          </Link>
        ) : (
          title
        )}
      </h2>
      <p className="highlights-story__meta">
        {story.source && <span>{story.source}</span>}
        {story.publishedAt && <TimeLabel value={story.publishedAt} />}
        {originalUrl && (
          <a href={originalUrl} rel="noopener noreferrer" target="_blank">
            {polyglot.t("highlights.open_original")}
          </a>
        )}
      </p>
      <ul className="highlight-list">
        {highlights.map((highlight) => (
          <li key={highlight.id}>
            <button
              className="highlight-list__item"
              data-highlight-id={highlight.id}
              type="button"
              onClick={() => onOpen(highlight)}
            >
              <span className="highlight-list__quote">{highlight.quote}</span>
              {highlight.note && (
                <span className="highlight-list__note">
                  <IconEdit aria-hidden="true" />
                  <span>{highlight.note}</span>
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** /highlights: every highlight and note of the account, by story. */
const HighlightsPage = () => {
  const { polyglot } = useStore(polyglotState)
  const highlights = useStore(accountHighlightsState)
  const place = useChoicesPlace()
  const navigate = useNavigate()
  const pageRef = useRef(/** @type {HTMLDivElement | null} */ (null))
  const [query, setQuery] = useState(() => getKeptView(PAGE) ?? "")
  const [opened, setOpened] = useState(
    /** @type {import("@/utils/highlights").Highlight | null} */ (null),
  )

  const title = polyglot.t("highlights.title")
  useEffect(() => {
    const previous = document.title
    document.title = `${title} - ${PRODUCT_NAME}`
    return () => {
      document.title = previous
    }
  }, [title])

  // Coming back, from a story or from another tab, the page is where it was left.
  useDirectoryTabPlace({ key: PAGE, scrollerRef: pageRef, ready: true, view: query })

  const groups = groupHighlightsByStory(filterHighlights(highlights, query))
  const exportAll = async () => {
    const text = formatHighlightsAsMarkdown(groupHighlightsByStory(highlights), {
      heading: title,
      untitled: polyglot.t("article_card.untitled_article"),
    })
    const day = new Date().toISOString().slice(0, 10)
    try {
      await downloadFile(text, `newsflux-highlights-${day}.md`, "text/markdown;charset=utf-8")
    } catch {
      Message.error(polyglot.t("highlights.export_error"))
    }
  }

  return (
    <div ref={pageRef} className="highlights-page" data-testid="highlights-page">
      <header className="highlights-header">
        <h1 className="highlights-title">{title}</h1>
        {highlights.length > 0 && (
          <Button icon={<IconDownload aria-hidden="true" />} type="text" onClick={exportAll}>
            {polyglot.t("highlights.export")}
          </Button>
        )}
      </header>
      <div className="highlights-main">
        {highlights.length > SEARCH_FROM && (
          <Input
            allowClear
            aria-label={polyglot.t("highlights.search")}
            className="highlights-search"
            placeholder={polyglot.t("highlights.search")}
            prefix={<IconSearch aria-hidden="true" />}
            value={query}
            onChange={setQuery}
          />
        )}
        {highlights.length === 0 ? (
          <StateNotice
            body={polyglot.t("highlights.empty_body")}
            icon={<IconHighlight />}
            role="status"
            title={polyglot.t("highlights.empty_title")}
            titleAs="h2"
          />
        ) : (
          <>
            {groups.map((group) => (
              <StoryGroup key={group.key} group={group} polyglot={polyglot} onOpen={setOpened} />
            ))}
            {groups.length === 0 && (
              <p className="highlights-note" role="status">
                {polyglot.t("highlights.no_match")}
              </p>
            )}
            <p className="highlights-note">
              {polyglot.t("highlights.storage_note")} {place}
            </p>
          </>
        )}
      </div>
      {opened && (
        <HighlightSheet
          key={opened.id}
          highlight={opened}
          onClosed={() => setOpened(null)}
          onShowInStory={
            opened.entryId
              ? () =>
                  navigate(`/entry/${opened.entryId}`, {
                    state: { highlightId: opened.id, returnTo: PAGE },
                  })
              : undefined
          }
        />
      )}
    </div>
  )
}

export default HighlightsPage
