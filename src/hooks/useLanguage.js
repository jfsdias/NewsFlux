import { useStore } from "@nanostores/react"
import dayjs from "dayjs"
import "dayjs/locale/en"
import "dayjs/locale/pt-br"
import { map } from "nanostores"
import Polyglot from "node-polyglot"
import { useEffect } from "react"

import { settingsState, updateSettings } from "@/store/settingsState"
import { createLanguageLoader } from "@/utils/language-loader"
import { getBrowserLanguage } from "@/utils/locales"
import createSetter from "@/utils/nanostores"
import { defaultInterfaceLanguage } from "@/utils/settings-schema"

// dayjs locale names differ from the interface language codes ("pt-BR" -> "pt-br").
const dayjsLocaleFor = (language) => (language === "pt-BR" ? "pt-br" : "en")

// Typed as loaded: App shows nothing until the first language is published, so no component meets
// the `null` it starts with.
/** @type {import("nanostores").MapStore<{ polyglot: import("@/app-types").Polyglot, language: string }>} */
export const polyglotState = map({
  polyglot: null,
  // The language actually loaded and published. It differs from the language setting when a
  // load fell back to en-US, and drives the Arco locale and <html lang>.
  language: null,
})
const setPolyglot = createSetter(polyglotState, "polyglot")
const setLoadedLanguage = createSetter(polyglotState, "language")

// Publish one loaded language everywhere it is visible: polyglot phrases and locale, dayjs,
// and <html lang>. A stale load never reaches here (see createLanguageLoader).
const applyLanguage = ({ language, phrases }) => {
  // Before the phrases: whoever hears of the new language formats dates in it at once.
  dayjs.locale(dayjsLocaleFor(language))
  // A new instance on every switch, so memoized consumers keyed on polyglot recompute.
  setPolyglot(new Polyglot({ phrases: phrases, locale: language }))
  setLoadedLanguage(language)
  document.documentElement.lang = language
}

const languageLoader = createLanguageLoader({ publish: applyLanguage })

const useLanguage = () => {
  const { language } = useStore(settingsState, { keys: ["language"] })

  useEffect(() => {
    if (language) {
      languageLoader(language)
    } else {
      updateSettings({ language: defaultInterfaceLanguage(getBrowserLanguage()) })
    }
  }, [language])
}

export default useLanguage
