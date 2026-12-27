// Tells what in a feed is not news: paid stories, lottery results, shop offers, pages written to be
// found by a search and titles that hold back their subject. Each answer names its kind and why, in the words the reader sees in the
// app. Pure and on the device: it reads the story's address, title, labels and text, asks no server
// and knows nothing of the reader. It never changes a story: the lists decide what to do with it.

import {
  AUTHORS,
  CLICKBAIT_TITLE,
  DEAL_TITLE,
  DEAL_TITLE_WEAK,
  ECONOMY,
  EVENT,
  GUIDE_TITLE,
  HARD_EVENT,
  LOTTERY_COMMON,
  LOTTERY_CONTEXT,
  LOTTERY_DRAW,
  LOTTERY_GAME,
  NOT_NEWS_KINDS,
  PRICE,
  SECTIONS,
  SERVICE,
  SHOP_LINKS,
  SHOP_NAME,
  SPONSORED_TEXT,
  TAGS,
} from "./rules.js" // eslint-disable-line import/extensions

// Enough of the text for a disclosure at either end and the first shop links.
const TEXT_EDGE_CHARS = 1500
const MAX_REASON_CHARS = 48

export const fold = (text) =>
  String(text ?? "")
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/[’‘]/gu, "'")
    .replaceAll(/\s+/gu, " ")
    .trim()

const kindBySection = new Map(
  Object.entries(SECTIONS).flatMap(([kind, names]) => names.map((name) => [name, kind])),
)
const kindByTag = new Map(
  Object.entries(TAGS).flatMap(([kind, names]) => names.map((name) => [name, kind])),
)

// The folders of an address, without the story's own name. Some feeds wrap the real address in a
// redirect (".../redir/online/*https://site/section/story").
const foldersOf = (url) => {
  const text = String(url ?? "")
  const inner = text.lastIndexOf("*http")
  let parsed
  try {
    parsed = new URL(inner === -1 ? text : text.slice(inner + 1))
  } catch {
    return []
  }
  const parts = parsed.pathname.split("/").filter(Boolean)
  return parts.slice(0, -1).map((part) => fold(part))
}

const plain = (html) =>
  fold(
    String(html ?? "")
      .replaceAll(/<[^>]*>/gu, " ")
      .replaceAll(/&(?:nbsp|#160);/gu, " "),
  )

const edges = (content) => {
  const text = String(content ?? "")
  return text.length <= TEXT_EDGE_CHARS * 2
    ? text
    : `${text.slice(0, TEXT_EDGE_CHARS)} ${text.slice(-TEXT_EDGE_CHARS)}`
}

const shopLink = (content) => {
  for (const [, host] of String(content ?? "").matchAll(
    /href=["']https?:\/\/(?:www\.)?([^"'/?#]+)/giu,
  )) {
    if (SHOP_LINKS.test(host.toLowerCase())) {
      return host.toLowerCase()
    }
  }
  return null
}

const firstMatch = (text, patterns) => {
  for (const pattern of patterns) {
    const match = pattern.exec(text)
    if (match) {
      return match[0].replaceAll(/^[\s:?!–-]+|[\s:]+$/gu, "").slice(0, MAX_REASON_CHARS)
    }
  }
  return null
}

const lotteryTitle = (title) => {
  const isDraw = LOTTERY_DRAW.test(title)
  if (HARD_EVENT.test(title) && !isDraw) {
    return null
  }
  const game = LOTTERY_GAME.exec(title)
  if (game && (LOTTERY_CONTEXT.test(title) || !EVENT.test(title))) {
    return game[0]
  }
  const common = LOTTERY_COMMON.exec(title)
  return common && isDraw ? common[0] : null
}

// The offer in a title and where its links lead. Prices that move on their own are never one.
const offerReasons = (title, content) => {
  if (ECONOMY.test(title) || SERVICE.test(title)) {
    return []
  }
  const reasons = []
  const hasPrice = PRICE.test(title)
  const strong = firstMatch(title, DEAL_TITLE)
  const weak = strong ? null : firstMatch(title, [DEAL_TITLE_WEAK])
  const host = hasPrice || weak ? shopLink(content) : null
  if (strong) {
    reasons.push({ code: "title", value: strong })
  } else if (weak && (hasPrice || host || SHOP_NAME.test(title))) {
    reasons.push({ code: "title", value: weak })
  }
  if (host) {
    reasons.push({ code: "links", value: host })
  }
  return reasons
}

/**
 * What the story is instead of news, or null when it is news:
 * `{ kind, reasons: [{ code: "section" | "tag" | "author" | "text" | "title" | "links", value }] }`.
 * `kind` is one of NOT_NEWS_KINDS. A paid section or label settles it. For the others, a title that
 * tells an event keeps the story as news even inside a section of offers or lotteries.
 */
export const detectNotNews = (entry) => {
  const title = fold(entry?.title)
  if (!title) {
    return null
  }
  const found = new Map()
  const add = (kind, code, value) => {
    if (!found.has(kind)) {
      found.set(kind, [])
    }
    found.get(kind).push({ code, value })
  }
  for (const folder of foldersOf(entry.url)) {
    const kind = kindBySection.get(folder)
    if (kind) {
      add(kind, "section", `/${folder}/`)
    }
  }
  for (const tag of Array.isArray(entry.tags) ? entry.tags : []) {
    const kind = kindByTag.get(fold(tag))
    if (kind) {
      add(kind, "tag", String(tag))
    }
  }
  const author = fold(entry.author)
  if (AUTHORS.test(author)) {
    add("sponsored", "author", entry.author)
  }
  const disclosure = SPONSORED_TEXT.exec(plain(edges(entry.content)))
  if (disclosure) {
    add("sponsored", "text", disclosure[0].slice(0, MAX_REASON_CHARS))
  }
  if (found.has("sponsored")) {
    return { kind: "sponsored", reasons: found.get("sponsored") }
  }

  const isEvent = HARD_EVENT.test(title) || EVENT.test(title)
  const game = lotteryTitle(title)
  if (game) {
    add("lottery", "title", game)
  }
  if (!isEvent) {
    for (const { code, value } of offerReasons(title, entry.content)) {
      add("deal", code, value)
    }
    const guide = SERVICE.test(title) ? null : firstMatch(title, GUIDE_TITLE)
    if (guide) {
      add("guide", "title", guide)
    }
    const bait = firstMatch(title, CLICKBAIT_TITLE)
    if (bait) {
      add("clickbait", "title", bait)
    }
  }
  for (const kind of NOT_NEWS_KINDS) {
    const reasons = found.get(kind)
    if (!reasons) {
      continue
    }
    // The address or the label alone does not turn an event, a market price or a service into an
    // offer or a tutorial.
    const onlyPlace = reasons.every(({ code }) => code === "section" || code === "tag")
    const isService = SERVICE.test(title) || (kind === "deal" && ECONOMY.test(title))
    if (onlyPlace && (isEvent || (kind !== "lottery" && isService))) {
      continue
    }
    return { kind, reasons }
  }
  return null
}
