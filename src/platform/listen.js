import { callNative } from "./bridge"
import { publishedSnapshot, storiesToHear } from "./home-stories"

import { nativeSpeechState } from "@/store/nativeAppState"
import { toSpeechItems } from "@/utils/speech-items"

const unread = (stories) => (stories ?? []).filter((story) => !story.read)

const fromSnapshot = (snapshot) => {
  const essentials = unread(snapshot?.essentials)
  return (essentials.length > 0 ? essentials : unread(snapshot?.latest))
    .slice(0, 8)
    .map((story) => ({
      id: story.id,
      title: story.title,
      feed: { title: story.source },
      coverSource: story.image,
      content: story.excerpt,
    }))
}

/** Reads the unread Essentials aloud, one after the other. False when there is nothing to read. */
const listenToEssentials = async () => {
  let entries = storiesToHear()
  if (entries.length === 0) {
    const stored = publishedSnapshot() ? null : await callNative("getSnapshot")
    entries = fromSnapshot(publishedSnapshot() ?? stored?.snapshot)
  }
  const items = toSpeechItems(entries)
  if (items.length === 0) {
    return false
  }
  await callNative("speechStart", {
    items,
    itemIndex: 0,
    chunk: 0,
    rate: nativeSpeechState.get().rate,
  })
  return true
}

export default listenToEssentials
