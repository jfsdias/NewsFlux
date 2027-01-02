import { atom, onMount } from "nanostores"

import { callNative } from "@/platform/bridge"
import { isNative } from "@/platform/runtime"

export const phoneNotificationStatus = atom(null)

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
