import { createContext } from "react"

/**
 * @typedef {Object} AppDataActions
 * @property {(options?: { includeEntrySummary?: boolean, force?: boolean }) => Promise<{ error?: string | null }>} refreshCounts
 * @property {(options?: { force?: boolean }) => Promise<void>} refreshFeedData
 * @property {(options?: { force?: boolean }) => Promise<unknown>} refreshIdentity
 */

/** @type {import("react").Context<AppDataActions | null>} */
export default createContext(/** @type {AppDataActions | null} */ (null))
