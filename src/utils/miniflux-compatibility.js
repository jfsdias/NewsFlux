import { ofetch } from "ofetch"

import { isUnansweredFetch } from "@/utils/safe-request-error"
import compareVersions from "@/utils/version"

export const MINIMUM_MINIFLUX_VERSION = "2.3.2"

const MINIFLUX_RELEASE_VERSION_PATTERN = /^\d+\.\d+\.\d+$/
const MINIFLUX_DEVELOPMENT_VERSION_PATTERN = /^(\d+\.\d+)\.x-dev$/
const MINIMUM_MINIFLUX_MAJOR_MINOR_VERSION = MINIMUM_MINIFLUX_VERSION.split(".")
  .slice(0, 2)
  .join(".")

/**
 * @param {Object} auth
 * @returns {Record<string, string>}
 */
const getAuthHeaders = ({ token, username, password }) =>
  token ? { "X-Auth-Token": token } : { Authorization: `Basic ${btoa(`${username}:${password}`)}` }

export const createCompatibilityRequestError = (error) => {
  const requestError = /** @type {Error & { status?: number, networkUnavailable?: boolean }} */ (
    new Error("Compatibility request failed")
  )
  requestError.name = "MinifluxCompatibilityError"
  requestError.status = error?.response?.status ?? error?.status
  if (isUnansweredFetch(error)) {
    requestError.networkUnavailable = true
  }
  return requestError
}

/**
 * @param {Object} auth
 * @param {{ signal?: AbortSignal }} [options]
 */
export const checkMinifluxCompatibility = async (auth, { signal } = {}) => {
  let response

  try {
    response = await ofetch("v1/version", {
      baseURL: auth.server,
      headers: getAuthHeaders(auth),
      redirect: "error",
      signal,
    })
  } catch (error) {
    throw createCompatibilityRequestError(error)
  }

  const version = typeof response?.version === "string" ? response.version : ""

  const developmentMajorMinorVersion = MINIFLUX_DEVELOPMENT_VERSION_PATTERN.exec(version)?.[1]

  if (!MINIFLUX_RELEASE_VERSION_PATTERN.test(version) && !developmentMajorMinorVersion) {
    return {
      minimumVersion: MINIMUM_MINIFLUX_VERSION,
      status: "unverifiable",
      version,
    }
  }

  const comparisonVersion = developmentMajorMinorVersion ?? version
  const minimumComparisonVersion = developmentMajorMinorVersion
    ? MINIMUM_MINIFLUX_MAJOR_MINOR_VERSION
    : MINIMUM_MINIFLUX_VERSION
  const isSupported = compareVersions(comparisonVersion, minimumComparisonVersion) >= 0

  return {
    minimumVersion: MINIMUM_MINIFLUX_VERSION,
    status: isSupported ? "supported" : "unsupported",
    version,
  }
}
