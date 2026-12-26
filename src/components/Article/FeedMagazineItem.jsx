import { useStore } from "@nanostores/react"
import classNames from "classnames"

import ArticleGridCard from "./ArticleGridCard"
import { BRIEF_ENTRY, EditorialSection, tintStyle, useDayLabel } from "./EditorialListRow"

import { articleCardSettingsState } from "@/store/settingsState"
import { EDITORIAL_MODULES } from "@/utils/editorial-layout"
import { MAGAZINE_PAIR, MAGAZINE_SHAPES } from "@/utils/feed-magazine"

import "./FeedMagazine.css"
import "./ListCover.css"

const photo = (shape, deck = "never") =>
  Object.freeze({
    layout: "card",
    presentationClassName: `feedmag-card feedmag-photo feedmag-${shape}`,
    presenter: ArticleGridCard,
    presenterProps: Object.freeze({ bleed: true, compactTime: true, deck, media: "reserve" }),
    swipeable: true,
  })

const plain = (shape, presenterProps) =>
  Object.freeze({
    layout: "card",
    presentationClassName: `feedmag-card feedmag-${shape}`,
    presenter: ArticleGridCard,
    presenterProps: Object.freeze({ compactTime: true, deck: "never", ...presenterProps }),
    swipeable: true,
  })

// How each shape renders through ArticleEntry. Module-level, so ArticleEntry's memo holds.
const ENTRIES = {
  [MAGAZINE_SHAPES.BRIEF]: BRIEF_ENTRY,
  [MAGAZINE_SHAPES.COVER]: photo("cover", "always"),
  [MAGAZINE_SHAPES.INSET]: plain("inset", { media: "auto" }),
  [MAGAZINE_SHAPES.POSTER]: photo("poster", "always"),
  [MAGAZINE_SHAPES.TILE]: photo("tile"),
  [MAGAZINE_SHAPES.WIDE]: photo("wide"),
}
const TEXT_ENTRIES = [0, 1, 2].map((excerptLines) => plain("text", { excerptLines, media: "none" }))

// The cover stands where the first day's heading was: assistive tech still finds it there.
const HiddenDay = ({ dayKey }) => <h2 className="a11y-visually-hidden">{useDayLabel(dayKey)}</h2>

const Story = ({ cell, dayKey, renderEntry, shape }) => {
  const { summaryLines } = useStore(articleCardSettingsState)
  const { entry, featured, module, prominence } = cell
  const base =
    shape === MAGAZINE_SHAPES.TEXT ? TEXT_ENTRIES[Math.min(2, summaryLines)] : ENTRIES[shape]
  const presentationClassName = classNames(base.presentationClassName, {
    "feedmag-featured": featured,
  })
  return (
    <div
      className={`feedmag-cell feedmag-cell-${shape}`}
      data-editorial-module={module}
      data-feedmag-shape={shape}
      role="listitem"
      style={tintStyle(entry)}
    >
      {dayKey && <HiddenDay dayKey={dayKey} />}
      {renderEntry(entry, {
        ...base,
        presentationClassName,
        ...(featured ? { prominence } : {}),
      })}
    </div>
  )
}

const Block = ({ block, renderEntry }) => {
  if (block.type === EDITORIAL_MODULES.SECTION) {
    return <EditorialSection dayKey={block.dayKey} />
  }
  const isPair = block.type === MAGAZINE_PAIR
  const stories = block.cells.map((cell) => (
    <Story
      key={cell.entry.id}
      cell={cell}
      dayKey={block.dayKey}
      renderEntry={renderEntry}
      shape={isPair ? MAGAZINE_SHAPES.TILE : block.type}
    />
  ))
  return block.paired ? (
    <div
      className={classNames("feedmag-pair", { "feedmag-pair-alone": !isPair })}
      role="presentation"
    >
      {stories}
    </div>
  ) : (
    stories
  )
}

/**
 * One virtualized item of the magazine (feed-magazine.js): a block, or on wide windows a page of
 * two columns. `renderEntry(entry, moduleProps)` renders the ArticleEntry with the list's own props.
 *
 * @param {object} props
 * @param {number} props.coverOffset - Height above the rows, which the cover's photo reaches over.
 * @param {Record<string, any>} props.item - An item of feed-magazine.js.
 * @param {(entry: object, moduleProps: object) => import("react").ReactNode} props.renderEntry
 */
const FeedMagazineItem = ({ coverOffset, item, renderEntry }) => {
  if (item.type === "page") {
    return (
      <div
        className={classNames("feedmag-page", { "feedmag-page-cover": item.cover })}
        role="presentation"
        style={item.cover ? { "--list-cover-offset": `${coverOffset}px` } : undefined}
      >
        {item.columns.map((blocks, side) => (
          <div key={side} className="feedmag-column" role="presentation">
            {blocks.map((block) => (
              <Block key={block.key} block={block} renderEntry={renderEntry} />
            ))}
          </div>
        ))}
      </div>
    )
  }
  const isCover = item.type === MAGAZINE_SHAPES.COVER
  return (
    <div
      className={classNames("feedmag-block", { "feedmag-block-cover": isCover })}
      role="presentation"
      style={isCover ? { "--list-cover-offset": `${coverOffset}px` } : undefined}
    >
      <Block block={item} renderEntry={renderEntry} />
    </div>
  )
}

export default FeedMagazineItem
