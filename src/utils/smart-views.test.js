import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

import dayjs from "dayjs"
import Polyglot from "node-polyglot"

import {
  canOpenSmartView,
  describeSmartView,
  getSmartViewAppliedPreferences,
  getSmartViewChips,
  getSmartViewRestoredStatus,
  getSmartViews,
  hasSmartViewPreferencesChanged,
  isSmartViewSessionStale,
  moveSmartView,
  normalizeSmartViewDate,
  resolveSmartViewName,
  sanitizeSmartView,
  sanitizeSmartViewStorage,
  setSmartViews,
  smartViewPath,
  smartViewRestorationState,
  suggestSmartViewName,
} from "./smart-views.js" // eslint-disable-line import/extensions -- Node ESM tests require the explicit extension.

const polyglot = new Polyglot({
  locale: "en-US",
  phrases: JSON.parse(readFileSync(new URL("../locales/en-US.json", import.meta.url), "utf8")),
})
const t = (key, params) => polyglot.t(key, params)

const base = {
  id: "one",
  name: "Reading",
  query: '"red apple" OR banana -rotten',
  source: "feed",
  sourceId: 7,
  filterDate: "2026-11-20",
  showStatus: "unread",
  orderBy: "published_at",
  orderDirection: "desc",
}
test("preserves manual query syntax and supported search scope and sorting", () => {
  assert.deepEqual(sanitizeSmartView(base), base)
  assert.equal(smartViewPath(base), "/feed/7")
  assert.equal(sanitizeSmartView({ ...base, sourceId: -1 }), null)
  assert.equal(sanitizeSmartView({ ...base, source: "home" }), null)
})
test("accounts remain isolated through save, reorder and reset", () => {
  let data = sanitizeSmartViewStorage(null)
  data = setSmartViews(data, "account-a", [base, { ...base, id: "two" }])
  data = setSmartViews(data, "account-b", [{ ...base, id: "other" }])
  data = setSmartViews(
    data,
    "account-a",
    moveSmartView(getSmartViews(data, "account-a"), "two", -1),
  )
  assert.deepEqual(
    getSmartViews(data, "account-a").map((v) => v.id),
    ["two", "one"],
  )
  data = setSmartViews(data, "account-a", [])
  assert.equal(getSmartViews(data, "account-b")[0].id, "other")
  assert.deepEqual(getSmartViews(data, ""), [])
})
test("unavailable and deleted sources do not open", () => {
  assert.equal(canOpenSmartView(base, [], []), false)
  assert.equal(canOpenSmartView(base, [{ id: 7 }], []), true)
  assert.equal(canOpenSmartView({ ...base, source: "category" }, [], [{ id: 7 }]), true)
})
test("malformed storage and duplicates do not become views", () => {
  const data = sanitizeSmartViewStorage({
    version: 1,
    accounts: [
      { key: "a", views: [base, base, { ...base, id: "empty", query: "", filterDate: null }] },
    ],
  })
  assert.equal(getSmartViews(data, "a").length, 1)
  assert.deepEqual(sanitizeSmartViewStorage({ version: 2 }), { version: 1, accounts: [] })
})

test("restoration is bound to identity, session and destination lifecycle", () => {
  const pending = {
    key: "account-a",
    sessionRevision: 4,
    originPath: "/all",
    targetPath: "/feed/7",
    view: base,
  }
  assert.equal(smartViewRestorationState(pending, "account-a", 4, "/all", "all", null), "wait")
  assert.equal(
    smartViewRestorationState(pending, "account-a", 4, "/feed/7", "feed", "7"),
    "restore",
  )
  assert.equal(smartViewRestorationState(pending, "account-b", 4, "/feed/7", "feed", 7), "cancel")
  assert.equal(smartViewRestorationState(pending, "account-a", 5, "/feed/7", "feed", 7), "cancel")
  assert.equal(
    smartViewRestorationState(pending, "account-a", 4, "/starred", "starred", null),
    "cancel",
  )
})

