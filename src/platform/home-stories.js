/** Home's stories for the widgets, notifications and "Listen". On the web nothing happens. */
import { callNative, nativeBridge } from "./bridge"
import { buildSnapshot } from "./snapshot"

import { htmlToText } from "@/utils/speech-items"

const unread = (entries) => entries.filter((entry) => entry.status === "unread")

let snapshot = /** @type {ReturnType<typeof buildSnapshot> | null} */ (null)
let essentialEntries = []
let latestEntries = []

export const publishedSnapshot = () => snapshot

export const rememberSnapshot = (next) => {
  snapshot = next
  if (!next) {
    essentialEntries = []
    latestEntries = []
  }
}

export const publishHomeStories = ({ essentials, entries, unread: unreadCount }) => {
  if (!nativeBridge()) {
    return
  }
  essentialEntries = essentials
  latestEntries = entries
  snapshot = buildSnapshot({ essentials, entries, unread: unreadCount, toText: htmlToText })
  void callNative("publishSnapshot", snapshot)
}

/** Unread Essentials, or the newest unread stories when there are none, with their full text. */
export const storiesToHear = () => {
  const essentials = unread(essentialEntries)
  return (essentials.length > 0 ? essentials : unread(latestEntries)).slice(0, 8)
}
