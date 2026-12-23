// Node's direct tests require explicit sibling extensions.
import { getVisibleSettingsTabs, SETTINGS_TAB_KEYS } from "./settings-navigation.js" // eslint-disable-line import/extensions

const {
  GENERAL,
  READING,
  AI_SUMMARIES,
  OFFLINE_DATA,
  APPEARANCE,
  FEEDS,
  CATEGORIES,
  HOTKEYS,
  DISCOVER,
} = SETTINGS_TAB_KEYS

export const SETTINGS_SEARCH_CATALOG = Object.freeze([
  // General
  {
    id: "home-page",
    tabKey: GENERAL,
    tabLabelKey: "settings.general",
    sectionKey: "settings.section_startup",
    titleKey: "settings.post_login_page_label",
    descriptionKey: "settings.post_login_page_description",
    keywords: ["startup", "login", "home", "landing"],
  },
  {
    id: "check-updates",
    tabKey: GENERAL,
    tabLabelKey: "settings.general",
    sectionKey: "settings.section_data_maintenance",
    titleKey: "settings.check_for_updates_label",
    descriptionKey: "settings.check_for_updates_description",
    keywords: ["version", "github"],
  },
  {
    id: "settings-transfer",
    tabKey: GENERAL,
    tabLabelKey: "settings.general",
    sectionKey: "settings.section_data_maintenance",
    titleKey: "settings.settings_transfer_label",
    descriptionKey: "settings.settings_transfer_description",
    keywords: ["import", "export", "backup", "restore", "json"],
  },
  {
    id: "push-notifications",
    tabKey: GENERAL,
    tabLabelKey: "settings.general",
    sectionKey: "settings.section_notifications",
    titleKey: "settings.notifications_priority_label",
    descriptionKey: "settings.notifications_priority_description",
    keywords: ["push", "notify", "priority", "alerts", "notifications"],
  },
  {
    id: "app-icon-badge",
    tabKey: GENERAL,
    tabLabelKey: "settings.general",
    sectionKey: "settings.section_notifications",
    titleKey: "settings.app_icon_badge_label",
    descriptionKey: "settings.app_icon_badge_description",
    keywords: ["badge", "icon", "unread", "count", "number"],
  },
  {
    id: "push-test-notification",
    tabKey: GENERAL,
    tabLabelKey: "settings.general",
    sectionKey: "settings.section_notifications",
    titleKey: "settings.notifications_test_label",
    descriptionKey: "settings.notifications_test_description",
    keywords: ["push", "test", "notification", "check"],
  },

  // Reading & Gestures: Article list
  {
    id: "entries-order",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_article_list",
    titleKey: "settings.entries_order_label",
    descriptionKey: "settings.entries_order_description",
    keywords: ["sort", "published", "updated", "date"],
  },
  {
    id: "entries-per-page",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_article_list",
    titleKey: "settings.entries_per_page_label",
    descriptionKey: "settings.entries_per_page_description",
    keywords: ["page size", "limit", "pagination"],
  },
  {
    id: "remove-duplicates",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_article_list",
    titleKey: "settings.remove_duplicates_label",
    descriptionKey: "settings.remove_duplicates_description",
    keywords: ["duplicates", "dedupe", "hash", "url", "title"],
  },
  {
    id: "group-home-stories",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_article_list",
    titleKey: "settings.group_home_stories_label",
    descriptionKey: "settings.group_home_stories_description",
    keywords: ["essentials", "home", "stories"],
  },
  {
    id: "home-panorama",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_article_list",
    titleKey: "settings.home_panorama_label",
    descriptionKey: "settings.home_panorama_description",
    keywords: ["panorama", "home", "outlets", "sources", "local", "national", "world", "folders"],
  },

  // Reading & Gestures: Read status
  {
    id: "mark-read-by",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_read_status",
    titleKey: "settings.mark_read_by_label",
    descriptionKey: "settings.mark_read_by_description",
    keywords: ["unread", "view", "manually"],
  },
  {
    id: "mark-read-on-scroll",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_read_status",
    titleKey: "settings.mark_read_on_scroll_label",
    descriptionKey: "settings.mark_read_on_scroll_description",
    keywords: ["scroll", "auto read"],
  },
  {
    id: "skip-mark-all-read",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_read_status",
    titleKey: "settings.skip_mark_all_read_confirmation_label",
    descriptionKey: "settings.skip_mark_all_read_confirmation_description",
    keywords: ["confirm", "undo", "mark all"],
  },
  {
    id: "mark-all-jump-next",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_read_status",
    titleKey: "settings.mark_all_read_jump_to_next_label",
    descriptionKey: "settings.mark_all_read_jump_to_next_description",
    keywords: ["next unread", "jump"],
  },

  // Reading & Gestures: Content and interaction
  {
    id: "content-browsing-direction",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_content_interaction",
    titleKey: "settings.content_browsing_direction_label",
    descriptionKey: "settings.content_browsing_direction_description",
    keywords: ["ltr", "rtl", "direction", "arrows", "swipe"],
  },
  {
    id: "open-source-on-click",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_content_interaction",
    titleKey: "settings.open_source_on_card_click_label",
    descriptionKey: "settings.open_source_on_card_click_description",
    keywords: ["external", "browser", "website", "tab"],
  },
  {
    id: "update-content-on-fetch",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_content_interaction",
    titleKey: "settings.update_content_on_fetch_label",
    descriptionKey: "settings.update_content_on_fetch_description",
    keywords: ["fetch", "original", "save"],
  },
  {
    id: "enable-context-menu",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_content_interaction",
    titleKey: "settings.enable_context_menu_label",
    descriptionKey: "settings.enable_context_menu_description",
    keywords: ["right click", "long press", "menu"],
  },
  {
    id: "enable-swipe-gesture",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_content_interaction",
    titleKey: "settings.enable_swipe_gesture_label",
    descriptionKey: "settings.enable_swipe_gesture_description",
    belowMediumOnly: true,
    keywords: ["touch", "gesture", "swipe"],
  },
  {
    id: "swipe-sensitivity",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_content_interaction",
    titleKey: "settings.swipe_sensitivity_label",
    descriptionKey: "settings.swipe_sensitivity_description",
    belowMediumOnly: true,
    keywords: ["touch", "gesture", "swipe"],
  },

  // Reading & Gestures: Gestures and folding
  {
    id: "swipe-left-action",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_gestures",
    titleKey: "settings.swipe_left_action_label",
    descriptionKey: "settings.swipe_left_action_description",
    keywords: ["swipe", "later", "read"],
  },
  {
    id: "desk-controls",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_gestures",
    titleKey: "settings.desk_controls_label",
    descriptionKey: "settings.desk_controls_description",
    keywords: ["catch up", "fold", "duo", "buttons"],
  },
  {
    id: "app-tour",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "settings.section_gestures",
    titleKey: "settings.app_tour_label",
    descriptionKey: "settings.app_tour_description",
    keywords: ["guide", "onboarding"],
  },

  // Offline & Data: Learning ("Your reading")
  {
    id: "learn-from-reading",
    tabKey: OFFLINE_DATA,
    tabLabelKey: "settings.offline_data",
    sectionKey: "settings.section_learning",
    titleKey: "settings.learn_from_reading_label",
    descriptionKey: "settings.learn_from_reading_description",
    keywords: ["signals", "personalization", "affinity"],
  },
  {
    id: "your-reading",
    tabKey: OFFLINE_DATA,
    tabLabelKey: "settings.offline_data",
    sectionKey: "settings.section_learning",
    titleKey: "settings.your_reading_label",
    descriptionKey: "settings.your_reading_description",
    keywords: ["affinity", "totals", "export"],
  },
  // Reading & Gestures: Mutes
  {
    id: "mutes-word",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "mutes.section_title",
    titleKey: "mutes.word_label",
    descriptionKey: "mutes.section_description",
    keywords: ["mute", "filter", "hide", "block", "phrase"],
  },
  {
    id: "mutes-active",
    tabKey: READING,
    tabLabelKey: "settings.reading",
    sectionKey: "mutes.section_title",
    titleKey: "mutes.active_title",
    descriptionKey: "mutes.permanent_note",
    keywords: ["unmute", "muted"],
  },
  // Offline & Data: Offline
  {
    id: "offline-articles",
    tabKey: OFFLINE_DATA,
    tabLabelKey: "settings.offline_data",
    sectionKey: "settings.section_offline",
    titleKey: "settings.offline_articles_label",
    descriptionKey: "settings.offline_articles_description",
    keywords: ["cache", "download", "pwa"],
  },
  // AI & Summaries: engine, model and summary preferences
  {
    id: "ai-summary-engine",
    tabKey: AI_SUMMARIES,
    tabLabelKey: "settings.ai_summaries",
    sectionKey: "article_intelligence.settings_section",
    titleKey: "article_intelligence.engine_label",
    descriptionKey: "article_intelligence.engine_description",
    keywords: ["ai", "summary", "shortcut", "litellm", "server"],
  },
  {
    id: "ai-model",
    tabKey: AI_SUMMARIES,
    tabLabelKey: "settings.ai_summaries",
    sectionKey: "article_intelligence.settings_section",
    titleKey: "article_intelligence.model_label",
    descriptionKey: "article_intelligence.model_description",
    keywords: ["ai", "llm", "summary", "model"],
  },
  {
    id: "ai-summary-length",
    tabKey: AI_SUMMARIES,
    tabLabelKey: "settings.ai_summaries",
    sectionKey: "article_intelligence.settings_section",
    titleKey: "article_intelligence.length_label",
    descriptionKey: "article_intelligence.length_description",
    keywords: ["ai", "summary", "short", "standard", "detailed"],
  },
  {
    id: "ai-summary-focus",
    tabKey: AI_SUMMARIES,
    tabLabelKey: "settings.ai_summaries",
    sectionKey: "article_intelligence.settings_section",
    titleKey: "article_intelligence.focus_label",
    descriptionKey: "article_intelligence.focus_description",
    keywords: ["ai", "summary", "focus"],
  },
  {
    id: "ai-summary-sections",
    tabKey: AI_SUMMARIES,
    tabLabelKey: "settings.ai_summaries",
    sectionKey: "article_intelligence.settings_section",
    titleKey: "article_intelligence.sections_label",
    descriptionKey: "article_intelligence.sections_description",
    keywords: ["ai", "summary", "structure", "facts"],
  },
  {
    id: "ai-summary-language",
    tabKey: AI_SUMMARIES,
    tabLabelKey: "settings.ai_summaries",
    sectionKey: "article_intelligence.settings_section",
    titleKey: "article_intelligence.language_label",
    descriptionKey: "article_intelligence.language_description",
    keywords: ["ai", "summary", "language", "portuguese", "english"],
  },
  // Offline & Data: Data actions
  {
    id: "clear-positions",
    tabKey: OFFLINE_DATA,
    tabLabelKey: "settings.offline_data",
    sectionKey: "settings.section_data",
    titleKey: "settings.clear_positions_label",
    keywords: ["reading positions", "reset", "continuity"],
  },
  {
    id: "remove-offline",
    tabKey: OFFLINE_DATA,
    tabLabelKey: "settings.offline_data",
    sectionKey: "settings.section_data",
    titleKey: "settings.offline_remove_label",
    keywords: ["offline", "delete", "cache"],
  },
  {
    id: "reset-learning",
    tabKey: OFFLINE_DATA,
    tabLabelKey: "settings.offline_data",
    sectionKey: "settings.section_data",
    titleKey: "settings.learn_from_reading_reset_label",
    keywords: ["learning", "signals", "reset"],
  },
  {
    id: "reset-all-settings",
    tabKey: OFFLINE_DATA,
    tabLabelKey: "settings.offline_data",
    sectionKey: "settings.section_data",
    titleKey: "sidebar.reset_settings",
    keywords: ["defaults", "reset"],
  },

  // Appearance: Theme and interface
  {
    id: "interface-language",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_theme_interface",
    titleKey: "appearance.language_label",
    descriptionKey: "appearance.language_description",
    keywords: ["language", "idioma", "interface", "english", "portuguese", "português", "pt-br"],
  },
  {
    id: "theme-mode",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_theme_interface",
    titleKey: "appearance.theme_mode_label",
    descriptionKey: "appearance.theme_mode_description",
    keywords: ["dark", "light", "system"],
  },
  {
    id: "theme-color",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_theme_interface",
    titleKey: "appearance.theme_color_label",
    descriptionKey: "appearance.theme_color_description",
    keywords: ["accent", "palette", "blue", "red", "green"],
  },
  {
    id: "compact-sidebar-groups",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_theme_interface",
    titleKey: "settings.compact_sidebar_groups_label",
    descriptionKey: "settings.compact_sidebar_groups_description",
    keywords: ["sidebar", "scroll", "groups"],
  },

  // Appearance: Navigation (bottom bar picker)
  {
    id: "bottom-bar-destinations",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_bottom_bar",
    titleKey: "appearance.bottom_bar_title",
    descriptionKey: "appearance.bottom_bar_description",
    keywords: [
      "bottom",
      "bar",
      "tabs",
      "destinations",
      "barra",
      "inferior",
      "navegação",
      "home",
      "today",
      "starred",
      "sources",
    ],
  },

  // Appearance: Navigation (list rail buttons)
  {
    id: "list-rail-buttons",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_bottom_bar",
    titleKey: "appearance.list_buttons_title",
    descriptionKey: "appearance.list_buttons_description",
    keywords: [
      "list",
      "buttons",
      "rail",
      "more",
      "wide",
      "lista",
      "botões",
      "trilho",
      "mais",
      "telas largas",
    ],
  },

  // Appearance: Article cards
  {
    id: "article-list-layout",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "settings.section_article_list",
    titleKey: "appearance.article_list_layout_label",
    descriptionKey: "appearance.article_list_layout_description",
    keywords: ["column", "list", "card", "editorial", "layout"],
  },
  {
    id: "cover-display-mode",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "settings.section_article_list",
    titleKey: "appearance.cover_display_mode_label",
    descriptionKey: "appearance.cover_display_mode_description",
    keywords: ["banner", "thumbnail", "image", "cover"],
  },
  {
    id: "show-feed-icon",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "settings.section_article_list",
    titleKey: "appearance.show_feed_icon_label",
    descriptionKey: "appearance.show_feed_icon_description",
    keywords: ["favicon", "source icon"],
  },
  {
    id: "show-detailed-relative-time",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "settings.section_article_list",
    titleKey: "appearance.show_detailed_relative_time_label",
    descriptionKey: "appearance.show_detailed_relative_time_description",
    keywords: ["date", "timestamp", "time"],
  },
  {
    id: "show-estimated-reading-time",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "settings.section_article_list",
    titleKey: "appearance.show_estimated_reading_time_label",
    descriptionKey: "appearance.show_estimated_reading_time_description",
    keywords: ["minutes", "duration"],
  },
  {
    id: "summary-lines",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "settings.section_article_list",
    titleKey: "appearance.summary_lines_label",
    descriptionKey: "appearance.summary_lines_description",
    keywords: ["excerpt", "preview", "lines"],
  },
  {
    id: "show-list-summary",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "settings.section_article_list",
    titleKey: "appearance.show_list_summary_label",
    descriptionKey: "appearance.show_list_summary_description",
    keywords: ["excerpt", "list"],
  },
  {
    id: "show-card-summary",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "settings.section_article_list",
    titleKey: "appearance.show_card_summary_label",
    descriptionKey: "appearance.show_card_summary_description",
    keywords: ["excerpt", "card"],
  },

  // Appearance: Article view
  {
    id: "immersive-reader",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_article_view",
    titleKey: "appearance.immersive_reader_label",
    descriptionKey: "appearance.immersive_reader_description",
    keywords: ["reader", "classic", "hero"],
  },
  {
    id: "wide-mode",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_article_view",
    titleKey: "appearance.wide_mode_label",
    descriptionKey: "appearance.wide_mode_description",
    keywords: ["fill", "bars", "blurred", "backdrop"],
  },
  {
    id: "reader-tour",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_article_view",
    titleKey: "appearance.reader_tour_label",
    descriptionKey: "appearance.reader_tour_description",
    keywords: ["coach", "guide"],
  },
  {
    id: "reader-theme",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_article_view",
    titleKey: "appearance.reader_theme_label",
    descriptionKey: "appearance.reader_theme_description",
    keywords: ["sepia", "black", "oled", "warm night", "dark"],
  },
  {
    id: "font-family",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_article_view",
    titleKey: "appearance.font_family_label",
    descriptionKey: "appearance.font_family_description",
    keywords: ["typography", "serif", "sans", "noto", "lxgw"],
  },
  {
    id: "font-size",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_article_view",
    titleKey: "appearance.font_size_label",
    descriptionKey: "appearance.font_size_description",
    keywords: ["text size", "zoom", "rem"],
  },
  {
    id: "reader-line-height",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_article_view",
    titleKey: "appearance.reader_line_height_label",
    descriptionKey: "appearance.reader_line_height_description",
    keywords: ["leading", "spacing"],
  },
  {
    id: "article-width",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_article_view",
    titleKey: "appearance.article_width_label",
    descriptionKey: "appearance.article_width_description",
    desktopOnly: true,
    keywords: ["measure", "column width", "ch"],
  },
  {
    id: "title-alignment",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_article_view",
    titleKey: "appearance.title_alignment_label",
    descriptionKey: "appearance.title_alignment_description",
    keywords: ["left", "center", "align"],
  },
  {
    id: "edge-to-edge-images",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_article_view",
    titleKey: "appearance.edge_to_edge_images_label",
    descriptionKey: "appearance.edge_to_edge_images_description",
    belowMediumOnly: true,
    keywords: ["bleed", "images"],
  },
  {
    id: "lightbox-animation",
    tabKey: APPEARANCE,
    tabLabelKey: "settings.appearance",
    sectionKey: "appearance.section_article_view",
    titleKey: "appearance.lightbox_animation_label",
    descriptionKey: "appearance.lightbox_animation_description",
    keywords: ["photos", "slider", "slide"],
  },

  // Sources / Feeds (desktop/medium)
  {
    id: "feed-health",
    tabKey: FEEDS,
    tabLabelKey: "settings.feeds",
    sectionKey: "settings.feeds",
    titleKey: "feed_table.health_title",
    descriptionKey: "feed_table.health_description",
    desktopOnly: true,
    keywords: ["feeds", "sources", "bulk", "error", "stale"],
  },

  // Categories
  {
    id: "categories-manage",
    tabKey: CATEGORIES,
    tabLabelKey: "settings.categories",
    sectionKey: "settings.categories",
    titleKey: "category_list.add_category",
    keywords: ["folder", "rename", "delete", "category"],
  },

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
    tabLabelKey: "settings.hotkeys",
    sectionKey: "settings.hotkeys",
    titleKey: `hotkeys.${action}`,
    desktopOnly: true,
    keywords: ["keyboard", "shortcut", "hotkey", action],
  })),

  // Discover
  {
    id: "discover-enabled",
    tabKey: DISCOVER,
    tabLabelKey: "settings.discover",
    sectionKey: "discover.settings_section",
    titleKey: "discover.enabled_label",
    descriptionKey: "discover.enabled_description",
    requiresDiscoverBuild: true,
    keywords: ["headlines", "news", "explore"],
  },
  {
    id: "discover-regions",
    tabKey: DISCOVER,
    tabLabelKey: "settings.discover",
    sectionKey: "discover.settings_section",
    titleKey: "discover.regions_label",
    descriptionKey: "discover.regions_description",
    requiresDiscoverBuild: true,
    keywords: ["brazil", "world", "region"],
  },
  {
    id: "discover-editions",
    tabKey: DISCOVER,
    tabLabelKey: "settings.discover",
    sectionKey: "discover.settings_section",
    titleKey: "discover.editions_label",
    descriptionKey: "discover.editions_description",
    requiresDiscoverBuild: true,
    keywords: ["country", "edition", "world"],
  },
  {
    id: "discover-topics",
    tabKey: DISCOVER,
    tabLabelKey: "settings.discover",
    sectionKey: "discover.settings_section",
    titleKey: "discover.topics_label",
    descriptionKey: "discover.topics_description",
    requiresDiscoverBuild: true,
    keywords: ["chips", "sections", "topics"],
  },
  {
    id: "discover-auto-refresh",
    tabKey: DISCOVER,
    tabLabelKey: "settings.discover",
    sectionKey: "discover.settings_section",
    titleKey: "discover.auto_refresh_label",
    descriptionKey: "discover.auto_refresh_description",
    requiresDiscoverBuild: true,
    keywords: ["interval", "reload", "timer"],
  },
  {
    id: "discover-blocked",
    tabKey: DISCOVER,
    tabLabelKey: "settings.discover",
    sectionKey: "discover.settings_section",
    titleKey: "discover.blocked_label",
    descriptionKey: "discover.blocked_description",
    requiresDiscoverBuild: true,
    keywords: ["unblock", "blocked sources"],
  },
])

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
 * @returns {Array<{ id: string, tabKey: string, tabLabel: string, sectionTitle: string, title: string, description: string }>}
 */