test("restore normalizes starred only where destination controls do", () => {
  assert.equal(getSmartViewRestoredStatus({ ...base, source: "all", showStatus: "starred" }), "all")
  assert.equal(
    getSmartViewRestoredStatus({ ...base, source: "today", showStatus: "starred" }),
    "all",
  )
  assert.equal(
    getSmartViewRestoredStatus({ ...base, source: "starred", showStatus: "starred" }),
    "all",
  )
  assert.equal(
    getSmartViewRestoredStatus({ ...base, source: "feed", showStatus: "starred" }),
    "starred",
  )
  assert.equal(
    getSmartViewRestoredStatus({ ...base, source: "category", showStatus: "starred" }),
    "starred",
  )
})

test("date picker Today and calendar values retain the local calendar date", () => {
  const today = dayjs("2026-11-20T00:00:00")
  assert.equal(normalizeSmartViewDate(today), "2026-11-20")
  assert.equal(normalizeSmartViewDate("2026-11-19"), "2026-11-19")
  assert.equal(
    sanitizeSmartView({ ...base, filterDate: normalizeSmartViewDate(today) }).filterDate,
    "2026-11-20",
  )
  assert.equal(
    sanitizeSmartView({ ...base, filterDate: normalizeSmartViewDate(dayjs("invalid")) }),
    null,
  )
})

test("descriptions reflect the effective predicates of source adapters", () => {
  const view = { ...base, filterDate: null, showStatus: "starred" }
  assert.equal(
    describeSmartView({ ...view, source: "all", sourceId: null }, null, t),
    "all; all statuses; published_at desc",
  )
  assert.equal(
    describeSmartView({ ...view, source: "today", sourceId: null }, null, t),
    "today; all statuses; published_at desc",
  )
  assert.equal(
    describeSmartView({ ...view, source: "starred", sourceId: null }, null, t),
    "starred; saved; changed_at desc",
  )
  assert.equal(
    describeSmartView(
      { ...view, source: "starred", sourceId: null, showStatus: "unread" },
      null,
      t,
    ),
    "starred; unread saved; changed_at desc",
  )
  assert.equal(
    describeSmartView({ ...view, source: "history", sourceId: null }, null, t),
    "history; read; changed_at desc",
  )
  assert.equal(describeSmartView(view, null, t), "feed 7; saved; published_at desc")
})

test("chips make source, status, date, query and sort explicit", () => {
  const labels = getSmartViewChips(base, "Technology", t).map((chip) => chip.label)
  assert.deepEqual(labels, [
    "Technology",
    "Unread",
    "Date 2026-11-20",
    `\u201C${base.query}\u201D`,
    "Newest first \u00B7 published",
  ])
  const history = getSmartViewChips({ ...base, source: "history", sourceId: null }, null, t).map(
    (chip) => chip.label,
  )
  assert.equal(history[0], "History")
  assert.equal(history[1], "Read")
})

test("labels come from the supplied translate function, so the helpers stay pure", () => {
  const keys = getSmartViewChips(base, "Technology", (key) => key).map((chip) => chip.label)
  assert.deepEqual(keys.slice(0, 3), [
    "Technology",
    "smart_views.status_unread",
    "smart_views.chip_date",
  ])
  for (const label of getSmartViewChips({ ...base, source: "all", sourceId: null }, null, t)) {
    assert.doesNotMatch(label.label, /^smart_views\./u)
  }
})

