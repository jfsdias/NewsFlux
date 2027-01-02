import { nativeBridge } from "@/platform/bridge"

export const readFileAsText = async (file) => {
  try {
    return await file.text()
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error)
    throw new Error(`Failed to read file: ${errorMessage}`, { cause: error })
  }
}

// True once the file is saved or shared; false when the phone's sheet was closed without that. A
// failure rejects.
export const downloadFile = async (content, filename, mimeType) => {
  // A phone app has no downloads: the system asks where to save or send the file.
  const phone = nativeBridge()
  if (phone) {
    const answer = await phone.saveFile({ name: filename, type: mimeType, text: content })
    return Boolean(answer?.completed)
  }
  const blob = new Blob([content], { type: mimeType })
  const objectUrl = globalThis.URL.createObjectURL(blob)
  const downloadLink = document.createElement("a")

  downloadLink.href = objectUrl
  downloadLink.download = filename
  document.body.append(downloadLink)
  downloadLink.click()
  downloadLink.remove()
  globalThis.URL.revokeObjectURL(objectUrl)
  return true
}
