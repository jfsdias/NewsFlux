// Shapes that many files share, for `pnpm types:check`. Types only: nothing here runs, and code
// reaches them from JSDoc, as in `@type {import("@/app-types").Entry}`. A field that the code
// reads and is missing here belongs here; `any` does not.
import type { FetchOptions, FetchResponse } from "ofetch"
import type { RefObject } from "react"

export interface Category {
  id: number
  title: string
  hide_globally?: boolean
  /** Added by dataState. */
  feedCount?: number
  /** Added by dataState. */
  unreadCount?: number
}

export interface Feed {
  id: number
  title: string
  site_url: string
  feed_url: string
  category: Category
  blocklist_rules?: string
  checked_at?: string
  crawler?: boolean
  disabled?: boolean
  hide_globally?: boolean
  icon?: { feed_id: number; icon_id: number } | null
  keeplist_rules?: string
  parsing_error_count?: number
  parsing_error_message?: string
  /** Added by dataState. */
  unreadCount?: number
}

export interface Enclosure {
  id?: number
  url: string
  mime_type: string
  size?: number
  media_progression?: number
}

export interface Heading {
  id: string
  level: number
  text: string
}

/** A Miniflux entry, with what the app adds when it prepares the entry for the screen. */
export interface Entry {
  id: number
  feed_id: number
  feed: Feed
  title: string
  url: string
  status: "read" | "unread" | "removed"
  starred: boolean
  content: string
  published_at: string
  author?: string
  changed_at?: string
  comments_url?: string
  created_at?: string
  enclosures?: Enclosure[] | null
  hash?: string
  reading_time?: number
  user_id?: number
  attachments?: { items: any[]; primaryMedia: any }
  coverCandidates?: any[]
  coverCardCandidates?: any[]
  coverHeight?: number | null
  coverPicture?: any
  coverSource?: string | null
  coverWidth?: number | null
  headings?: Heading[]
  previewText?: string
}

export interface User {
  id: number
  username: string
  is_admin?: boolean
  /** Set by utils/verified-server.js when this device remembered the session. */
  isRemembered?: boolean
}

/** The loaded phrases (node-polyglot has no types of its own). */
export interface Polyglot {
  t(key: string, options?: number | Record<string, unknown>): string
  has(key: string): boolean
  locale(): string
}

export type DataResource = "catalog" | "counts" | "identity" | "serverInfo"

export interface ResourceLoadState {
  hasSnapshot: boolean
  snapshotRevision: number
  activity: string
  error: unknown
}

export interface DataState {
  sessionRevision: number
  unreadInfo: Record<string, number>
  unreadStarredCount: number
  unreadTodayCount: number
  starredCount: number
  historyCount: number
  /** The counts above that the server has answered; the others are still their starting zero. */
  knownCounts: Record<string, true>
  feedsData: Feed[]
  categoriesData: Category[]
  currentUser: User | null
  version: string
  verifiedAuthSessionKey: string
  hasIntegrations: boolean
  loadState: Record<DataResource, ResourceLoadState>
  resourceRevisions: Record<DataResource, number>
}

export interface ContentState {
  activeContent: Entry | null
  articleListError: boolean
  articleListErrorCategory: string | null
  hasSkipped: boolean
  articleListRevision: number
  articleListSnapshotIdentity: string | null
  articleListSnapshotRevision: number
  articleListUpdatedAt: number | null
  entries: Entry[]
  filterDate: string | null
  filterString: string
  searchStatus: string | null
  listDay: string | null
  homePaginationBoundary: { cursor: any; requestKey?: string; [key: string]: unknown } | null
  isHomeSnapshotOffline: boolean
  infoFrom: string
  infoId: string | number | null
  isArticleListReady: boolean
  isArticleLoading: boolean
  isOriginalContentFetched: boolean
  isFetchedContentSaved: boolean
  storedContent: string | null
  originalContentRequestTokens: Record<string, unknown>
  temporalPaginationState: {
    canonicalEntries: Entry[]
    sortProperty?: string
    [key: string]: unknown
  } | null
  loadMoreError: boolean
  loadMoreVisible: boolean
  total: number
}

type RequestOptions = FetchOptions<"json">

/** The one client of the Miniflux API (src/apis/ofetch.js). */
export interface ApiClient {
  <T = any>(url: string, options?: RequestOptions): Promise<T>
  raw<T = any>(url: string, options?: RequestOptions): Promise<FetchResponse<T>>
  get<T = any>(url: string, options?: RequestOptions): Promise<T>
  post<T = any>(url: string, body?: RequestOptions["body"], options?: RequestOptions): Promise<T>
  put<T = any>(url: string, body?: RequestOptions["body"], options?: RequestOptions): Promise<T>
}

export interface DesktopSidebar {
  collapseButtonRef: RefObject<HTMLButtonElement | null>
  collapseDesktopSidebar: () => void
  expandDesktopSidebar: () => void
  detailCloseButtonRef: RefObject<HTMLButtonElement | null>
  isDesktopSidebarCollapsed: boolean
  reopenButtonRef: RefObject<HTMLButtonElement | null>
}

export interface ReaderCommands {
  canNavigateNext: boolean
  canNavigatePrevious: boolean
  exitDetailView: (options?: unknown) => void
  isResolving: boolean
  navigateToNextArticle: () => void
  navigateToPreviousArticle: () => void
  nextEntry: Entry | null
  previousEntry: Entry | null
}
