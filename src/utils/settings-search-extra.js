// Node's direct tests require explicit sibling extensions.
import { MIN_CORRECTIONS } from "./not-news/learn.js" // eslint-disable-line import/extensions
import { NOT_NEWS_KINDS } from "./not-news/rules.js" // eslint-disable-line import/extensions
import { SETTINGS_TAB_KEYS } from "./settings-navigation.js" // eslint-disable-line import/extensions

const { AI_SUMMARIES, DISCOVER, GENERAL, HOTKEYS, LISTS, OFFLINE_DATA, READING } = SETTINGS_TAB_KEYS

const nativeOnly = ({ native }) => native

const entries = [
  // Hotkeys (desktop/medium)
  ...[
    "navigateToPreviousArticle",
    "navigateToPreviousUnreadArticle",
    "navigateToPreviousCategory",
    "navigateToNextArticle",
    "navigateToNextUnreadArticle",
    "navigateToNextCategory",
    "scrollArticleUp",
    "scrollArticleDown",
    "openLinkExternally",
    "toggleReadStatus",
    "fetchOriginalArticle",
    "toggleStarStatus",
    "saveToThirdPartyServices",
    "openPhotoSlider",
    "openSearchModal",
    "refreshArticleList",
    "exitDetailView",
    "showHotkeysSettings",
  ].map((action) => ({
    id: `hotkey-${action}`,
    tabKey: HOTKEYS,
    sectionKey: "settings.hotkeys",
    titleKey: `hotkeys.${action}`,
    desktopOnly: true,
    keywords: ["keyboard", "shortcut", "hotkey", action],
  })),

  // Discover
  ...[
    ["discover-enabled", "enabled", ["headlines", "news", "explore"]],
    ["discover-regions", "regions", ["brazil", "world", "region"]],
    ["discover-editions", "editions", ["country", "edition", "world"]],
    ["discover-topics", "topics", ["chips", "sections", "topics"]],
    ["discover-auto-refresh", "auto_refresh", ["interval", "reload", "timer"]],
    ["discover-blocked", "blocked", ["unblock", "blocked sources"]],
  ].map(([id, key, keywords]) => ({
    id,
    tabKey: DISCOVER,
    sectionKey: "discover.settings_section",
    titleKey: `discover.${key}_label`,
    descriptionKey: `discover.${key}_description`,
    when: ({ settings }) =>
      key === "enabled" ||
      (settings.discoverEnabled &&
        (key !== "editions" || settings.discoverRegions?.includes("WORLD"))),
    keywords,
  })),
  {
    id: "read-copies-too",
    tabKey: READING,
    sectionKey: "settings.section_read_status",
    titleKey: "settings.read_copies_too_label",
    descriptionKey: "settings.read_copies_too_description",
  },
  {
    id: "panorama-folders",
    tabKey: LISTS,
    sectionKey: "settings.section_list_contents",
    titleKey: "settings.panorama_folders_label",
    descriptionKey: "settings.panorama_folders_description",
    when: ({ settings }) => settings.groupHomeStories && settings.homePanorama,
  },
  {
    id: "triage-review-keep-candidates",
    tabKey: LISTS,
    sectionKey: "settings.section_list_contents",
    titleKey: "settings.triage_review_keep_candidates_label",
    descriptionKey: "settings.triage_review_keep_candidates_description",
    when: ({ settings }) => settings.feedTriage,
  },
  ...NOT_NEWS_KINDS.map((kind) => ({
    id: `not-news-${kind}`,
    tabKey: READING,
    sectionKey: "settings.section_not_news",
    titleKey: `not_news.kinds.${kind}`,
  })),
  {
    id: "learn-not-news",
    tabKey: READING,
    sectionKey: "settings.section_not_news",
    titleKey: "settings.learn_not_news_label",
    descriptionKey: "settings.learn_not_news_description",
    descriptionArgs: { count: MIN_CORRECTIONS },
    keywords: ["corrections", "learn", "outside the news"],
  },
  {
    id: "learned-not-news",
    tabKey: READING,
    sectionKey: "settings.section_not_news",
    titleKey: "settings.learned_not_news",
    descriptionKey: "settings.learned_not_news_description",
    titleArgs: ({ notNewsCorrectionCount }) => ({ smart_count: notNewsCorrectionCount }),
    when: ({ notNewsCorrectionCount }) => notNewsCorrectionCount > 0,
    keywords: ["forget", "corrections", "outside the news"],
  },
  {
    id: "offline-sync",
    tabKey: OFFLINE_DATA,
    sectionKey: "settings.section_offline",
    titleKey: "settings.offline_sync_label",
    when: ({ offlineSupported, online, settings }) =>
      offlineSupported && online && settings.offlineArticleLimit > 0,
  },
  {
    id: "discover-refresh-interval",
    tabKey: DISCOVER,
    sectionKey: "discover.settings_section",
    titleKey: "discover.refresh_every",
    when: ({ settings }) => settings.discoverEnabled && settings.discoverAutoRefresh,
  },
  ...["new_stories", "sources", "digest", "digest_times"].map((key) => ({
    id: `phone-${key}`,
    tabKey: GENERAL,
    sectionKey: "settings.section_notifications",
    titleKey: `phone.${key}_label`,
    descriptionKey: `phone.${key}_description`,
    when: ({ native, phoneNotifications }) =>
      native &&
      (key !== "sources" || phoneNotifications?.newStories) &&
      (key !== "digest_times" || phoneNotifications?.digest),
  })),
  ...["essentials", "latest", "source", "unread", "tile"].map((kind) => ({
    id: `phone-widget-${kind}`,
    tabKey: GENERAL,
    sectionKey: "phone.widgets_section",
    titleKey: `phone.widget_${kind}_label`,
    when: ({ native, addableItems }) => native && addableItems?.includes(kind),
  })),
  {
    id: "phone-ai",
    tabKey: GENERAL,
    sectionKey: "phone.ai_section",
    titleKey: "phone.ai_label",
    when: nativeOnly,
  },
  {
    id: "phone-reader-address",
    tabKey: GENERAL,
    sectionKey: "phone.services_section",
    titleKey: "login.reader_address_label",
    descriptionKey: "login.reader_address_hint",
    when: nativeOnly,
  },
  {
    id: "trouble-record",
    tabKey: GENERAL,
    sectionKey: "about.title",
    titleKey: "phone.trouble.title",
    descriptionKey: "phone.trouble.description",
    when: nativeOnly,
  },
  {
    id: "similarity-profile",
    tabKey: AI_SUMMARIES,
    sectionKey: "article_intelligence.settings_section",
    titleKey: "similarity_profile.label",
    descriptionKey: "similarity_profile.description",
    when: ({ serverAiReady, storyCandidateRanking }) => serverAiReady && storyCandidateRanking,
    keywords: ["similarity", "grouping", "ranking", "home", "model"],
  },
  {
    id: "ai-fallback",
    tabKey: AI_SUMMARIES,
    sectionKey: "article_intelligence.settings_section",
    titleKey: "article_intelligence.fallback_label",
    when: ({ serverAiReady, aiModelCatalogue }) => serverAiReady && aiModelCatalogue,
  },
  ...["status", "key", "models"].map((key) => ({
    id: `litellm-${key}`,
    tabKey: AI_SUMMARIES,
    sectionKey: "article_intelligence.litellm_section",
    titleKey: `article_intelligence.litellm_${key}`,
    when: ({ serverAiReady, liteLlmAdmin }) => serverAiReady && liteLlmAdmin,
  })),
  {
    id: "litellm-migration",
    tabKey: AI_SUMMARIES,
    sectionKey: "article_intelligence.litellm_migration_section",
    titleKey: "article_intelligence.litellm_migration_title",
    when: ({ serverAiReady, liteLlmMigration }) => serverAiReady && liteLlmMigration,
  },
]

export default entries
