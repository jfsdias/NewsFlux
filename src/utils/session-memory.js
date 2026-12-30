// What the next opening starts from: the server's version when it was last verified, and which of
// its accounts signed in. Kept beside the sign-in, whose address and user name it repeats (never
// its key), and erased with it.
const KEY = "nf-session-memory-v1"

const isUser = (user) =>
  Number.isSafeInteger(user?.id) && user.id > 0 && typeof user.username === "string"

const readKept = () => {
  try {
    return JSON.parse(globalThis.localStorage.getItem(KEY) ?? "null")
  } catch {
    // Disabled storage, or something else was written there.
    return null
  }
}

/**
 * @typedef {{ id: number, username: string }} RememberedUser
 */

/**
 * `{ version, user }` of this server and user name; either is null when it is not known.
 *
 * @returns {{ version: string | null, user: RememberedUser | null }}
 */
export const recallSession = ({ server, username }) => {
  const kept = readKept()
  if (!kept || kept.server !== server || kept.username !== username) {
    return { version: null, user: null }
  }
  return {
    version: typeof kept.version === "string" && kept.version ? kept.version : null,
    user: isUser(kept.user) ? { id: kept.user.id, username: kept.user.username } : null,
  }
}

/**
 * Keeps the `version`, the `user` or both; what is not given stays as it was.
 *
 * @param {{ server: string, username: string }} auth
 * @param {{ version?: string, user?: RememberedUser }} news
 */
export const rememberSession = ({ server, username }, { version, user }) => {
  const kept = recallSession({ server, username })
  const next = {
    server,
    username,
    version: version ?? kept.version,
    // Only these two, of all that the server says about the account.
    user: user ? { id: user.id, username: user.username } : kept.user,
  }
  try {
    globalThis.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Disabled or full storage: the next opening asks the server first, as the first one does.
  }
}

export const forgetSession = () => {
  try {
    globalThis.localStorage.removeItem(KEY)
  } catch {
    // Disabled storage kept nothing.
  }
}
