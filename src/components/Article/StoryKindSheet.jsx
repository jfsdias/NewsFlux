import { IconCheck } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import ReaderActionSheet from "./ReaderActionSheet"

import { polyglotState } from "@/hooks/useLanguage"
import useSetStoriesKind from "@/hooks/useSetStoriesKind"
import { learnedState } from "@/store/notNewsLearningState"
import { closeStoryKindRequest, storyKindRequestState } from "@/store/notNewsState"
import { ownerMarksState } from "@/store/ownerMarksState"
import getEntryDisplayTitle from "@/utils/entry-display-title"
import { describeReason } from "@/utils/not-news/describe"
import { NOT_NEWS_KINDS } from "@/utils/not-news/rules"
import { notNewsVerdict, whyGivenBack } from "@/utils/not-news/verdict"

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
  const [entry] = entries
  const isOne = entries.length === 1
  const learned = useStore(learnedState)
  const mark = isOne ? marks[String(entry.id)] : null
  const verdict = isOne ? notNewsVerdict(entry, mark, learned) : null
  const givenBack = isOne && !mark ? whyGivenBack(entry, learned) : null
  const current = isOne && (verdict ? verdict.label : NEWS)
  const title = polyglot.t("not_news.choose_kind", { smart_count: entries.length })

  const choose = (kind) => {
    closeStoryKindRequest()
    setStoriesKind(entries, kind === NEWS ? null : kind)
    onChosen?.()
  }

  return (
    <ReaderActionSheet
      closeLabel={polyglot.t("reader_chrome.close")}
      // What opened the sheet may be gone: the bar of a selection, the label of a story given back.
      fallbackFocusSelector={entry && `.article-entry[data-entry-id="${entry.id}"]`}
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
          {givenBack && (
            <ul className="story-kind-reasons" data-testid="story-kind-reasons">
              <li>
                {polyglot.t("not_news.given_back", {
                  kind: polyglot.t(`not_news.badges.${givenBack.kind}`),
                })}
              </li>
              <li>{describeReason(givenBack.reasons[0], entry, polyglot)}</li>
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
