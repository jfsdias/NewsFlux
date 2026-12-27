import { IconCheck } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useRef } from "react"

import ReaderActionSheet from "./ReaderActionSheet"

import { polyglotState } from "@/hooks/useLanguage"
import useSetStoriesKind from "@/hooks/useSetStoriesKind"
import { closeStoryKindRequest, storyKindRequestState } from "@/store/notNewsState"
import { ownerMarksState } from "@/store/ownerMarksState"
import getEntryDisplayTitle from "@/utils/entry-display-title"
import { describeReason } from "@/utils/not-news/describe"
import { NOT_NEWS_KINDS } from "@/utils/not-news/rules"
import { notNewsVerdict } from "@/utils/not-news/verdict"

import "./NotNews.css"

const NEWS = "news"

/**
 * One sheet for the whole app (`requestStoryKind`): what the app takes a story for and why, and one
 * tap to say what it is. With several stories it only offers the choice.
 */
const StoryKindSheet = () => {
  const { polyglot } = useStore(polyglotState)
  const { entries, isOpen, onChosen } = useStore(storyKindRequestState)
  const { marks } = useStore(ownerMarksState)
  const setStoriesKind = useSetStoriesKind()
  const isChosenRef = useRef(false)
  const [entry] = entries
  const isOne = entries.length === 1
  const verdict = isOne ? notNewsVerdict(entry, marks[String(entry.id)]) : null
  const current = isOne && (verdict ? verdict.label : NEWS)
  const title = polyglot.t("not_news.choose_kind", { smart_count: entries.length })

  const choose = (kind) => {
    isChosenRef.current = true
    closeStoryKindRequest()
    setStoriesKind(entries, kind === NEWS ? null : kind)
  }

  const handleAfterClose = () => {
    if (isChosenRef.current) {
      onChosen?.()
    }
    isChosenRef.current = false
  }

  return (
    <ReaderActionSheet
      afterClose={handleAfterClose}
      closeLabel={polyglot.t("reader_chrome.close")}
      // The menu that opened the sheet is gone, and so is the label of a story that is news again.
      fallbackFocusSelector={isOne ? `.article-entry[data-entry-id="${entry.id}"]` : undefined}
      groups={[]}
      label={title}
      title={title}
      visible={isOpen}
      onClose={closeStoryKindRequest}
    >
      {isOne && (
        <div className="story-kind-story">
          <p className="story-kind-title">
            {getEntryDisplayTitle(entry.title, polyglot.t("article_card.untitled_article"))}
          </p>
          {verdict && (
            <ul className="story-kind-reasons" data-testid="story-kind-reasons">
              {verdict.reasons.map((reason) => (
                <li key={`${reason.code}-${reason.value}`}>
                  {describeReason(reason, entry, polyglot)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {[NEWS, ...NOT_NEWS_KINDS].map((kind) => (
        <button
          key={kind}
          aria-current={kind === current ? "true" : undefined}
          className="reader-action-sheet__item story-kind-item"
          data-testid={`story-kind-${kind}`}
          type="button"
          onClick={() => choose(kind)}
        >
          <span>{polyglot.t(`not_news.badges.${kind}`)}</span>
          {kind === current && <IconCheck aria-hidden="true" />}
        </button>
      ))}
    </ReaderActionSheet>
  )
}

export default StoryKindSheet
