import { useMemo } from "react"

import useCardTint from "@/hooks/useCardTint"
import { hexToRgb, srgbToOklch } from "@/utils/card-tint"
import { deriveReaderTints, resolveBodyLinkColor } from "@/utils/immersive-reader"
import { READER_THEME_OPTIONS } from "@/utils/reader-themes"

/**
 * The immersive reader's colours for a story: Catch up's card tint (sampled lazily from the hero
 * image once per session and cached, or the feed's stable fallback) re-clamped into a reading
 * background for both polarities. Returns CSS custom properties for the reader; CSS picks the
 * polarity the reader is showing.
 *
 * @param {object | null} entry
 * @param {{ enabled?: boolean }} [options]
 */
const useReaderTint = (entry, { enabled = true } = {}) => {
  const cardTint = useCardTint(enabled ? entry : null)
  const tint = cardTint?.tint ?? null
  const source = cardTint?.source ?? null
  const accent = cardTint?.accent ?? null

  return useMemo(() => {
    if (!tint) {
      return { source: null, style: {} }
    }
    const { dark, light } = deriveReaderTints(tint)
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
        "--imm-tint-dark": dark.background,
        "--imm-text-dark": dark.text,
        "--imm-muted-dark": dark.muted,
        "--imm-link-dark": dark.link,
        "--imm-tint-light": light.background,
        "--imm-text-light": light.text,
        "--imm-muted-light": light.muted,
        "--imm-link-light": light.link,
        // The no-image hero glows with the tint's own light accent (never a flat grey block).
        "--imm-glow": accent,
      },
    }
  }, [accent, source, tint])
}

export default useReaderTint
