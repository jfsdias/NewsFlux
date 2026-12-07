import { atom } from "nanostores"

import { DEFAULT_TRANSLATION_LANGUAGE, TRANSLATION_LANGUAGES } from "@/utils/ai-task-contract"

// The target language of the Reader's on-tap translation. Session-only on purpose: it lives in
// memory for this tab and is never stored or exported (a persisted preference is an owner
// decision). The Reader UI itself stays English-only; this only chooses the translation.
export const translationLanguageState = atom(DEFAULT_TRANSLATION_LANGUAGE)

export const setTranslationLanguage = (language) => {
  if (TRANSLATION_LANGUAGES.includes(language)) {
    translationLanguageState.set(language)
  }
}
