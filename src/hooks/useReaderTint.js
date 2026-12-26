import { useMemo } from "react"

import useCardTint from "@/hooks/useCardTint"
import useSourceTint from "@/hooks/useSourceTint"
import { hexToRgb, srgbToOklch } from "@/utils/card-tint"
import { resolveBodyLinkColor } from "@/utils/immersive-reader"
import { READER_THEME_OPTIONS } from "@/utils/reader-themes"

/**
 * What the immersive reader takes from a story's own colour (Catch up's card tint, sampled lazily
 * from the hero image once per session and cached; without one, the source's own colour, else the
 * feed's stable fallback): the links, in one shade per reading theme, and the glow of a hero without
 * an image. The page itself wears the reading theme. Returns CSS custom properties for the reader.
 *
 * @param {object | null} entry
 * @param {{ enabled?: boolean }} [options]
 */
const useReaderTint = (entry, { enabled = true } = {}) => {
  const storyTint = useCardTint(enabled ? entry : null)
  // A story with an image keeps what the image gives, even when it cannot be read.
  const cardTint = useSourceTint(storyTint && !entry.coverSource ? entry.feed : null) ?? storyTint
  const tint = cardTint?.tint ?? null
  const source = cardTint?.source ?? null
  const accent = cardTint?.accent ?? null

  return useMemo(() => {
    if (!tint) {
      return { source: null, style: {} }
    }
    const { h, c } = srgbToOklch(hexToRgb(tint))
    const links = {}
    for (const { value, background, text, link = text } of READER_THEME_OPTIONS) {
      if (!background) {
        continue
      }
      links[`--story-link-${value}`] = resolveBodyLinkColor({
        storyHue: c > 0.001 ? h : null,
        themeLink: link,
        bodyBg: background,
        themeLinkLightness: srgbToOklch(hexToRgb(link)).l,
      })
    }
    return {
      source,
      style: {
        ...links,
        "--imm-glow": accent,
      },
    }
  }, [accent, source, tint])
}

export default useReaderTint
