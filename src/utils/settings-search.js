// Node's direct tests require explicit sibling extensions.
import {
  getVisibleSettingsTabs,
  groupSettingsTabs,
  SETTINGS_TAB_KEYS,
} from "./settings-navigation.js" // eslint-disable-line import/extensions
import SETTINGS_SEARCH_CATALOG from "./settings-search-catalog.js" // eslint-disable-line import/extensions

const normalizeSearchText = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()

// Names a page had before, still typed by readers who remember them.
const OLD_PAGE_NAMES = { [SETTINGS_TAB_KEYS.GENERAL]: "general geral" }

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
  const visibleTabs = new Map(
    groupSettingsTabs(
      getVisibleSettingsTabs(isBelowMedium, discoverBuild, aiSummariesAvailable),
    ).flatMap((group) =>
      group.tabs.map(({ key, labelKey }) => [key, { groupKey: group.labelKey, labelKey }]),
    ),
  )

  const scored = []
  for (const item of SETTINGS_SEARCH_CATALOG) {
    const tab = visibleTabs.get(item.tabKey)
    if (!tab) {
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
    const tabLabel = polyglot.t(tab.labelKey)

    const normTitle = normalizeSearchText(title)
    const normDescription = normalizeSearchText(description)
    const normSection = normalizeSearchText(sectionTitle)
    const normTab = normalizeSearchText(tabLabel)
    const normKeywords = normalizeSearchText((item.keywords ?? []).join(" "))
    const ownText = `${normTitle} ${normDescription} ${normSection} ${normTab} ${normKeywords}`
    const groupText = normalizeSearchText(
      `${polyglot.t(tab.groupKey)} ${OLD_PAGE_NAMES[item.tabKey] ?? ""}`,
    )

    if (!tokens.every((token) => `${ownText} ${groupText}`.includes(token))) {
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
    // Found by its group or an old page name only: after what names the words itself ("sync").
    if (!tokens.every((token) => ownText.includes(token))) {
      score = -1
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
  "[role='switch']:not(:disabled, [aria-disabled='true'])",
  "[role='combobox']",
  "[role='slider']",
  "[role='spinbutton']",
  "[role='radio']",
  "a[href]",
].join(", ")

const ownControl = (panelRoot, { title }) =>
  [...panelRoot.querySelectorAll(".setting-row")].find((row) => {
    const heading = row.querySelector(
      ".setting-row-header h6, .setting-row-header .arco-typography",
    )
    return heading?.textContent?.trim() === title
  }) ??
  [...panelRoot.querySelectorAll(".data-action, .add-category-button")].find((button) =>
    button.textContent?.trim().startsWith(title),
  )

const headingOf = (panelRoot, text) =>
  [...panelRoot.querySelectorAll(".setting-section-title, h2, h5")].find(
    (heading) => heading.textContent?.trim() === text,
  )

const focusElement = (target) => {
  target.scrollIntoView?.({ block: "center" })
  const focusable = target.matches?.(FOCUSABLE_CONTROL_SELECTOR)
    ? target
    : // Among choices, the one in force: focus on another would announce a value that is not set.
      (target.querySelector?.("input[type='radio']:checked:not(:disabled)") ??
      target.querySelector?.(FOCUSABLE_CONTROL_SELECTOR))

  if (focusable) {
    focusable.focus({ preventScroll: true })
    return
  }
  // A disabled button takes no focus: its words do.
  const holder = (target.disabled && target.firstElementChild) || target
  holder.setAttribute("tabindex", "-1")
  holder.focus({ preventScroll: true })
}

/**
 * Scrolls to and focuses the matching setting inside an opened settings panel: its row or button,
 * else the heading of that very title; with `orSection`, else the heading of its section.
 */
export const focusSettingTarget = (panelRoot, result, { orSection = true } = {}) => {
  if (!panelRoot) {
    return false
  }

  const target =
    ownControl(panelRoot, result) ??
    headingOf(panelRoot, result.title) ??
    (orSection && result.sectionTitle ? headingOf(panelRoot, result.sectionTitle) : undefined)

  if (!target) {
    return false
  }

  focusElement(target)
  return true
}

const TARGET_WAIT_MS = 3000
const READER_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"]

/**
 * Like focusSettingTarget, for a control that may still be loading: focus waits on the page's title
 * and the panel is watched. Anything the reader does ends the wait and leaves the focus where it
 * is; time running out moves it to the section's heading, if the page has one.
 *
 * @returns {() => void} ends the wait, for a page that changes.
 */
export const waitForSettingTarget = (panelRoot, result, title) => {
  if (focusSettingTarget(panelRoot, result, { orSection: false })) {
    return () => {}
  }
  title?.focus({ preventScroll: true })
  if (!panelRoot) {
    return () => {}
  }

  let timer = null
  let observer = null
  const stop = () => {
    observer.disconnect()
    globalThis.clearTimeout(timer)
    for (const type of READER_EVENTS) {
      globalThis.removeEventListener(type, stop, true)
    }
  }
  observer = new MutationObserver(() => {
    if (focusSettingTarget(panelRoot, result, { orSection: false })) {
      stop()
    }
  })
  observer.observe(panelRoot, { characterData: true, childList: true, subtree: true })
  timer = globalThis.setTimeout(() => {
    stop()
    focusSettingTarget(panelRoot, result)
  }, TARGET_WAIT_MS)
  for (const type of READER_EVENTS) {
    globalThis.addEventListener(type, stop, { capture: true, passive: true })
  }
  return stop
}
