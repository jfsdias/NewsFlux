/**
 * The longest footer text of each folder. With the numbers left out, a folder's pages read the
 * same; folders whose names differ only by digits share a group, so the longest must be the one kept.
 */
export const longestOfEachFolder = (texts) => {
  const longest = new Map()
  for (const text of texts) {
    const folder = text.replaceAll(/\d+/gu, "")
    if (text.length >= (longest.get(folder)?.length ?? 0)) {
      longest.set(folder, text)
    }
  }
  return [...longest.values()]
}
