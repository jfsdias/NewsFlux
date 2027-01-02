import { attributesToProps, domToReact } from "html-react-parser"

import ArticleTable from "./ArticleTable"
import DeferredCodeBlock from "./DeferredCodeBlock"
import ImageLinkTag from "./ImageLinkTag"
import ImageOverlayButton from "./ImageOverlayButton"

import ContentAudio from "@/components/ui/ContentAudio"
import PlyrPlayer from "@/components/ui/LazyPlyrPlayer"
import extractCodeContent from "@/utils/code-content"
import { getCodeLanguage } from "@/utils/code-languages"

const renderCodeBlock = (preElement) => {
  const codeElement = preElement.children?.find((child) => child.name === "code") ?? preElement

  return (
    <DeferredCodeBlock languageHint={getCodeLanguage(preElement)}>
      {extractCodeContent(codeElement)}
    </DeferredCodeBlock>
  )
}

// Bluesky's feeds bring a video as its thumbnail; the player takes its place in the text.
const isBskyVideo = (node) => /video\.bsky\.app.*thumbnail\.jpg$/.test(node.attribs?.src)

// The immersive hero already shows the lead image; the body does not repeat it.
const isHeroImage = (node, heroSource) => Boolean(heroSource) && node.attribs?.src === heroSource
const HIDDEN_HERO_IMAGE = <></>
// The hero only shows a video's thumbnail: the player still has its place in the body.
const isRepeatedHero = (node, heroSource) => isHeroImage(node, heroSource) && !isBskyVideo(node)

const handleLinkWithImage = (node, getImageIndex, togglePhotoSlider, heroSource) => {
  const imgNodes = node.children.filter((child) => child.type === "tag" && child.name === "img")
  if (imgNodes.length === 1 && isHeroImage(imgNodes[0], heroSource)) {
    return HIDDEN_HERO_IMAGE
  }

  if (imgNodes.length > 0) {
    // If there are multiple images, render them with link display
    if (imgNodes.length > 1) {
      return (
        <div className="image-wrapper">
          <div className="image-container">
            {imgNodes.map((imgNode, index) => (
              <div key={`link-img-${index}`}>
                {handleImage(imgNode, getImageIndex, togglePhotoSlider)}
              </div>
            ))}
            <ImageLinkTag href={node.attribs.href} />
          </div>
        </div>
      )
    }

    // Single image case
    const index = getImageIndex(imgNodes[0].attribs.src)
    if (index < 0) {
      return node
    }

    return (
      <ImageOverlayButton
        isLinkWrapper
        index={index}
        node={node}
        togglePhotoSlider={togglePhotoSlider}
      />
    )
  }
  return node
}

const handleBskyVideo = (node) => {
  if (isBskyVideo(node)) {
    const thumbnailUrl = node.attribs.src
    const playlistUrl = thumbnailUrl.replace("thumbnail.jpg", "playlist.m3u8")

    return <PlyrPlayer poster={thumbnailUrl} src={playlistUrl} />
  }
  return null
}

/**
 * @param {{ attribs: Record<string, string> }} node
 * @returns {import("react").ImgHTMLAttributes<HTMLImageElement>}
 */
const getOptimizedImageProps = (node) => {
  const imageProps = attributesToProps(node.attribs, "img")
  return {
    ...imageProps,
    decoding: /** @type {"async" | "auto" | "sync"} */ (imageProps.decoding ?? "async"),
    loading: /** @type {"eager" | "lazy"} */ (imageProps.loading ?? "lazy"),
  }
}

const handleImage = (node, getImageIndex, togglePhotoSlider, heroSource) => {
  const bskyVideoPlayer = handleBskyVideo(node)
  if (bskyVideoPlayer) {
    return bskyVideoPlayer
  }
  if (isHeroImage(node, heroSource)) {
    return HIDDEN_HERO_IMAGE
  }

  const index = getImageIndex(node.attribs.src)
  if (index < 0) {
    return <img {...getOptimizedImageProps(node)} />
  }

  return <ImageOverlayButton index={index} node={node} togglePhotoSlider={togglePhotoSlider} />
}

const handleTableBasedCode = (node) => {
  const tbody = node.children.find((child) => child.name === "tbody")
  if (!tbody) {
    return null
  }

  const tr = tbody.children.find((child) => child.name === "tr")
  if (!tr) {
    return null
  }

  // Filter for td elements to handle whitespace text nodes
  const tdElements = tr.children.filter((child) => child.name === "td")
  if (tdElements.length !== 2) {
    return null
  }

  const [, codeTd] = tdElements
  const codePre = codeTd.children.find((child) => child.name === "pre")

  if (!codePre) {
    return null
  }

  return codePre
}

// Preserve presentational tables; normalize and wrap data tables for horizontal scrolling.
const handleContentTable = (node, parserOptions) => {
  const tableRole = node.attribs?.role?.trim().toLowerCase()
  if (tableRole === "none" || tableRole === "presentation") {
    return node
  }

  const tbody = node.children.find((child) => child.name === "tbody")
  if (tbody) {
    for (const row of tbody.children) {
      if (row.name !== "tr") {
        continue
      }

      // Keep empty cells because their positions and spans are part of the table's semantics.
      row.children = row.children.filter(({ name }) => name === "td" || name === "th")
    }
  }

  return <ArticleTable node={node} options={parserOptions} />
}