export const searchSettingsCatalog = ({
  query,
  polyglot,
  isBelowMedium,
  discoverBuild,
  aiSummariesAvailable,
}) => {
  const tokens = tokenize(query)
  if (tokens.length === 0 || !polyglot) {
    return []
  }

  // Entries of a hidden tab (e.g. the ai-* entries when AI & Summaries is unavailable) never match.
  const visibleTabKeys = new Set(
    getVisibleSettingsTabs(isBelowMedium, discoverBuild, aiSummariesAvailable).map(
      ({ key }) => key,
    ),
  )

  const scored = []
  for (const item of SETTINGS_SEARCH_CATALOG) {
    if (!visibleTabKeys.has(item.tabKey)) {
      continue
    }
    if (item.desktopOnly && isBelowMedium) {
      continue
    }
    if (item.belowMediumOnly && !isBelowMedium) {
      continue
    }

    const title = polyglot.t(item.titleKey)
    const description = item.descriptionKey ? polyglot.t(item.descriptionKey) : ""
    const sectionTitle = polyglot.t(item.sectionKey)
    const tabLabel = polyglot.t(item.tabLabelKey)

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
    : target.querySelector?.(FOCUSABLE_CONTROL_SELECTOR)

  if (focusable) {
    focusable.focus({ preventScroll: true })
  } else {
    target.setAttribute("tabindex", "-1")
    target.focus({ preventScroll: true })
  }
  return true
}
