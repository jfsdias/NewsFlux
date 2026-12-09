// Node's direct unit runner requires the extension; Vite resolves the same module.
// eslint-disable-next-line import/extensions
import { WIDE_IMAGE_RATIO } from "./constants.js"
// eslint-disable-next-line import/extensions
import { EDITORIAL_IMAGE_CLASSES, getEditorialImageClass } from "./editorial-layout.js"

const THUMBNAIL_MAX_DIMENSION = 250

const toPositiveNumber = (value) => {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

/**
 * The cover frame of a column card: banner or 80 px thumbnail, and the banner's aspect ratio.
 *
 * It is decided from the entry's metadata before the image loads and never from the loaded
 * image. The list is virtualized: a row that changes height after it is on screen is drawn over
 * its neighbours for a frame until the virtualizer re-measures it (the scroll flicker).
 *
 * @param {object|null|undefined} cover The first cover candidate ({ src, width, height, ... }).
 * @param {"auto"|"banner"|"thumbnail"|"none"} coverDisplayMode
 * @returns {{ aspectRatio: number|null, isWideImage: boolean }}
 */
const getArticleCardCoverGeometry = (cover, coverDisplayMode) => {
  if (!cover?.src) {
    return { aspectRatio: null, isWideImage: false }
  }

  const width = toPositiveNumber(cover.width)
  const height = toPositiveNumber(cover.height)
  const aspectRatio = width && height ? width / height : null

  if (coverDisplayMode === "banner") {
    return { aspectRatio, isWideImage: true }
  }
  if (coverDisplayMode !== "auto") {
    return { aspectRatio, isWideImage: false }
  }
  if (aspectRatio !== null) {
    const isThumbnailSize = Math.max(width, height) <= THUMBNAIL_MAX_DIMENSION
    return { aspectRatio, isWideImage: aspectRatio >= WIDE_IMAGE_RATIO && !isThumbnailSize }
  }

  // No dimensions: the same rule the editorial list uses for unsized images (figure images and
  // the feed's preferred image are banners, anything else a thumbnail).
  return {
    aspectRatio: null,
    isWideImage:
      getEditorialImageClass({ coverCardCandidates: [cover] }) === EDITORIAL_IMAGE_CLASSES.STRONG,
  }
}

export default getArticleCardCoverGeometry
