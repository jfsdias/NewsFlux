// Canonical form of an entry URL, used by feed triage to spot the same article republished with
// tracking parameters or an AMP variant (L1). Pure and local; nothing leaves the device.

// Query parameters that never change which article a URL points to.
const TRACKING_PARAM = /^(utm_.+|fbclid|gclid|ref|amp)$/i
// outputType=amp marks the AMP variant of the same article; other outputType values are kept.
const AMP_OUTPUT_TYPE = /^amp$/i

/**
 * The canonical URL: lowercase host without `www.`, no fragment, tracking parameters and
 * `outputType=amp` removed, remaining parameters sorted, `/amp/` path segments and the trailing
 * slash removed. Returns null when the URL is missing or not an http(s) URL.
 */
// eslint-disable-next-line import/prefer-default-export -- the named export is the module API (the release/knip gates track it)
export const canonicalUrl = (value) => {
  if (typeof value !== "string" || !value.trim()) {
    return null
  }
  let url
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return null
  }

  const host = url.hostname.toLowerCase().replace(/^www\./u, "")
  const segments = url.pathname.split("/").filter((segment) => segment.toLowerCase() !== "amp")
  let pathname = segments.join("/")
  if (pathname.length > 1 && pathname.endsWith("/")) {
    pathname = pathname.slice(0, -1)
  }
  if (pathname === "") {
    pathname = "/"
  }

  const params = [...url.searchParams.entries()]
    .filter(([name]) => !TRACKING_PARAM.test(name))
    .filter(
      ([name, paramValue]) =>
        !(name.toLowerCase() === "outputtype" && AMP_OUTPUT_TYPE.test(paramValue)),
    )
    .toSorted(
      ([nameA, valueA], [nameB, valueB]) =>
        nameA.localeCompare(nameB) || valueA.localeCompare(valueB),
    )
  const search = params.length > 0 ? `?${new URLSearchParams(params).toString()}` : ""

  return `${url.protocol}//${host}${pathname}${search}`
}
