/**
 * Pure helpers for the types baseline gate.
 *
 * `types-baseline.json` records the source files that still have type errors; every file NOT on
 * the list must type-check cleanly, and a listed file that no longer errors (or no longer exists)
 * is STALE and fails until it is removed — so the list can only shrink. `--update` rewrites the
 * list from a fresh run and refuses to ADD a file that was not already listed; `--accept-new`
 * allows that explicitly, so growing the list is always a deliberate act.
 */

const ERROR_LINE = /^(?<file>.+)\(\d+,\d+\): error TS\d+/

// A diagnostic without a file is about the configuration: the files were not really checked.
const CONFIG_ERROR_LINE = /^error TS\d+: .+/m

const sortedUnique = (values) => [...new Set(values)].toSorted()

const isPathList = (value) =>
  Array.isArray(value) &&
  value.every((entry) => typeof entry === "string" && entry.trim() !== "") &&
  new Set(value).size === value.length &&
  value.every((entry, index) => index === 0 || value[index - 1] < entry)

/**
 * The sorted file paths that have at least one error in a `tsc --pretty false` output. Lines that
 * are not error diagnostics are ignored, so a crash banner or a summary line cannot sneak in; an
 * error of the configuration itself throws, so that a run that checked nothing never counts.
 *
 * @param {string} output
 * @returns {string[]}
 */
export const parseTscErrors = (output) => {
  if (typeof output !== "string") {
    throw new TypeError("tsc output must be a string")
  }
  const configError = CONFIG_ERROR_LINE.exec(output)
  if (configError) {
    throw new Error(`tsc could not check the files: ${configError[0]}`)
  }
  const files = new Set()
  for (const line of output.split("\n")) {
    const match = ERROR_LINE.exec(line.trim())
    if (match) {
      files.add(match.groups.file)
    }
  }
  return sortedUnique([...files])
}

/**
 * Compares a fresh run against the baseline. `exists` says whether a path is still in the tree; a
 * listed file that is gone counts as STALE, exactly like one that now checks cleanly.
 *
 * @param {string[]} filesWithErrors sorted paths with errors in the fresh run
 * @param {string[]} baseline the recorded list (sorted, unique paths)
 * @param {(file: string) => boolean} [exists]
 */
export const compareToBaseline = (filesWithErrors, baseline, exists = () => true) => {
  if (!isPathList(baseline)) {
    throw new TypeError("baseline must be a sorted list of unique non-empty file paths")
  }
  if (!isPathList(filesWithErrors)) {
    throw new TypeError("files with errors must be a sorted list of unique non-empty paths")
  }
  const accepted = new Set(baseline)
  const current = new Set(filesWithErrors)
  const added = filesWithErrors.filter((file) => !accepted.has(file))
  const stale = baseline.filter((file) => !current.has(file) || !exists(file))

  return {
    ok: added.length === 0 && stale.length === 0,
    added,
    stale,
  }
}

/**
 * The list a `--update`/`--accept-new` run would write: exactly the files that still error. Without
 * `acceptNew`, files that were not on the old list make the update refuse (they must be fixed or
 * accepted deliberately with `--accept-new`).
 *
 * @param {string[]} filesWithErrors sorted paths with errors in the fresh run
 * @param {string[]} baseline the recorded list
 * @param {{ acceptNew?: boolean }} [options]
 */
export const planBaselineUpdate = (filesWithErrors, baseline, { acceptNew = false } = {}) => {
  if (!isPathList(baseline)) {
    throw new TypeError("baseline must be a sorted list of unique non-empty file paths")
  }
  if (!isPathList(filesWithErrors)) {
    throw new TypeError("files with errors must be a sorted list of unique non-empty paths")
  }
  const accepted = new Set(baseline)
  const refused = filesWithErrors.filter((file) => !accepted.has(file))
  if (refused.length > 0 && !acceptNew) {
    return { ok: false, refused, list: null }
  }
  return { ok: true, refused: [], list: sortedUnique(filesWithErrors) }
}
