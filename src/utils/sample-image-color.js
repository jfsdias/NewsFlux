const SAMPLE_SIZE = 24

/**
 * An image's key colour, picked by `pick` from a 24×24 canvas sample. The image is requested with
 * CORS; a server that does not allow it (or a canvas the browser taints) gives null. The <img> on
 * screen is a separate, ordinary request.
 */
const sampleImageColor = (src, pick) =>
  new Promise((resolve) => {
    const image = new Image()
    image.crossOrigin = "anonymous"
    image.decoding = "async"
    image.addEventListener("load", () => {
      try {
        const canvas = document.createElement("canvas")
        canvas.width = SAMPLE_SIZE
        canvas.height = SAMPLE_SIZE
        const context = canvas.getContext("2d", { willReadFrequently: true })
        if (!context) {
          resolve(null)
          return
        }
        context.drawImage(image, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE)
        resolve(pick(context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data))
      } catch {
        resolve(null)
      }
    })
    image.addEventListener("error", () => resolve(null))
    image.src = src
  })

export default sampleImageColor
