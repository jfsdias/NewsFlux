import { useStore } from "@nanostores/react"
import { useMemo } from "react"

import { settingsState } from "@/store/settingsState"
import detectArticleLanguage from "@/utils/article-language"
import { READER_THEME_AUTO } from "@/utils/reader-themes"

/**
 * Attributes for the reader surface (`.article-container`): the reader colour theme and line height
 * choices, scoped by CSS, and the article's `lang` (when it can be told) so hyphenation uses the right
 * dictionary. `auto` theme and the default line height add nothing, so existing readers look as before.
 */
const useReaderSurface = (activeContent) => {
  const { readerLineHeight, readerTheme } = useStore(settingsState, {
    keys: ["readerLineHeight", "readerTheme"],
  })
  const title = activeContent?.title
  const content = activeContent?.content
  const lang = useMemo(
    () => detectArticleLanguage(`${title ?? ""} ${content ?? ""}`) ?? undefined,
    [title, content],
  )

  return {
    "data-reader-leading": readerLineHeight === "default" ? undefined : readerLineHeight,
    "data-reader-theme": readerTheme === READER_THEME_AUTO ? undefined : readerTheme,
    lang,
  }
}

export default useReaderSurface
