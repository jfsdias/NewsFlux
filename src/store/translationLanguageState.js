import { persistentAtom } from "@nanostores/persistent"

import { DEFAULT_TRANSLATION_LANGUAGE, TRANSLATION_LANGUAGES } from "@/utils/ai-task-contract"

// The target language of the Reader's on-tap translation. Persistence is owner-approved
// (2026-12-20): the choice is stored locally on this device only (localStorage), never exported
// or synchronized, and no network call is involved. The Reader UI itself stays English-only;
// this only chooses the translation.
export const translationLanguageState = persistentAtom(
  "translation-language-v1",
  DEFAULT_TRANSLATION_LANGUAGE,
  {
    encode: (value) => JSON.stringify(value),
    decode: (value) => {
      let language
      try {
        language = JSON.parse(value)
      } catch {
        language = value
      }
      return TRANSLATION_LANGUAGES.includes(language) ? language : DEFAULT_TRANSLATION_LANGUAGE
    },
  },
)

export const setTranslationLanguage = (language) => {
  if (TRANSLATION_LANGUAGES.includes(language)) {
    translationLanguageState.set(language)
  }
}
