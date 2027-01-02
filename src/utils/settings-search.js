// Node's direct tests require explicit sibling extensions.
import { getVisibleSettingsTabs } from "./settings-navigation.js" // eslint-disable-line import/extensions
import SETTINGS_SEARCH_CATALOG from "./settings-search-catalog.js" // eslint-disable-line import/extensions

const normalizeSearchText = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()

const tokenize = (query) => normalizeSearchText(query).split(/\s+/u).filter(Boolean)

/**
 * Searches visible settings entries for the current viewport and build configuration.
 *
 * @param {object} params
 * @param {string} params.query
 * @param {{ t: (key: string) => string }} params.polyglot
 * @param {boolean} params.isBelowMedium
 * @param {boolean} [params.discoverBuild]
 * @param {boolean} [params.aiSummariesAvailable]
 * @param {object} [params.context]
 * @returns {Array<{ id: string, tabKey: string, tabLabel: string, sectionTitle: string, title: string, description: string }>}
 */
export const searchSettingsCatalog = ({
  query,
  polyglot,
  isBelowMedium,
  discoverBuild,
  aiSummariesAvailable,
  context = {},
}) => {
  const tokens = tokenize(query)
  if (tokens.length === 0 || !polyglot) {
    return []
  }

  // Entries of a hidden tab (e.g. the ai-* entries when AI & Summaries is unavailable) never match.
  const visibleTabLabels = new Map(
    getVisibleSettingsTabs(isBelowMedium, discoverBuild, aiSummariesAvailable).map(
      ({ key, labelKey }) => [key, labelKey],
    ),
  )

  const scored = []
  for (const item of SETTINGS_SEARCH_CATALOG) {
    const labelKey = visibleTabLabels.get(item.tabKey)
    if (!labelKey) {
      continue
    }
    if (item.desktopOnly && isBelowMedium) {
      continue
    }
    if (item.belowMediumOnly && !isBelowMedium) {
      continue
    }

    const resolvedContext = { settings: {}, ...context }
    if (item.when && !item.when(resolvedContext)) {
      continue
    }

    const titleArgs =
      typeof item.titleArgs === "function" ? item.titleArgs(resolvedContext) : item.titleArgs
    const descriptionArgs =
      typeof item.descriptionArgs === "function"
        ? item.descriptionArgs(resolvedContext)
        : item.descriptionArgs
    const title = polyglot.t(item.titleKey, titleArgs)
    const description = item.descriptionKey ? polyglot.t(item.descriptionKey, descriptionArgs) : ""
    const sectionTitle = polyglot.t(item.sectionKey)
    const tabLabel = polyglot.t(labelKey)

    const normTitle = normalizeSearchText(title)
    const normDescription = normalizeSearchText(description)
    const normSection = normalizeSearchText(sectionTitle)
    const normTab = normalizeSearchText(tabLabel)
    const normKeywords = normalizeSearchText((item.keywords ?? []).join(" "))
    const haystack = `${normTitle} ${normDescription} ${normSection} ${normTab} ${normKeywords}`

    if (!tokens.every((token) => haystack.includes(token))) {
      continue
    }

    let score = 0
    const normalizedQuery = tokens.join(" ")
    if (normTitle.startsWith(normalizedQuery)) {
      score += 100
    } else if (normTitle.includes(normalizedQuery)) {
      score += 70
    } else if (tokens.every((token) => normTitle.includes(token))) {
      score += 50
    }
    if (tokens.some((token) => normSection.includes(token) || normTab.includes(token))) {
      score += 15
    }
    if (tokens.some((token) => normDescription.includes(token))) {
      score += 5
    }

    scored.push({
      description,
      id: item.id,
      score,
      sectionTitle,
      tabKey: item.tabKey,
      tabLabel,
      title,
    })
  }

  scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
  return scored.map(({ score: _score, ...result }) => result)
}

const FOCUSABLE_CONTROL_SELECTOR = [
  "button:not(:disabled)",
  "input:not(:disabled)",
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  "[role='switch']:not([aria-disabled='true'])",
  "[role='combobox']",
  "[role='slider']",
  "[role='spinbutton']",
  "[role='radio']",
  "a[href]",
].join(", ")

/**
 * Scrolls to and focuses the matching setting row inside an opened settings panel.
 */
export const focusSettingTarget = (panelRoot, { title, sectionTitle }) => {
  if (!panelRoot) {
    return false
  }

  const rows = [...panelRoot.querySelectorAll(".setting-row")]
  let target =
    rows.find((row) => {
      const heading = row.querySelector(
        ".setting-row-header h6, .setting-row-header .arco-typography",
      )
      return heading?.textContent?.trim() === title
    }) ??
    [...panelRoot.querySelectorAll(".data-action button, .add-category-button")].find((button) =>
      button.textContent?.trim().startsWith(title),
    )

  if (!target && sectionTitle) {
    target =
      [...panelRoot.querySelectorAll(".setting-section-title, h2, h5")].find(
        (heading) => heading.textContent?.trim() === sectionTitle,
      ) ?? null
  }

  if (!target) {
    return false
  }

  target.scrollIntoView?.({ block: "center" })
  const focusable = target.matches?.(FOCUSABLE_CONTROL_SELECTOR)
    ? target
    : // Among choices, the one in force: focus on another would announce a value that is not set.
      (target.querySelector?.("input[type='radio']:checked:not(:disabled)") ??
      target.querySelector?.(FOCUSABLE_CONTROL_SELECTOR))

  if (focusable) {
    focusable.focus({ preventScroll: true })
  } else {
    target.setAttribute("tabindex", "-1")
    target.focus({ preventScroll: true })
  }
  return true
}
