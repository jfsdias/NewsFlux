export default function sharedUrl(params) {
  for (const field of ["url", "text", "title"]) {
    const value = params.get(field) || ""
    for (const [match] of value.matchAll(/\bhttps?:\/\/[^\s<>"“”]+/gi)) {
      let candidate = match.replace(/[.,!?;:]+$/, "")
      const opens = candidate.split("(").length
      let closes = candidate.split(")").length
      while (candidate.endsWith(")") && closes > opens) {
        candidate = candidate.slice(0, -1).replace(/[.,!?;:]+$/, "")
        closes -= 1
      }
      if (candidate.length > 2048) {
        continue
      }
      try {
        const address = new URL(candidate)
        if (!address.username && !address.password) {
          return candidate
        }
      } catch {
        // Keep looking for a valid link in this field.
      }
    }
  }
  return ""
}