// Helper function to process figcaption content
const processFigcaptionContent = (children) => {
  if (!children) {
    return null
  }

  return children.map((child, index) => {
    if (child.type === "text") {
      return child.data
    }
    if (child.type === "tag") {
      const Tag = child.name
      const props = attributesToProps(child.attribs, child.name)

      if (child.name === "br") {
        return <br key={index} />
      }

      if (!child.children?.length) {
        return <Tag key={index} {...props} />
      }

      return (
        <Tag key={index} {...props}>
          {child.children ? processFigcaptionContent(child.children) : null}
        </Tag>
      )
    }
    return null
  })
}

const handleFigure = (node, getImageIndex, togglePhotoSlider, options, heroSource) => {
  const firstChild = node.children[0]
  const hasImages = node.children.some((child) => child.name === "img")
  const images = node.children.filter((child) => child.name === "img")
  const hasCaption = node.children.some((child) => child.name === "figcaption")
  if (
    images.length > 0 &&
    !hasCaption &&
    images.every((image) => isRepeatedHero(image, heroSource))
  ) {
    return HIDDEN_HERO_IMAGE
  }

  // Handle code blocks wrapped in figure
  if (firstChild?.name === "pre") {
    const codeElement = firstChild.children?.find((child) => child.name === "code") ?? firstChild
    return extractCodeContent(codeElement) ? renderCodeBlock(firstChild) : null
  }

  // Handle table-based code blocks with line numbers
  if (firstChild?.name === "table") {
    const codePre = handleTableBasedCode(firstChild)
    if (!codePre) {
      return null
    }

    const codeElement = codePre.children?.find((child) => child.name === "code") ?? codePre
    return extractCodeContent(codeElement) ? renderCodeBlock(codePre) : null
  }

  // Handle multiple images in figure with figcaption support
  if (hasImages) {
    // The lead image lives in the immersive hero; a caption it leaves behind is kept (not hidden)
    // as the hero's credit line, styled apart from a figure caption.
    const isLiftedHero = images.every((image) => isRepeatedHero(image, heroSource))
    return (
      <figure className={isLiftedHero ? "article-hero-credit" : undefined}>
        {node.children.map((child, index) => {
          if (child.name === "img") {
            return (
              <div key={`figure-img-${index}`}>
                {handleImage(child, getImageIndex, togglePhotoSlider, heroSource)}
              </div>
            )
          }
          if (child.name === "figcaption") {
            return (
              <figcaption key={`figure-caption-${index}`}>
                {processFigcaptionContent(child.children)}
              </figcaption>
            )
          }
          return domToReact([child], options)
        })}
      </figure>
    )
  }

  return null
}

const handleCodeBlock = (node) => {
  // Remove line number text for code blocks in VuePress / VitePress
  let currentNode = node.next
  while (currentNode) {
    const nextNode = currentNode.next
    const isLineNumber = currentNode.type === "text" && /^\d+(<br>|\n)*/.test(currentNode.data)
    const isBreak = currentNode.type === "tag" && currentNode.name === "br"

    if (isLineNumber || isBreak) {
      currentNode.data = ""
      currentNode.type = "text"
    }
    currentNode = nextNode
  }

  return renderCodeBlock(node)
}

const handleVideo = (node) => {
  const sourceNode = node.children?.find((child) => child.name === "source" && child.attribs?.src)

  const videoSrc = sourceNode?.attribs.src || node.attribs.src

  if (!videoSrc) {
    return node
  }

  return (
    <PlyrPlayer poster={node.attribs.poster} sourceType={sourceNode?.attribs.type} src={videoSrc} />
  )
}

const getHtmlParserOptions = (getImageIndex, togglePhotoSlider, heroSource = null) => {
  const options = {
    replace: (node) => {
      if (node.type !== "tag") {
        return node
      }

      switch (node.name) {
        case "h1": {
          return (
            <h2 {...attributesToProps(node.attribs, "h2")}>{domToReact(node.children, options)}</h2>
          )
        }
        case "a": {
          return node.children.length > 0
            ? handleLinkWithImage(node, getImageIndex, togglePhotoSlider, heroSource)
            : node
        }
        case "img": {
          return handleImage(node, getImageIndex, togglePhotoSlider, heroSource)
        }
        case "pre": {
          return handleCodeBlock(node)
        }
        case "figure": {
          return handleFigure(node, getImageIndex, togglePhotoSlider, options, heroSource)
        }
        case "audio": {
          return <ContentAudio node={node} />
        }
        case "video": {
          return handleVideo(node)
        }
        case "table": {
          return handleContentTable(node, options)
        }
        default: {
          return node
        }
      }
    },
  }
  return options
}

export default getHtmlParserOptions