test("suggested names are readable, bounded and unique", () => {
  const view = { ...base, query: "climate", filterDate: null }
  assert.equal(
    suggestSmartViewName(view, "Technology", [], t),
    "Unread \u00B7 Technology \u00B7 \u201Cclimate\u201D",
  )
  assert.equal(
    suggestSmartViewName(
      { ...view, showStatus: "all", source: "all", sourceId: null },
      null,
      [],
      t,
    ),
    "All articles \u00B7 \u201Cclimate\u201D",
  )
  const long = suggestSmartViewName({ ...view, query: "word ".repeat(80) }, "Technology", [], t)
  assert.ok(long.length <= 60)
  assert.ok(long.endsWith("\u201D"))
  const taken = suggestSmartViewName(view, "Technology", [], t)
  assert.equal(suggestSmartViewName(view, "Technology", [taken.toUpperCase()], t), `${taken} (2)`)
})

test("user-provided names stay unchanged unless they duplicate another view", () => {
  const view = { ...base, query: "climate", filterDate: null }
  assert.deepEqual(resolveSmartViewName("  My reading ", view, "Technology", ["Other"], t), {
    name: "My reading",
    generated: false,
  })
  assert.equal(resolveSmartViewName("", view, "Technology", [], t).generated, true)
  const duplicate = resolveSmartViewName("my READING", view, "Technology", ["My reading"], t)
  assert.equal(duplicate.generated, true)
  assert.match(duplicate.name, /Technology/u)
})

test("a range is stored by name, so the view moves with the calendar", () => {
  for (const [range, label] of [
    ["today", "Today"],
    ["7d", "Last 7 days"],
  ]) {
    const view = sanitizeSmartView({ ...base, filterDate: normalizeSmartViewDate(range) })
    assert.equal(view.filterDate, range)
    assert.equal(
      getSmartViewChips(view, "Technology", t).find((chip) => chip.id === "date").label,
      label,
    )
    assert.match(describeSmartView(view, "Technology", t), new RegExp(`; ${label}$`, "u"))
  }
  assert.equal(sanitizeSmartView({ ...base, filterDate: "9d" }), null)
})

test("a view needs a search or a date, not both", () => {
  const dateOnly = sanitizeSmartView({ ...base, query: "", filterDate: "7d" })
  assert.equal(dateOnly.query, "")
  assert.deepEqual(
    getSmartViewChips(dateOnly, "Technology", t).map((chip) => chip.id),
    ["source", "status", "date", "sort"],
  )
  assert.equal(
    suggestSmartViewName(dateOnly, "Technology", [], t),
    "Unread \u00B7 Technology \u00B7 Last 7 days",
  )
  assert.equal(sanitizeSmartView({ ...base, query: "  ", filterDate: null }), null)
  // Today has no date filter of its own, so there a view still needs a search.
  const today = { ...base, source: "today", sourceId: null, query: "" }
  assert.equal(sanitizeSmartView({ ...today, filterDate: "7d" }), null)
  assert.equal(sanitizeSmartView({ ...today, filterDate: null }), null)
})

test("a view session ends when the list or the preferences stop matching it", () => {
  const active = { key: "a", sessionRevision: 1, view: base }
  const content = {
    infoFrom: "feed",
    infoId: 7,
    filterString: base.query,
    filterDate: base.filterDate,
  }
  const context = { active, content, stored: base, key: "a", sessionRevision: 1 }
  assert.equal(isSmartViewSessionStale(context), false)
  assert.equal(isSmartViewSessionStale({ ...context, content: { ...content, infoId: 8 } }), true)
  assert.equal(
    isSmartViewSessionStale({ ...context, content: { ...content, filterString: "x" } }),
    true,
  )
  assert.equal(isSmartViewSessionStale({ ...context, stored: undefined }), true)
  assert.equal(isSmartViewSessionStale({ ...context, key: "b" }), true)
  assert.equal(isSmartViewSessionStale({ ...context, sessionRevision: 2 }), true)
  assert.equal(hasSmartViewPreferencesChanged(base, getSmartViewAppliedPreferences(base)), false)
  assert.equal(
    hasSmartViewPreferencesChanged(base, {
      ...getSmartViewAppliedPreferences(base),
      orderDirection: "asc",
    }),
    true,
  )
})
