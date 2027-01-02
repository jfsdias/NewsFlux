import { atom, onMount } from "nanostores"

import { callNative } from "@/platform/bridge"
import { isNative } from "@/platform/runtime"

/** @type {import("nanostores").WritableAtom<Record<string, any> | null>} */
const phoneNotificationStatus = atom(null)

onMount(phoneNotificationStatus, () => {
  if (!isNative) {
    return
  }
  let active = true
  const read = async () => {
    const status = await callNative("notificationStatus")
    if (active && status) {
      phoneNotificationStatus.set(status)
    }
  }
  const readWhenVisible = () => {
    if (document.visibilityState === "visible") {
      void read()
    }
  }
  void read()
  document.addEventListener("visibilitychange", readWhenVisible)
  return () => {
    active = false
    document.removeEventListener("visibilitychange", readWhenVisible)
  }
})

export default phoneNotificationStatus
