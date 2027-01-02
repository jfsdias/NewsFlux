// Node's direct unit runner requires the extension; Vite resolves the same module.
import {
  EDITORIAL_IMAGE_CLASSES,
  getEditorialImageClass,
  getUrlSizeHint,
} from "./editorial-layout.js" // eslint-disable-line import/extensions

const toPositiveNumber = (value) => {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : null
}

const getAspectRatio = (cover) => {
  const width = toPositiveNumber(cover.width)
  const height = toPositiveNumber(cover.height)
  if (width && height) {
    return width / height
  }
  const hint = getUrlSizeHint(cover.src)
  const hintWidth = toPositiveNumber(hint?.width)
  const hintHeight = toPositiveNumber(hint?.height)
  return hintWidth && hintHeight ? hintWidth / hintHeight : null
}

/**
 * The cover frame of a column card: banner or 80 px thumbnail, and the banner's aspect ratio
 * (null means the CSS default, 16:9).
 *
 * It is decided from the entry's metadata before the image loads and never from the loaded
 * image. The list is virtualized: a row that changes height after it is on screen is drawn over
 * its neighbours for a frame until the virtualizer re-measures it (the scroll flicker). In "auto"
 * the editorial classifier decides, so both layouts agree on which images are big.
 *
 * @param {Array<{ src?: string, width?: number, height?: number }>} candidates Cover candidates in preference order ({ src, width, height }).
 * @param {"auto"|"banner"|"thumbnail"|"none"} coverDisplayMode
 * @returns {{ aspectRatio: number|null, isWideImage: boolean }}
 */
const getArticleCardCoverGeometry = (candidates, coverDisplayMode) => {
  const cover = Array.isArray(candidates) ? candidates.find((item) => item?.src) : null
  if (!cover) {
    return { aspectRatio: null, isWideImage: false }
  }

  const isWideImage =
    coverDisplayMode === "banner" ||
    (coverDisplayMode === "auto" &&
      getEditorialImageClass({ coverCardCandidates: candidates }) ===
        EDITORIAL_IMAGE_CLASSES.STRONG)

  return { aspectRatio: getAspectRatio(cover), isWideImage }
}

export default getArticleCardCoverGeometry
