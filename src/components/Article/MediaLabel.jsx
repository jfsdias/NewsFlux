import { IconCustomerService, IconPlayCircleFill } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import { polyglotState } from "@/hooks/useLanguage"
import { getMediaLabel, splitMediaMinutes } from "@/utils/media-label"

const MEDIA_ICONS = { podcast: IconCustomerService, video: IconPlayCircleFill }

/** "43 min · Podcast" / "Video" above a row or tile title, coloured by type. */
const MediaLabel = ({ entry }) => {
  const { polyglot } = useStore(polyglotState)
  const media = getMediaLabel(entry)
  if (!media) {
    return null
  }
  const Icon = MEDIA_ICONS[media.kind]
  const length = splitMediaMinutes(media.minutes)
  const lengthLabel = length
    ? length.hours > 0
      ? polyglot.t("article_card.media_hours", length)
      : polyglot.t("article_card.media_minutes", { minutes: length.minutes })
    : null

  return (
    <span className={`media-label media-label-${media.kind}`} data-media-kind={media.kind}>
      <Icon aria-hidden="true" className="media-label-icon" />
      {lengthLabel && (
        <>
          <span className="media-label-length">{lengthLabel}</span>
          <span aria-hidden="true">·</span>
        </>
      )}
      <span className="media-label-kind">{polyglot.t(`article_card.media_${media.kind}`)}</span>
    </span>
  )
}

export default MediaLabel
