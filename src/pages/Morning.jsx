import { useCallback } from "react"

import { getAllEntries } from "@/apis"
import Content from "@/components/Content/Content"
import MorningEdition from "@/components/MorningEdition/MorningEdition"
import { MORNING_QUEUE_LIMIT } from "@/utils/magazine-pages"

// The Catch up session: every unread story, oldest first. The folders become the magazine's
// sections (see MorningEdition). The same entries endpoint as the lists; whatever status or search
// the list settings hold does not apply here.
const MORNING_QUEUE_PARAMS = Object.freeze({
  order: "published_at",
  direction: "asc",
  filterDate: null,
  limit: MORNING_QUEUE_LIMIT,
})

const Morning = () => {
  const getEntries = useCallback(() => getAllEntries("unread", MORNING_QUEUE_PARAMS), [])

  return (
    <Content
      getEntries={getEntries}
      info={{ from: "morning", id: "" }}
      listContent={MorningEdition}
      listContentSplit="book"
    />
  )
}

export default Morning
