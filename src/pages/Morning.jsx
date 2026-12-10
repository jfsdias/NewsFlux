import { useStore } from "@nanostores/react"
import { useCallback } from "react"

import { getAllEntries, getCategoryEntries } from "@/apis"
import Content from "@/components/Content/Content"
import MorningEdition from "@/components/MorningEdition/MorningEdition"
import { MORNING_ALL_FOLDERS, morningFolderState } from "@/store/morningEditionState"
import { MORNING_QUEUE_LIMIT } from "@/utils/morning-queue"

// The overnight queue: unread stories, oldest first, in the chosen folder. The same entries
// endpoints as the lists; whatever status or search the list settings hold does not apply here.
const MORNING_QUEUE_PARAMS = Object.freeze({
  order: "published_at",
  direction: "asc",
  filterDate: null,
  limit: MORNING_QUEUE_LIMIT,
})

const Morning = () => {
  const folder = useStore(morningFolderState)
  const categoryId = folder === MORNING_ALL_FOLDERS ? "" : folder

  const getEntries = useCallback(
    () =>
      categoryId
        ? getCategoryEntries(categoryId, "unread", false, MORNING_QUEUE_PARAMS)
        : getAllEntries("unread", MORNING_QUEUE_PARAMS),
    [categoryId],
  )

  return (
    <Content
      getEntries={getEntries}
      info={{ from: "morning", id: categoryId }}
      listContent={MorningEdition}
    />
  )
}

export default Morning
