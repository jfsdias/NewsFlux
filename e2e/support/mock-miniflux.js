/* eslint-disable unicorn/prefer-switch -- request routing mixes equality and regular-expression tests */
import { createServer } from "node:http"
import process from "node:process"
import { deflateSync } from "node:zlib"

import keepConnections from "./keep-connections.js"
import { buildNotNewsEntries, buildNotNewsFeeds, notNewsCategories } from "./not-news-dataset.js"

/**
 * Synthetic Miniflux used by the e2e suite. It implements only the endpoints NewsFlux calls and a
 * control API under /__e2e/ to reset state, inject failures and inspect requests. No real data.
 */

const FIXED_NOW = process.env.E2E_FIXED_NOW ? Date.parse(process.env.E2E_FIXED_NOW) : null
const currentNow = () => (Number.isFinite(FIXED_NOW) ? FIXED_NOW : Date.now())

const BASE_ENTRY_COUNT = 150
const INJECTED_ID_BASE = 1000
// The holder of saved links (src/utils/saved-links.js, keep in sync): a paused source whose address
// is the repository's own Atom feed, titled "Saved links".
const SAVED_LINKS_FEED_URL =
  "https://raw.githubusercontent.com/jfsdias/NewsFlux/main/public/saved-links.xml"
const SAVED_LINKS_FEED_TITLE = "Saved links"
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "X-Auth-Token,Content-Type,Authorization",
  "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
}
const MINUTE = 60_000
const SLOW_RESPONSE_MS = 6000

const defaultCategories = [
  { id: 1, title: "Tecnologia" },
  { id: 2, title: "Mundo" },
  { id: 3, title: "Economia" },
  { id: 4, title: "Ciência" },
]
const feedNames = [
  "Alfa Tech",
  "Beta Mundo",
  "Gama Econ",
  "Delta Ciência",
  "Épsilon Dev",
  "Zeta Brasil",
  "Eta Global",
  "Theta Lab",
]
const imageShapes = [
  [1200, 675],
  [800, 800],
  [600, 900],
  [1600, 400],
  [320, 180],
]
const filler = "Lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor "

const buildFeeds = (now, categories = defaultCategories) =>
  feedNames.map((title, index) => ({
    id: index + 1,
    user_id: 1,
    title,
    site_url: `https://feed${index + 1}.example.invalid`,
    feed_url: `https://feed${index + 1}.example.invalid/rss`,
    checked_at: new Date(now).toISOString(),
    parsing_error_count: 0,
    parsing_error_message: "",
    disabled: false,
    hide_globally: false,
    category: categories[index % categories.length],
    icon: { feed_id: index + 1, icon_id: index + 1 },
  }))

const buildEntryContent = (index, imageBase) => {
  const [width, height] = imageShapes[index % imageShapes.length]
  const hasImage = index % 7 !== 0
  const broken = index % 23 === 0
  const image = hasImage
    ? `<figure><img src="${imageBase}/img/${index}.svg?w=${width}&h=${height}${broken ? "&broken=1" : ""}" width="${width}" height="${height}" alt="Imagem ${index}"><figcaption>Legenda ${index}</figcaption></figure>`
    : ""
  return `${image}<p>${filler.repeat(3)}</p><h2>Subtítulo</h2><p>${filler.repeat(8)}</p><blockquote>${filler}</blockquote><pre><code>const x = ${index}\nconsole.log(x)</code></pre><p>${filler.repeat(6)}</p>${uniqueParagraph(index).repeat(8)}`
}

// A per-index paragraph of distinct words, so two different synthetic entries are not
// SimHash-near each other (feed triage would otherwise group the whole default list).
const UNIQUE_VOCAB = [
  "montanha",
  "rio",
  "cidade",
  "estrada",
  "ponte",
  "mercado",
  "escola",
  "hospital",
  "porto",
  "aeroporto",
  "parque",
  "teatro",
  "cinema",
  "biblioteca",
  "estadio",
  "universidade",
  "fabrica",
  "jardim",
  "praia",
  "farol",
  "castelo",
  "moinho",
  "vinhedo",
  "serra",
  "vale",
]
const uniqueParagraph = (index) => {
  const words = []
  let n = (index * 2_654_435_761) % 2_147_483_647
  for (let step = 0; step < 30; step += 1) {
    n = (n * 1_103_515_245 + 12_345) % 2_147_483_648
    // The index suffix gives every default entry its own token multiset; the shared filler alone
    // keeps all SimHashes within Hamming 3, which would collapse the whole default list into one
    // feed-triage group (and make the list unscrollable in the UX-REACH scenarios).
    words.push(`${UNIQUE_VOCAB[n % UNIQUE_VOCAB.length]}${index}`)
  }
  return `<p>Registro ${index}: ${words.join(" ")}.</p>`
}

const short = (text) => `<p>${text}</p>`

const buildEntries = (now, feeds, imageBase) =>
  Array.from({ length: BASE_ENTRY_COUNT }, (_, offset) => {
    const index = offset + 1
    const feed = feeds[(index * 3) % feeds.length]
    const published = new Date(now - index * 37 * MINUTE).toISOString()
    const longTitle =
      index % 11 === 0
        ? "Um título extraordinariamente longo que precisa quebrar em várias linhas para testar truncamento "
        : "Título curto "
    return {
      id: index,
      user_id: 1,
      feed_id: feed.id,
      status: "unread",
      hash: `h${index}`,
      title: `Notícia ${index}: ${longTitle}${feed.title}`,
      url: `https://feed${feed.id}.example.invalid/a/${index}`,
      comments_url: "",
      published_at: published,
      created_at: published,
      changed_at: published,
      content: buildEntryContent(index, imageBase),
      author: `Autor ${index}`,
      share_code: "",
      starred: index % 13 === 0,
      reading_time: 1 + (index % 9),
      enclosures: [],
      tags: [],
      feed,
    }
  })

// Catch up dataset (`/__e2e/dataset?name=morning`): invented outlets, folders and stories. 22 unread
// stories in three folders (some without an image) and a fourth folder with nothing unread.
const MORNING_HOUR = 60 * MINUTE
const morningCategories = [
  { id: 11, title: "Cities" },
  { id: 12, title: "Kitchen" },
  { id: 13, title: "Science Desk" },
  { id: 14, title: "Gadgets" },
]
const morningFeedSpecs = [
  { id: 21, title: "Morning Lantern", categoryId: 11 },
  { id: 22, title: "Pantry Dispatch", categoryId: 12 },
  { id: 23, title: "Quiet Orbit", categoryId: 13 },
  { id: 24, title: "Circuit Almanac", categoryId: 14 },
  { id: 25, title: "Harbour Notes", categoryId: 11 },
  { id: 26, title: "Slow Oven", categoryId: 12 },
  { id: 27, title: "Field Lens", categoryId: 13 },
]
const morningStories = [
  [501, 21, 9, true, "Canal boats carry the early shift across the old harbour"],
  [502, 22, 8, true, "A bakery that opens at four, and the queue that waits for it"],
  [503, 23, 7, false, "Why the night sky looks brighter on a cold winter evening"],
  [504, 21, 6, true, "Rooftop gardens cool a narrow street by two degrees"],
  [505, 22, 5, true, "Five pantry staples that keep for a whole season"],
  [
    506,
    23,
    4,
    true,
    "A patient survey of tide pools finds that the smallest snails travel the farthest, and nobody quite knows why they bother to make the trip",
  ],
  [507, 24, 3, true, "A pocket radio that runs for a month on one battery"],
  // The magazine's later pages: sixteen more across the same three folders (newer than the above).
  [508, 25, 2.9, true, "The ferry timetable that nobody has changed in forty years"],
  [509, 26, 2.8, false, "Brown butter, explained in three pans"],
  [510, 27, 2.7, true, "A lichen survey on one stone wall turns up nine species"],
  [511, 21, 2.6, false, "Street lamps that dim when the last bus has gone"],
  [512, 22, 2.5, true, "The quiet return of the neighbourhood soup kitchen"],
  [
    513,
    23,
    2.4,
    true,
    "What a decade of backyard rain gauges says about the hills above the town, and why the numbers keep surprising the people who collect them",
  ],
  [514, 25, 2.2, true, "A map of every public bench along the river walk"],
  [515, 26, 2.1, true, "Why sourdough starters travel better than their bakers"],
  [516, 27, 2, false, "Counting moths by lantern light in a city park"],
  [517, 21, 1.8, true, "The bridge painters who start at one end and never finish"],
  [518, 22, 1.6, false, "A pantry inventory, by a cook who hates waste"],
  [519, 23, 1.4, true, "Ice cores from a small glacier hold a record of old fires"],
  [520, 25, 1.2, true, "Bicycle couriers trade shortcuts on a shared paper map"],
  [521, 26, 1, true, "The cook who rescues sauces that have split"],
  [522, 27, 0.8, true, "Seabirds that nest on rooftops are changing their timetable"],
  [523, 21, 0.5, true, "A night market returns to the square after a long winter"],
]
const morningParagraph =
  "The morning crew arrives before the light does, and the work moves at the pace of the water. Neighbours trade notes, the kettles start, and the day takes shape one small errand at a time. "

const buildMorningFeeds = (now) =>
  morningFeedSpecs.map(({ id, title, categoryId }) => ({
    id,
    user_id: 1,
    title,
    site_url: `https://feed${id}.example.invalid`,
    feed_url: `https://feed${id}.example.invalid/rss`,
    checked_at: new Date(now).toISOString(),
    parsing_error_count: 0,
    parsing_error_message: "",
    disabled: false,
    hide_globally: false,
    category: morningCategories.find((category) => category.id === categoryId),
    icon: { feed_id: id, icon_id: id },
  }))

// The first story in the queue carries the photo-like hero.
const MORNING_PHOTO_STORY = 501

const buildMorningEntries = (now, feeds, imageBase) =>
  morningStories.map(([id, feedId, hoursAgo, hasImage, title]) => {
    const feed = feeds.find((candidate) => candidate.id === feedId)
    const published = new Date(now - hoursAgo * MORNING_HOUR).toISOString()
    const image = hasImage
      ? id === MORNING_PHOTO_STORY
        ? `<figure><img src="${imageBase}/img/${id}.png" width="${PHOTO_WIDTH}" height="${PHOTO_HEIGHT}" alt="Illustration ${id}"></figure>`
        : `<figure><img src="${imageBase}/img/${id}.svg?w=1200&h=800" width="1200" height="800" alt="Illustration ${id}"></figure>`
      : ""
    return {
      id,
      user_id: 1,
      feed_id: feed.id,
      // The gadgets folder starts with nothing unread, so its chip stays hidden.
      status: feed.id === 24 ? "read" : "unread",
      hash: `m${id}`,
      title,
      url: `https://feed${feed.id}.example.invalid/story/${id}`,
      comments_url: "",
      published_at: published,
      created_at: published,
      changed_at: published,
      content: `${image}<p>${morningParagraph.repeat(2)}</p><p>${morningParagraph}</p>`,
      author: "Desk",
      share_code: "",
      starred: false,
      reading_time: 3 + (id % 4),
      enclosures: [],
      tags: [],
      feed,
    }
  })

// List views dataset (`/__e2e/dataset?name=lists`): the Catch up folders and outlets with every
// story carrying its own photo-like image (a graded sky over a hill line, in one of several
// palettes), a few without any image, two podcast episodes (audio enclosures) and two videos.
const LIST_MEDIA_STORIES = [
  [601, 23, 0.3, "audio", 2580, "Listening to a city wake up, one street corner at a time"],
  [602, 27, 1.1, "video", 412, "Time-lapse: a lichen colony over a single wet season"],
  [603, 22, 2.3, "audio", 3420, "The pantry hour: a conversation about slow food and patience"],
  [604, 25, 4.5, "video", null, "Night ferries, filmed from the upper deck"],
]
// Story ids from the Catch up set that keep no image here (the text takes the whole row).
const LIST_TEXT_ONLY = new Set([503, 509, 516])

const buildListEntries = (now, feeds, imageBase) => {
  const stories = buildMorningEntries(now, feeds, imageBase).map((entry) => ({
    ...entry,
    content: LIST_TEXT_ONLY.has(entry.id)
      ? `<p>${morningParagraph.repeat(2)}</p><p>${morningParagraph}</p>`
      : `<figure><img src="${imageBase}/img/photo/${entry.id}.png" width="${LIST_PHOTO_WIDTH}" height="${LIST_PHOTO_HEIGHT}" alt="Illustration ${entry.id}"></figure><p>${morningParagraph.repeat(2)}</p><p>${morningParagraph}</p>`,
  }))
  const media = LIST_MEDIA_STORIES.map(([id, feedId, hoursAgo, kind, duration, title]) => {
    const feed = feeds.find((candidate) => candidate.id === feedId)
    const published = new Date(now - hoursAgo * MORNING_HOUR).toISOString()
    const extension = kind === "audio" ? "mp3" : "mp4"
    return {
      id,
      user_id: 1,
      feed_id: feed.id,
      status: "unread",
      hash: `l${id}`,
      title,
      url: `https://feed${feed.id}.example.invalid/episode/${id}`,
      comments_url: "",
      published_at: published,
      created_at: published,
      changed_at: published,
      content: `<figure><img src="${imageBase}/img/photo/${id}.png" width="${LIST_PHOTO_WIDTH}" height="${LIST_PHOTO_HEIGHT}" alt="Illustration ${id}"></figure><p>${morningParagraph}</p>`,
      author: "Desk",
      share_code: "",
      starred: false,
      reading_time: duration ? Math.round(duration / 60) : 2,
      enclosures: [
        {
          id: id * 10,
          user_id: 1,
          entry_id: id,
          url: `https://feed${feed.id}.example.invalid/media/${id}.${extension}`,
          mime_type: kind === "audio" ? "audio/mpeg" : "video/mp4",
          size: 24_000_000,
          media_progression: 0,
          ...(duration ? { duration } : {}),
        },
      ],
      tags: [],
      feed,
    }
  })
  return [...media, ...stories]
}

// Immersive reader dataset (`/__e2e/dataset?name=immersive`): the same invented outlets, five
// stories with long bodies; three carry photo-like heroes in different light (dusk, forest, harbour
// at night), two have no image at all.
const immersiveStories = [
  [601, 21, 1, "dusk", "Lamplighters walk the canal path one last time this season"],
  [602, 27, 2, "forest", "A fern survey in a wet valley counts forty kinds in one afternoon"],
  [603, 23, 3, null, "Why the quietest hour on the river is just before the tide turns"],
  [604, 25, 4, "harbour", "The harbour pilots who steer by the lights of the old pier"],
  [605, 22, 5, null, "A recipe card box, passed down three times, still smells of cloves"],
]
const immersiveParagraphs = [
  "The path along the water is narrow, and the people who use it know each other by their footsteps. A bicycle bell, a dog that stops at every post, a runner who never looks up. The light comes from the windows on the far bank and from the lamps that still hang every forty paces.",
  "Nobody remembers who put the first lamps here. The oldest ones are iron, painted green so many times that the bolts have disappeared under the paint. The newer ones are copies, made to look old, and they flicker in the same way when the wind comes off the water.",
  "Each evening the round begins at the lock and ends at the boatyard, and it takes about an hour if nobody stops to talk. Somebody always stops to talk. The conversation is about the weather, mostly, and about the water level, and about who has moved away.",
  "There is a notebook, kept in a tin box at the lock, where every round is written down: the date, the time, which lamps would not light. Some pages are neat and some are written in a hurry with cold hands. Read together they are a kind of diary of the path itself.",
  "When the season ends the lamps are left dark until spring, and the path belongs to the moon and the windows again. The last round is slower than the others. People come out to walk it, and the notebook gets one more line.",
]
const buildImmersiveEntries = (now, feeds, imageBase) =>
  immersiveStories.map(([id, feedId, hoursAgo, palette, title]) => {
    const feed = feeds.find((candidate) => candidate.id === feedId)
    const published = new Date(now - hoursAgo * MORNING_HOUR).toISOString()
    const image = palette
      ? `<figure><img src="${imageBase}/img/${id}.png?palette=${palette}" width="${PHOTO_WIDTH}" height="${PHOTO_HEIGHT}" alt="Illustration ${id}"></figure>`
      : ""
    const [first, second, third, fourth, fifth] = immersiveParagraphs
    return {
      id,
      user_id: 1,
      feed_id: feed.id,
      status: "unread",
      hash: `i${id}`,
      title,
      url: `https://feed${feed.id}.example.invalid/story/${id}`,
      comments_url: "",
      published_at: published,
      created_at: published,
      changed_at: published,
      content: `${image}<p>${first}</p><p>${second} <a href="https://feed${feed.id}.example.invalid/notes">The notebook</a> is kept at the lock.</p><blockquote><p>${third}</p></blockquote><h2>The round</h2><p>${fourth}</p><p>${fifth}</p><p>${first}</p><p>${second}</p><p>${fourth}</p>`,
      author: "Field Desk",
      share_code: "",
      starred: false,
      reading_time: 4,
      enclosures: [],
      tags: [],
      feed,
    }
  })

// Sidebar virtualizer dataset (`/__e2e/dataset?name=sidebar`): eight categories and 53 feeds, so
// the desktop Sidebar's per-category Virtualizer (each group's SimpleBar caps at 400px) really
// overflows and has to recycle rows while scrolling (DUO-NAV-7-1280). Category 1 carries 32
// feeds — several with titles long enough to wrap — and ends in the known last row ("ZZZ ...",
// which sorts last: titles starting with an ASCII letter compare by locale, and "Z" is last).
const sidebarCategories = [
  { id: 1, title: "Tecnologia" },
  { id: 2, title: "Mundo" },
  { id: 3, title: "Economia" },
  { id: 4, title: "Ciência" },
  { id: 5, title: "Cultura" },
  { id: 6, title: "Esportes" },
  { id: 7, title: "Saúde" },
  { id: 8, title: "Viagem" },
]
const SIDEBAR_FIRST_CATEGORY_FEEDS = 32
// Every fifth-ish feed of the first category gets a title long enough to wrap. The titles are
// "Source NN" (+ suffix), so the sidebar's title sort (locale, numeric) keeps them spread through
// the list instead of clustering: a wrapped row is mounted at the top, the middle and the end.
const SIDEBAR_LONG_TITLE_IDS = new Set([3, 8, 13, 18, 23, 28])
const sidebarLongSuffix =
  " — a source title long enough to wrap onto several lines in the narrow desktop sidebar instead of truncating with an ellipsis"
const sidebarFeedSpecs = [
  ...Array.from({ length: SIDEBAR_FIRST_CATEGORY_FEEDS }, (_, index) => {
    const id = index + 1
    return {
      id,
      title:
        id === SIDEBAR_FIRST_CATEGORY_FEEDS
          ? "ZZZ DUO-NAV-7-LAST — the known last row of the virtualized category"
          : `Source ${String(id).padStart(2, "0")}${SIDEBAR_LONG_TITLE_IDS.has(id) ? sidebarLongSuffix : ""}`,
      categoryId: 1,
    }
  }),
  // The other seven categories carry three feeds each.
  ...Array.from({ length: 21 }, (_, index) => {
    const id = SIDEBAR_FIRST_CATEGORY_FEEDS + index + 1
    return {
      id,
      title: `Source ${String(id).padStart(2, "0")}`,
      categoryId: 2 + (index % 7),
    }
  }),
]
const buildSidebarFeeds = (now) =>
  sidebarFeedSpecs.map(({ id, title, categoryId }) => ({
    id,
    user_id: 1,
    title,
    site_url: `https://feed${id}.example.invalid`,
    feed_url: `https://feed${id}.example.invalid/rss`,
    checked_at: new Date(now).toISOString(),
    parsing_error_count: 0,
    parsing_error_message: "",
    disabled: false,
    hide_globally: false,
    category: sidebarCategories.find((category) => category.id === categoryId),
    icon: { feed_id: id, icon_id: id },
  }))

const sortEntries = (list, order, direction) =>
  list.toSorted((left, right) => {
    const leftValue = order === "id" ? left.id : Date.parse(left[order] ?? left.published_at)
    const rightValue = order === "id" ? right.id : Date.parse(right[order] ?? right.published_at)
    return direction === "asc" ? leftValue - rightValue : rightValue - leftValue
  })

const filterEntries = (query, source, all) => {
  let list = [...source]
  const status = query.get("status")
  if (status) {
    list = list.filter((entry) => entry.status === status)
  }
  if (query.get("starred") === "true") {
    list = list.filter((entry) => entry.starred)
  }
  const search = query.get("search")?.toLowerCase()
  if (search) {
    list = list.filter((entry) => `${entry.title}${entry.content}`.toLowerCase().includes(search))
  }
  const before = query.get("published_before")
  if (before) {
    list = list.filter((entry) => Date.parse(entry.published_at) / 1000 < Number(before))
  }
  const after = query.get("published_after")
  if (after) {
    list = list.filter((entry) => Date.parse(entry.published_at) / 1000 > Number(after))
  }
  const changedAfter = query.get("changed_after")
  if (changedAfter) {
    list = list.filter((entry) => Date.parse(entry.changed_at) / 1000 > Number(changedAfter))
  }
  const order = query.get("order") ?? "published_at"
  const afterEntryId = query.get("after_entry_id")
  if (afterEntryId) {
    // Id-ordered paging (the panorama band): entries with an id after the cursor.
    list = list.filter((entry) => Number(entry.id) > Number(afterEntryId))
  }
  const beforeEntryId = query.get("before_entry_id")
  if (beforeEntryId) {
    if (order === "id" || changedAfter) {
      // ID bounds for paging and for replay scans.
      list = list.filter((entry) => Number(entry.id) < Number(beforeEntryId))
    } else {
      const reference = all.find((entry) => String(entry.id) === beforeEntryId)
      if (reference) {
        const key = order === "created_at" ? "created_at" : "published_at"
        list = list.filter((entry) => Date.parse(entry[key]) < Date.parse(reference[key]))
      }
    }
  }
  const sorted = sortEntries(list, order, query.get("direction") ?? "desc")
  const offset = Number(query.get("offset") ?? 0)
  const limit = Number(query.get("limit") ?? 100)
  return { total: sorted.length, entries: sorted.slice(offset, offset + limit) }
}

const readBody = (request) =>
  new Promise((resolve) => {
    let body = ""
    request.on("data", (chunk) => {
      body += chunk
    })
    request.on("end", () => resolve(body))
  })

const iconPayload = (id) => ({
  id: Number(id),
  mime_type: "image/svg+xml",
  data: `image/svg+xml;base64,${Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="16" fill="hsl(${Number(id) * 60} 60% 50%)"/></svg>`,
  ).toString("base64")}`,
})

// A photo-like hero for the Morning Edition (story 501): a graded dawn sky over a dark hill line,
// with a little deterministic grain. Built once, as a real PNG, so the app's canvas sampling and
// object-fit run against something that looks like a photograph. No external assets.
const PHOTO_WIDTH = 960
const PHOTO_HEIGHT = 640
const SKY_STOPS = [
  [0, [28, 42, 84]],
  [0.35, [112, 74, 140]],
  [0.62, [224, 122, 79]],
  [0.78, [247, 200, 115]],
]
// Other light for the immersive dataset: a misty forest and a harbour at night. Same drawing,
// different sky and ground, so each hero gives the reader a different tint.
const PHOTO_PALETTES = {
  dusk: {
    sky: SKY_STOPS,
    ground: [
      [46, 30, 40],
      [14, 11, 16],
    ],
    horizon: 0.7,
    seed: 7,
  },
  forest: {
    sky: [
      [0, [70, 98, 92]],
      [0.45, [138, 164, 140]],
      [0.8, [196, 206, 178]],
      [1, [222, 224, 198]],
    ],
    ground: [
      [38, 66, 44],
      [10, 26, 16],
    ],
    horizon: 0.58,
    seed: 11,
  },
  harbour: {
    sky: [
      [0, [8, 14, 36]],
      [0.5, [22, 44, 86]],
      [0.85, [54, 96, 140]],
      [1, [120, 150, 170]],
    ],
    ground: [
      [20, 34, 58],
      [4, 8, 18],
    ],
    horizon: 0.64,
    seed: 23,
  },
}
const mix = (from, to, amount) =>
  from.map((channel, index) => channel + (to[index] - channel) * amount)
const skyAt = (position, stops = SKY_STOPS) => {
  for (let index = 1; index < stops.length; index += 1) {
    const [end, endColour] = stops[index]
    const [start, startColour] = stops[index - 1]
    if (position <= end) {
      return mix(startColour, endColour, (position - start) / (end - start))
    }
  }
  return stops.at(-1)[1]
}
const crcTable = Array.from({ length: 256 }, (_, value) => {
  let crc = value
  for (let bit = 0; bit < 8; bit += 1) {
    crc = crc & 1 ? 0xed_b8_83_20 ^ (crc >>> 1) : crc >>> 1
  }
  return crc >>> 0
})
const crc32 = (buffer) => {
  let crc = 0xff_ff_ff_ff
  for (const byte of buffer) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xff_ff_ff_ff) >>> 0
}
const pngChunk = (type, data) => {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, "ascii"), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}
const buildPhotoPng = (palette = PHOTO_PALETTES.dusk) => {
  const rows = []
  let { seed } = palette
  for (let y = 0; y < PHOTO_HEIGHT; y += 1) {
    const row = Buffer.alloc(1 + PHOTO_WIDTH * 3)
    for (let x = 0; x < PHOTO_WIDTH; x += 1) {
      const horizon =
        PHOTO_HEIGHT *
        (palette.horizon + 0.07 * Math.sin(x * 0.011) + 0.035 * Math.sin(x * 0.043 + 1.3))
      const colour =
        y < horizon
          ? skyAt(y / horizon, palette.sky)
          : mix(
              palette.ground[0],
              palette.ground[1],
              Math.min(1, (y - horizon) / (PHOTO_HEIGHT * 0.2)),
            )
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
      const grain = (seed % 9) - 4
      for (let channel = 0; channel < 3; channel += 1) {
        row[1 + x * 3 + channel] = Math.max(0, Math.min(255, Math.round(colour[channel] + grain)))
      }
    }
    rows.push(row)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(PHOTO_WIDTH, 0)
  header.writeUInt32BE(PHOTO_HEIGHT, 4)
  header.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(Buffer.concat(rows))),
    pngChunk("IEND", Buffer.alloc(0)),
  ])
}

// Photo-like images for the list views dataset, one palette per story (dawn, dusk, sea, forest,
// desert, storm…): a graded sky, a sun glow, two hill lines and grain. Smaller than the hero so a
// list of them builds quickly; cached per story.
const LIST_PHOTO_WIDTH = 640
const LIST_PHOTO_HEIGHT = 400
const LIST_PALETTES = [
  {
    sky: [
      [20, 40, 92],
      [96, 120, 190],
      [240, 170, 120],
    ],
    sun: [255, 214, 150],
    land: [
      [34, 52, 44],
      [12, 20, 18],
    ],
  },
  {
    sky: [
      [44, 22, 64],
      [170, 72, 96],
      [250, 158, 92],
    ],
    sun: [255, 196, 120],
    land: [
      [52, 26, 40],
      [16, 10, 16],
    ],
  },
  {
    sky: [
      [12, 58, 84],
      [40, 132, 160],
      [176, 222, 220],
    ],
    sun: [240, 250, 240],
    land: [
      [16, 64, 78],
      [6, 28, 36],
    ],
  },
  {
    sky: [
      [36, 70, 52],
      [120, 160, 110],
      [222, 226, 170],
    ],
    sun: [255, 244, 190],
    land: [
      [38, 66, 34],
      [14, 28, 14],
    ],
  },
  {
    sky: [
      [96, 60, 36],
      [210, 140, 80],
      [246, 214, 160],
    ],
    sun: [255, 236, 190],
    land: [
      [120, 70, 40],
      [54, 30, 18],
    ],
  },
  {
    sky: [
      [30, 34, 44],
      [86, 96, 116],
      [170, 176, 186],
    ],
    sun: [214, 220, 230],
    land: [
      [40, 44, 52],
      [16, 18, 22],
    ],
  },
  {
    sky: [
      [70, 20, 30],
      [196, 70, 60],
      [250, 190, 110],
    ],
    sun: [255, 226, 150],
    land: [
      [60, 18, 22],
      [20, 8, 10],
    ],
  },
  {
    sky: [
      [24, 30, 70],
      [70, 90, 170],
      [150, 190, 240],
    ],
    sun: [236, 240, 255],
    land: [
      [30, 40, 80],
      [10, 14, 30],
    ],
  },
]
const gradient = (stops, position) => {
  const scaled = Math.min(1, Math.max(0, position)) * (stops.length - 1)
  const index = Math.min(stops.length - 2, Math.floor(scaled))
  return mix(stops[index], stops[index + 1], scaled - index)
}
const buildListPhotoPng = (id) => {
  const palette = LIST_PALETTES[id % LIST_PALETTES.length]
  const sunX = LIST_PHOTO_WIDTH * (0.25 + ((id * 37) % 50) / 100)
  const sunY = LIST_PHOTO_HEIGHT * (0.38 + ((id * 13) % 20) / 100)
  const phase = id * 0.7
  const rows = []
  let seed = id
  for (let y = 0; y < LIST_PHOTO_HEIGHT; y += 1) {
    const row = Buffer.alloc(1 + LIST_PHOTO_WIDTH * 3)
    for (let x = 0; x < LIST_PHOTO_WIDTH; x += 1) {
      const far =
        LIST_PHOTO_HEIGHT * (0.6 + 0.06 * Math.sin(x * 0.013 + phase) + 0.03 * Math.sin(x * 0.05))
      const near =
        LIST_PHOTO_HEIGHT *
        (0.78 + 0.05 * Math.sin(x * 0.009 + phase * 2) + 0.02 * Math.sin(x * 0.07))
      let colour
      if (y < far) {
        colour = gradient(palette.sky, y / far)
        const glow = Math.max(0, 1 - Math.hypot(x - sunX, y - sunY) / (LIST_PHOTO_HEIGHT * 0.45))
        colour = mix(colour, palette.sun, glow ** 2.2)
      } else if (y < near) {
        colour = mix(
          palette.land[0],
          gradient(palette.sky, 0.9),
          0.25 * (1 - (y - far) / (near - far)),
        )
      } else {
        colour = mix(
          palette.land[0],
          palette.land[1],
          Math.min(1, (y - near) / (LIST_PHOTO_HEIGHT * 0.2)),
        )
      }
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648
      const grain = (seed % 9) - 4
      for (let channel = 0; channel < 3; channel += 1) {
        row[1 + x * 3 + channel] = Math.max(0, Math.min(255, Math.round(colour[channel] + grain)))
      }
    }
    rows.push(row)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(LIST_PHOTO_WIDTH, 0)
  header.writeUInt32BE(LIST_PHOTO_HEIGHT, 4)
  header.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(Buffer.concat(rows))),
    pngChunk("IEND", Buffer.alloc(0)),
  ])
}
const listPhotos = new Map()
const photoPngs = new Map()

// Discover headlines sidecar stand-in (ADR 0004), reached through the app server's exact-path
// proxy like the Caddy route. Invented outlets and headlines only; links point at an .invalid host so
// nothing a scenario does can reach Google News. `feed1`/`feed2` match the synthetic Miniflux feeds
// (followed, so Discover hides them); bridged-weekly.test is followed once a scenario points a feed
// at it through an RSS-Bridge URL.
const DISCOVER_SOURCES = {
  BR: [
    { name: "Jornal do Exemplo", host: "jornal-exemplo.test" },
    { name: "Folha Fictícia", host: "folha-ficticia.test" },
    { name: "Rádio Teste", host: "radio-teste.test" },
    { name: "Alfa Tech", host: "feed1.example.invalid" },
  ],
  WORLD: [
    { name: "Example News", host: "example-news.test" },
    { name: "Daily Lantern", host: "daily-lantern.test" },
    { name: "Harbour Courier", host: "harbour-courier.test" },
    { name: "Bridged Weekly", host: "bridged-weekly.test" },
    { name: "Beta Mundo", host: "feed2.example.invalid" },
  ],
}
const DISCOVER_PHRASES = [
  "Lantern festival returns to the old harbour",
  "Quiet orbit: a small probe keeps its course",
  "Kitchen co-op opens a second pantry",
  "Night trains add a slower scenic route",
  "Library extends its reading-room hours",
  "Field lens survey maps the river delta",
]

const discoverHeadlines = ({ region, topic, editions, stale }) => {
  const sources = DISCOVER_SOURCES[region] ?? []
  const items = sources.flatMap((source, sourceIndex) =>
    [0, 1].map((round) => {
      const index = sourceIndex * 2 + round
      return {
        id: `${region}-${topic}-${index}`,
        title: `${topic} · ${DISCOVER_PHRASES[index % DISCOVER_PHRASES.length]} (${source.name} ${round + 1})`,
        source_name: source.name,
        source_url: `https://www.${source.host}`,
        source_host: source.host,
        link: `https://news.example.invalid/articles/${region}-${topic}-${index}`,
        published_at: new Date(currentNow() - (index + 1) * 17 * MINUTE).toISOString(),
        topic,
        region,
        lang: region === "BR" ? "pt-BR" : "en-US",
      }
    }),
  )
  return {
    items,
    editions,
    fetched_at: new Date(currentNow() - (stale ? 95 : 2) * MINUTE).toISOString(),
    stale,
  }
}

const send = (response, status, body, headers = {}) => {
  response.writeHead(status, { ...CORS_HEADERS, "Content-Type": "application/json", ...headers })
  response.end(typeof body === "string" ? body : JSON.stringify(body))
}

const image = (url, response) => {
  if (url.searchParams.get("broken")) {
    response.writeHead(404, CORS_HEADERS)
    response.end()
    return
  }
  if (url.pathname.startsWith("/img/photo/")) {
    const id = Number(url.pathname.split("/").at(-1).replace(".png", ""))
    if (!listPhotos.has(id)) {
      listPhotos.set(id, buildListPhotoPng(id))
    }
    response.writeHead(200, {
      ...CORS_HEADERS,
      "Content-Type": "image/png",
      "Cache-Control": "max-age=3600",
    })
    response.end(listPhotos.get(id))
    return
  }
  if (url.pathname.endsWith(".png")) {
    const paletteName = PHOTO_PALETTES[url.searchParams.get("palette")]
      ? url.searchParams.get("palette")
      : "dusk"
    if (!photoPngs.has(paletteName)) {
      photoPngs.set(paletteName, buildPhotoPng(PHOTO_PALETTES[paletteName]))
    }
    const photoPng = photoPngs.get(paletteName)
    response.writeHead(200, {
      ...CORS_HEADERS,
      "Content-Type": "image/png",
      "Cache-Control": "max-age=3600",
    })
    response.end(photoPng)
    return
  }
  const id = Number(url.pathname.split("/", 3)[2].replace(".svg", ""))
  const width = url.searchParams.get("w")
  const height = url.searchParams.get("h")
  response.writeHead(200, {
    ...CORS_HEADERS,
    "Content-Type": "image/svg+xml",
    "Cache-Control": "max-age=3600",
  })
  response.end(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="hsl(${(id * 37) % 360} 40% 35%)"/></svg>`,
  )
}

// Feed triage dataset (`/__e2e/triage`): one big aggregator feed with 60+ entries, including the
// cases the FEED-TRIAGE scenarios assert: 3 republications of one story (utm/amp), 2 "ATUALIZADO"
// prefix variants, 1 pair with different numbers (must NOT group), 5 clickbait titles, 5
// legitimate "Veja ..." titles and 1 same-feed paraphrase that only the L2 cosine pair catches.
const TRIAGE_FEED_ID = 90
const buildTriageDataset = (now) => {
  const feed = {
    id: TRIAGE_FEED_ID,
    user_id: 1,
    title: "Grande Portal",
    site_url: "https://grande.example.invalid",
    feed_url: "https://grande.example.invalid/rss",
    checked_at: new Date(now).toISOString(),
    parsing_error_count: 0,
    parsing_error_message: "",
    disabled: false,
    hide_globally: false,
    category: defaultCategories[0],
    icon: null,
  }
  const stamp = (minutesAgo) => new Date(now - minutesAgo * MINUTE).toISOString()
  const make = (id, title, url, minutesAgo, content) => {
    const published = stamp(minutesAgo)
    return {
      id,
      user_id: 1,
      feed_id: feed.id,
      status: "unread",
      hash: `t${id}`,
      title,
      url,
      comments_url: "",
      published_at: published,
      created_at: published,
      changed_at: published,
      content,
      author: "Redação",
      share_code: "",
      starred: false,
      reading_time: 2,
      enclosures: [],
      tags: [],
      feed,
    }
  }
  const entries = []
  let id = 5000
  const push = (...args) => {
    entries.push(make(id, ...args))
    id += 1
  }
  // 3 republications of one story: same title, tracking/amp URL variants.
  push(
    "Chuva forte causa alagamentos na zona sul da cidade",
    "https://grande.example.invalid/noticia/chuva-zona-sul?id=1",
    30,
    short(
      "A chuva forte desta madrugada causou alagamentos em vários pontos da zona sul da cidade.",
    ),
  )
  push(
    "Chuva forte causa alagamentos na zona sul da cidade",
    "https://grande.example.invalid/noticia/chuva-zona-sul/?id=1&utm_source=rss&fbclid=xyz",
    29,
    short(
      "A chuva forte desta madrugada causou alagamentos em vários pontos da zona sul da cidade.",
    ),
  )
  push(
    "Chuva forte causa alagamentos na zona sul da cidade",
    "https://grande.example.invalid/amp/noticia/chuva-zona-sul?outputType=amp&id=1",
    28,
    short(
      "A chuva forte desta madrugada causou alagamentos em vários pontos da zona sul da cidade.",
    ),
  )
  // 2 "ATUALIZADO"/site-suffix variants of one story (different URLs).
  push(
    "Incêndio em galpão deixa dois feridos",
    "https://grande.example.invalid/noticia/incendio-galpao?id=2",
    40,
    short("Um incêndio em um galpão industrial deixou duas pessoas feridas na noite passada."),
  )
  push(
    "ATUALIZADO: Incêndio em galpão deixa dois feridos - Grande Portal",
    "https://grande.example.invalid/noticia/incendio-galpao-atualizado?id=3",
    39,
    short("Um incêndio em um galpão industrial deixou duas pessoas feridas na noite passada."),
  )
  // 1 pair with different numbers: same shape, different figures -> veto, never grouped.
  push(
    "Acidente deixa 3 mortos em rodovia federal",
    "https://grande.example.invalid/noticia/acidente-3-mortos?id=4",
    50,
    short("Um acidente de trânsito deixou três mortos na rodovia federal na noite de ontem."),
  )
  push(
    "Acidente deixa 5 mortos em rodovia federal",
    "https://grande.example.invalid/noticia/acidente-5-mortos?id=5",
    49,
    short("Um acidente de trânsito deixou cinco mortos na rodovia federal na noite de ontem."),
  )
  // 5 clickbait titles (generic, short bodies).
  push(
    "Você não vai acreditar no que este cachorro fez no casamento",
    "https://grande.example.invalid/noticia/cachorro-casamento?id=6",
    60,
    short("Autoridades locais informaram que os detalhes completos serão divulgados em breve."),
  )
  push(
    "7 coisas que você nunca deve fazer no chuveiro, segundo especialistas",
    "https://grande.example.invalid/noticia/chuveiro?id=7",
    59,
    short("O estudo foi publicado em uma revista científica e reúne anos de dados."),
  )
  push(
    "O que acontece com o seu corpo quando você para de beber água",
    "https://grande.example.invalid/noticia/agua?id=8",
    58,
    short("Especialistas explicam as adaptações do organismo nas primeiras horas sem hidratação."),
  )
  push(
    "Elle abriu uma mala antiga e você não vai adivinhar o que havia dentro".replace("Elle", "Ela"),
    "https://grande.example.invalid/noticia/mala-antiga?id=9",
    57,
    short("A família encontrou o objeto guardado em um sótão e decidiu leiloar o conteúdo."),
  )
  push(
    "8 sinais de que você é mais inteligente que a média, diz a ciência",
    "https://grande.example.invalid/noticia/inteligencia?id=10",
    56,
    short("Pesquisadores cruzaram dados de testes com hábitos de sono dos participantes."),
  )
  // 5 legitimate "Veja ..." titles (must NOT be badged).
  push(
    "Veja as fotos do novo estádio do clube",
    "https://grande.example.invalid/noticia/estadio-fotos?id=11",
    55,
    short("As fotos do novo estádio do clube mostram a fachada de vidro e o gramado reformado."),
  )
  push(
    "Veja a programação da TV aberta nesta semana",
    "https://grande.example.invalid/noticia/programacao-tv?id=12",
    54,
    short("A programação da TV aberta desta semana inclui a estreia da nova novela das nove."),
  )
  push(
    "Veja os horários dos ônibus no feriado prolongado",
    "https://grande.example.invalid/noticia/onibus-feriado?id=13",
    53,
    short(
      "Os horários dos ônibus no feriado prolongado foram divulgados pela empresa de transporte.",
    ),
  )
  push(
    "Veja como acompanhar o jogo desta noite ao vivo",
    "https://grande.example.invalid/noticia/jogo-ao-vivo?id=14",
    52,
    short("O jogo desta noite será transmitido ao vivo pelo canal de esportes às 21h30."),
  )
  push(
    "Veja a receita completa do bolo de cenoura com chocolate",
    "https://grande.example.invalid/noticia/bolo-cenoura?id=15",
    51,
    short(
      "A receita completa do bolo de cenoura com chocolate leva três ovos e meia xícara de chocolate.",
    ),
  )
  // 1 same-feed paraphrase pair that only the L2 cosine catches (Dice < 0.6 is impossible to
  // arrange with near-identical titles, so this pair is grouped by the semantic clause).
  push(
    "Presidente sanciona lei que amplia o programa nacional de merenda escolar reforçada",
    "https://grande.example.invalid/noticia/merenda?id=16",
    45,
    short("A lei amplia o programa nacional de merenda escolar para todas as escolas públicas."),
  )
  push(
    "Presidente sanciona lei que amplia o programa nacional de merenda escolar reforçada agora",
    "https://grande.example.invalid/noticia/merenda-atualizada?id=17",
    44,
    short(
      "A lei amplia o programa nacional de merenda escolar para todas as escolas públicas do país.",
    ),
  )
  // Filler: 45 distinct normal headlines so the view is large (>= 60 entries) and busy.
  const fillerTitles = [
    "Banco Central mantém taxa de juros em 10,5% ao ano",
    "Exportações de café batem recorde histórico em 2026",
    "Temporal derruba árvores e causa falta de energia em Minas Gerais",
    "Justiça decreta prisão de dois suspeitos por fraude bancária",
    "Mercado de trabalho cria 240 mil vagas em outubro",
    "Casos de dengue caem 30% após campanha de vacinação",
    "Ministério anuncia pacote de R$ 2 bilhões para a saúde",
    "Senado aprova em primeiro turno reforma tributária",
    "Aeroporto divulga novo plano de obras para o terminal 2",
    "Universidade abre inscrições para o vestibular de verão",
    "Time da casa vence por 2 a 1 e segue na liderança",
    "Bolsa de valores fecha em alta com bancos e mineradoras",
    "Cientistas identificam nova espécie de besouro na Amazônia",
    "Prefeitura anuncia concurso para cem vagas de professor",
    "Novo chip promete dobrar a autonomia de baterias",
    "Ingressos para a final da Copa esgotam em duas horas",
    "ONU reúne 190 países para novo acordo climático",
    "Anvisa aprova novo medicamento contra a obesidade",
    "Polícia prende quadrilha que clonava cartões em caixas eletrônicos",
    "Frigorífico é interditado após denúncias de trabalho análogo à escravidão",
    "Museu reabre ala reformada com acervo de arte sacra",
    "Chuva de meteoros ilumina o céu do interior paulista",
    "Novo terminal de ônibus interestaduais é inaugurado",
    "Pesquisadores da USP criam teste rápido para dengue",
    "Rodovia federal tem trecho interditado após deslizamento",
    "Prefeitura lança aplicativo para denunciar buracos nas ruas",
    "Feira de adoção reúne mais de mil pessoas no parque municipal",
    "Hospital universitário amplia número de leitos de UTI",
    "Festival de música reúne quarenta mil pessoas na orla",
    "Metrô bate recorde de passageiros em um único dia",
    "Setor hoteleiro registra ocupação de noventa por cento no reveillon",
    "Defesa Civil emite alerta para onda de calor na próxima semana",
    "Voo internacional é desviado por mau tempo",
    "Estudantes de escola pública conquistam medalha em olimpíada de matemática",
    "Farmácias passam a oferecer teste gratuito de HIV e hepatite",
    "Conselho tutelar aplica advertência a pais por falta de vacinas",
    "Servidores de saúde encerram greve após acordo salarial",
    "Construção do novo viaduto entra na reta final",
    "Justiça absolve prefeito em processo por licitação",
    "Ciclovia da orla ganha novo trecho de quatro quilômetros",
    "Orquestra sinfônica abre temporada com concerto gratuito",
    "Exportações de suco de laranja crescem quinze por cento",
    "Sindicato e empresas fecham acordo que repõe pérdidas salariais".replace("pérdidas", "perdas"),
  ]
  for (const [index, title] of fillerTitles.entries()) {
    push(
      title,
      `https://grande.example.invalid/noticia/item-${index}?id=${100 + index}`,
      100 + index,
      short(
        `Matéria normal ${index + 1} do portal, com conteúdo próprio sobre o assunto anunciado no título.`,
      ),
    )
  }
  // 1 uncertain-band entry (id 5062): its L3 score lands in [0.35, 0.70) but below the 0.57
  // threshold, so L3 alone does not badge it — only the mocked LLM review confirms it
  // (FEED-TRIAGE-11). The "Veja ..." entries are also in the band and must be cleared by it.
  push(
    "Entenda o que muda para o seu bolso nesta semana",
    "https://grande.example.invalid/noticia/bolso?id=200",
    48,
    short("Especialistas explicam as mudanças que começam a valer na próxima segunda-feira."),
  )
  return { feed, entries }
}

// Feed triage low-vocabulary regression dataset (`/__e2e/triage-lowvocab`): 150 DISTINCT short
// entries whose bodies are the OLD mock content — the shared filler repeated (>= 80 words, so a
// SimHash exists) plus a tiny code fragment, i.e. a small shared vocabulary (~15 distinct tokens).
// Before the SimHash guards, all 150 SimHashes sat within Hamming 3 and the whole view collapsed
// into one repeated group. Titles use the pairwise-Dice-0.5 pattern, so no title rule can group
// them either: only the SimHash content rule could, and it must not.
const TRIAGE_LOWVOCAB_FEED_ID = 91
const buildTriageLowVocabDataset = (now) => {
  const feed = {
    id: TRIAGE_LOWVOCAB_FEED_ID,
    user_id: 1,
    title: "Boletim do Tribunal",
    site_url: "https://tribunal.example.invalid",
    feed_url: "https://tribunal.example.invalid/rss",
    checked_at: new Date(now).toISOString(),
    parsing_error_count: 0,
    parsing_error_message: "",
    disabled: false,
    hide_globally: false,
    category: defaultCategories[0],
    icon: null,
  }
  const stamp = (minutesAgo) => new Date(now - minutesAgo * MINUTE).toISOString()
  const entries = Array.from({ length: 150 }, (_, offset) => {
    const index = offset + 1
    const published = stamp(index * 3)
    // The OLD low-vocabulary body: shared filler only (plus the per-index code line).
    const content = `<p>${filler.repeat(3)}</p><h2>Subtítulo</h2><p>${filler.repeat(8)}</p><blockquote>${filler}</blockquote><pre><code>const x = ${index}\nconsole.log(x)</code></pre><p>${filler.repeat(6)}</p>`
    return {
      id: 6000 + offset,
      user_id: 1,
      feed_id: feed.id,
      status: "unread",
      hash: `lv${index}`,
      title: `Comum alfa beta gama delta u${index}a u${index}b u${index}c u${index}d u${index}e boletim ${index}`,
      url: `https://tribunal.example.invalid/boletim/${index}`,
      comments_url: "",
      published_at: published,
      created_at: published,
      changed_at: published,
      content,
      author: "Redação",
      share_code: "",
      starred: false,
      reading_time: 2,
      enclosures: [],
      tags: [],
      feed,
    }
  })
  return { feed, entries }
}

const createMockMiniflux = ({ port }) => {
  const imageBase = `http://127.0.0.1:${port}`
  const now = currentNow()
  const defaultFeeds = buildFeeds(now)
  const pristineFeeds = structuredClone(defaultFeeds)
  let categories = defaultCategories
  let feeds = defaultFeeds
  const feedById = (id) => feeds.find((feed) => String(feed.id) === id)
  const defaultEntries = buildEntries(now, defaultFeeds, imageBase)
  let entries = defaultEntries

  // Swaps the whole synthetic account for a named dataset until the next reset.
  const useDataset = (name) => {
    if (name === "morning") {
      const datasetNow = currentNow()
      categories = morningCategories
      feeds = buildMorningFeeds(datasetNow)
      entries = buildMorningEntries(datasetNow, feeds, imageBase)
    } else if (name === "lists") {
      const datasetNow = currentNow()
      categories = morningCategories
      feeds = buildMorningFeeds(datasetNow)
      entries = buildListEntries(datasetNow, feeds, imageBase)
    } else if (name === "immersive") {
      const datasetNow = currentNow()
      categories = morningCategories
      feeds = buildMorningFeeds(datasetNow)
      entries = buildImmersiveEntries(datasetNow, feeds, imageBase)
    } else if (name === "not-news") {
      const datasetNow = currentNow()
      categories = notNewsCategories
      feeds = buildNotNewsFeeds(datasetNow)
      entries = buildNotNewsEntries(datasetNow, feeds, imageBase)
    } else if (name === "sidebar") {
      const datasetNow = currentNow()
      categories = sidebarCategories
      feeds = buildSidebarFeeds(datasetNow)
      entries = buildEntries(datasetNow, feeds, imageBase)
    }
  }
  const faults = {}
  const hits = []
  const mutations = []
  const feedUpdates = []
  // What a refresh of a feed does to its error: "clear" (the feed recovers) or "keep" (it fails again).
  const refreshOutcomes = {}
  let mode = "ok"
  // Discover stand-in: "ok", "stale", "empty" or "error"; requests are recorded with their query.
  let discoverMode = "ok"
  const discoverRequests = []
  // Story ranker stand-in (the sidecar behind /api/story-candidates/): the profile list mode
  // ("ok" or "hosted-unavailable") and every rank request body, recorded for the specs.
  let storyProfilesMode = "ok"
  const storyRankRequests = []
  // Near-duplicates stand-in: an optional scripted pair list ("a:b:cosine,...") a scenario sets via
  // /__e2e/nearduppairs, plus every request the stand-in received (entry count and ids).
  let nearDupScriptedPairs = null
  const nearDupRequests = []
  // Affinity stand-in (prominence phase 2b): an optional scripted score list ("id:cosine,...") a
  // scenario sets via /__e2e/affinityscores, plus every request the stand-in received (the sent
  // candidate ids and the sent history rows with their titles).
  let affinityScriptedScores = null
  const affinityRequests = []
  // Triage-review stand-in: "ok" (answers verdicts) or "unavailable" (available:false, the default,
  // so scenarios that do not exercise the review see unchanged marks). Requests are recorded.
  let triageReviewMode = "unavailable"
  const triageReviewRequests = []
  // Same-story stand-in (POST /api/story-candidates/v1/same-story): defaults to "off" (200
  // INDEX_OFF, so existing scenarios never see unexpected pills or console errors).
  let sameStoryMode = "off"
  let sameStoryData = null
  let sameStoryDelayMs = 0
  const sameStoryRequests = []
  // Miniflux's own discovery and subscribe calls that Follow makes: what POST /v1/discover answers
  // ("one", "many", "none" or "error") and what was asked and subscribed.
  let followMode = "one"
  const followDiscoveries = []
  const feedPosts = []
  let nextFeedId = 1000
  // The saved-links import stand-in: what POST /v1/feeds/{id}/entries/import answers ("ok",
  // "refused": 400 for every import, "error": 500), what fetch-content answers ("ok", "fail" or
  // "empty") and the addresses removed before (tombstoned: 400). Every import is recorded.
  let importMode = "ok"
  let fetchContentMode = "ok"
  const tombstonedUrls = new Set()
  const importPosts = []
  let nextImportId = 5000

  const reset = () => {
    for (const key of Object.keys(faults)) {
      delete faults[key]
    }
    mode = "ok"
    discoverMode = "ok"
    discoverRequests.length = 0
    storyProfilesMode = "ok"
    storyRankRequests.length = 0
    nearDupScriptedPairs = null
    nearDupRequests.length = 0
    affinityScriptedScores = null
    affinityRequests.length = 0
    triageReviewMode = "unavailable"
    triageReviewRequests.length = 0
    sameStoryMode = "off"
    sameStoryData = null
    sameStoryDelayMs = 0
    sameStoryRequests.length = 0
    followMode = "one"
    followDiscoveries.length = 0
    feedPosts.length = 0
    importMode = "ok"
    fetchContentMode = "ok"
    tombstonedUrls.clear()
    importPosts.length = 0
    defaultFeeds.length = pristineFeeds.length
    categories = defaultCategories
    feeds = defaultFeeds
    entries = defaultEntries
      .filter((entry) => entry.id < INJECTED_ID_BASE)
      .map((entry) => ({ ...entry, status: "unread", starred: entry.id % 13 === 0 }))
    hits.length = 0
    mutations.length = 0
    feedUpdates.length = 0
    for (const key of Object.keys(refreshOutcomes)) {
      delete refreshOutcomes[key]
    }
    for (const [index, feed] of defaultFeeds.entries()) {
      Object.assign(feed, structuredClone(pristineFeeds[index]), {
        checked_at: new Date(currentNow()).toISOString(),
      })
    }
  }

  // Puts one feed into a health state: error (with a provider message and failure count), paused
  // (disabled), stale (checked nine days ago) or ok.
  const seedFeed = (feedId, { state, message, count, refresh }) => {
    const feed = feeds.find(({ id }) => id === feedId)
    if (!feed) {
      return
    }
    if (state === "error") {
      Object.assign(feed, {
        parsing_error_count: count,
        parsing_error_message: message,
        disabled: false,
      })
    } else if (state === "paused") {
      feed.disabled = true
    } else if (state === "stale") {
      feed.checked_at = new Date(currentNow() - 9 * 24 * 60 * MINUTE).toISOString()
    } else if (state === "ok") {
      Object.assign(feed, { parsing_error_count: 0, parsing_error_message: "", disabled: false })
    }
    if (refresh) {
      refreshOutcomes[feedId] = refresh
    }
  }

  const FEED_FIELDS = {
    title: "title",
    site_url: "site_url",
    feed_url: "feed_url",
    hide_globally: "hide_globally",
    disabled: "disabled",
    crawler: "crawler",
  }

  const updateFeed = (feed, payload) => {
    for (const [field, key] of Object.entries(FEED_FIELDS)) {
      if (payload[field] !== undefined) {
        feed[key] = payload[field]
      }
    }
    const category = categories.find(({ id }) => id === payload.category_id)
    if (category) {
      feed.category = category
    }
  }

  const refreshFeed = (feed) => {
    feed.checked_at = new Date(currentNow()).toISOString()
    if (refreshOutcomes[feed.id] === "keep") {
      feed.parsing_error_count += 1
    } else {
      Object.assign(feed, { parsing_error_count: 0, parsing_error_message: "" })
    }
  }

  // Optional per-scenario shaping: a shared `title`, a 1-based `feed`, and an `age` in minutes
  // (spaced by one second per entry so the order is deterministic), `starred`, `status` and a shared
  // article `url`. Defaults keep the old shape.
  const inject = (
    count,
    { title, feedId = 1, age = 0, starred = false, status = "unread", url } = {},
  ) => {
    const feed = feeds[feedId - 1] ?? feeds[0]
    for (let index = 0; index < count; index += 1) {
      const id = INJECTED_ID_BASE + entries.length // it grows with each: no id comes twice
      const stamp = new Date(currentNow() - age * MINUTE - (title ? index * 1000 : 0)).toISOString()
      entries.unshift({
        id,
        user_id: 1,
        feed_id: feed.id,
        status,
        hash: `n${id}`,
        title: title ?? `NOVA ${id}`,
        url: url ?? `https://x.invalid/${id}`,
        published_at: stamp,
        created_at: stamp,
        changed_at: stamp,
        content: "<p>nova</p>",
        author: "a",
        share_code: "",
        starred,
        reading_time: 1,
        enclosures: [],
        tags: [],
        feed,
      })
    }
  }

  const state = () => ({
    read: entries.filter((entry) => entry.status === "read").map((entry) => entry.id),
    unread: entries.filter((entry) => entry.status === "unread").length,
    starred: entries.filter((entry) => entry.starred).map((entry) => entry.id),
    hits: hits.toSpliced(0, Math.max(0, hits.length - 60)),
    mutations: [...mutations],
    feedUpdates: [...feedUpdates],
    discoverRequests: [...discoverRequests],
    storyRankRequests: [...storyRankRequests],
    nearDupRequests: [...nearDupRequests],
    affinityRequests: [...affinityRequests],
    triageReviewRequests: [...triageReviewRequests],
    sameStoryRequests: [...sameStoryRequests],
    followDiscoveries: [...followDiscoveries],
    feedPosts: [...feedPosts],
    importPosts: [...importPosts],
  })

  const control = (url, response) => {
    const { pathname, searchParams } = url
    if (pathname === "/__e2e/reset") {
      reset()
    } else if (pathname === "/__e2e/fault") {
      faults[searchParams.get("target")] = searchParams.get("kind")
    } else if (pathname === "/__e2e/mode") {
      mode = searchParams.get("mode")
    } else if (pathname === "/__e2e/feed") {
      seedFeed(Number(searchParams.get("id")), {
        state: searchParams.get("state"),
        message: searchParams.get("message") ?? "",
        count: Number(searchParams.get("count") ?? 3),
        refresh: searchParams.get("refresh") ?? undefined,
      })
    } else if (pathname === "/__e2e/rename") {
      // Renames one feed until the next reset (list-title scenarios need real long source names).
      const feed = feeds.find(({ id }) => id === Number(searchParams.get("id")))
      if (feed && searchParams.get("title")) {
        feed.title = searchParams.get("title")
      }
    } else if (pathname === "/__e2e/discover") {
      discoverMode = searchParams.get("mode") ?? "ok"
    } else if (pathname === "/__e2e/storyprofiles") {
      storyProfilesMode = searchParams.get("mode") ?? "ok"
    } else if (pathname === "/__e2e/nearduppairs") {
      // Scripts the pairs the near-duplicates stand-in answers: ?pairs=9101:9102:0.93,9101:9103:0.9
      // or ?pairs=clear to go back to the computed title-token cosine.
      const raw = searchParams.get("pairs")
      nearDupScriptedPairs =
        raw && raw !== "clear"
          ? raw.split(",").map((item) => {
              const [a, b, cosine] = item.split(":")
              return {
                entry_a_id: Number(a),
                entry_b_id: Number(b),
                cosine: Number(cosine),
              }
            })
          : null
    } else if (pathname === "/__e2e/affinityscores") {
      // Scripts the scores the affinity stand-in answers: ?scores=8001:0.93,8002:0.6 or
      // ?scores=clear to go back to the computed title-token cosine.
      const raw = searchParams.get("scores")
      affinityScriptedScores =
        raw && raw !== "clear"
          ? raw.split(",").map((item) => {
              const [id, cosine] = item.split(":")
              return { id: Number(id), max_cosine: Number(cosine) }
            })
          : null
    } else if (pathname === "/__e2e/triage-review") {
      triageReviewMode = searchParams.get("mode") ?? "ok"
    } else if (pathname === "/__e2e/samestory") {
      sameStoryMode = searchParams.get("mode") ?? "off"
      sameStoryDelayMs = Number(searchParams.get("delayMs") ?? 0)
      const rawData = searchParams.get("data")
      sameStoryData = rawData ? JSON.parse(rawData) : null
    } else if (pathname === "/__e2e/follow") {
      followMode = searchParams.get("mode") ?? "one"
    } else if (pathname === "/__e2e/savelink") {
      // What POST /v1/feeds/{id}/entries/import answers: "ok", "refused" (400) or "error" (500).
      importMode = searchParams.get("mode") ?? "ok"
    } else if (pathname === "/__e2e/fetchcontent") {
      // What GET /v1/entries/{id}/fetch-content answers: "ok", "fail" (500) or "empty" (no text).
      fetchContentMode = searchParams.get("mode") ?? "ok"
    } else if (pathname === "/__e2e/tombstone") {
      // Marks an address as removed before: the import answers 400 for it, as Miniflux does.
      const url = searchParams.get("url")
      if (url) {
        tombstonedUrls.add(url)
      }
    } else if (pathname === "/__e2e/dataset") {
      useDataset(searchParams.get("name"))
    } else if (pathname === "/__e2e/triage") {
      const dataset = buildTriageDataset(currentNow())
      feeds = [...defaultFeeds, dataset.feed]
      entries = dataset.entries
    } else if (pathname === "/__e2e/triage-lowvocab") {
      const dataset = buildTriageLowVocabDataset(currentNow())
      feeds = [...defaultFeeds, dataset.feed]
      entries = dataset.entries
    } else if (pathname === "/__e2e/inject") {
      inject(Number(searchParams.get("count") ?? 3), {
        title: searchParams.get("title") ?? undefined,
        feedId: Number(searchParams.get("feed") ?? 1),
        age: Number(searchParams.get("age") ?? 0),
        starred: searchParams.get("starred") === "true",
        status: searchParams.get("status") ?? "unread",
        url: searchParams.get("url") ?? undefined,
      })
    }
    send(response, 200, { faults, mode, state: state() })
  }

  const faultFor = (request, url) => {
    const { pathname } = url
    let target
    if (pathname === "/v1/entries" && request.method === "PUT") {
      target = "status-mutation"
    } else if (pathname === "/v1/entries") {
      target = "entries"
    } else if (pathname === "/v1/feeds") {
      target = "feeds"
    } else if (pathname === "/v1/feeds/counters") {
      target = "counters"
    } else if (pathname === "/v1/me") {
      target = "me"
    } else if (pathname.startsWith("/v1/entries/") && request.method === "GET") {
      target = "entry"
    } else if (pathname === "/api/story-candidates/v1/near-duplicates") {
      target = "near-duplicates"
    } else if (pathname === "/api/story-candidates/v1/affinity") {
      target = "affinity"
    } else if (pathname === "/api/story-candidates/v1/triage-review") {
      target = "triage-review"
    }
    return target ? { target, kind: faults[target] } : {}
  }

  const applyFault = (response, url, { target, kind }) => {
    const query = url.searchParams
    const requestedEntryId = url.pathname.match(/^\/v1\/entries\/(\d+)$/)?.[1]
    switch (kind) {
      case "500": {
        if (target === "status-mutation") {
          return false
        }
        send(response, 500, { error_message: "boom" })
        return true
      }
      case "secret500": {
        send(response, 500, {
          error_message:
            "Bearer synthetic-secret https://user:password@mock.invalid/path?token=synthetic-secret",
        })
        return true
      }
      case "401": {
        send(response, 401, { error_message: "Access Unauthorized" })
        return true
      }
      case "403": {
        send(response, 403, { error_message: "Access Forbidden" })
        return true
      }
      case "429": {
        send(response, 429, { error_message: "Too many requests" })
        return true
      }
      case "badjson": {
        send(response, 200, "{not json")
        return true
      }
      case "html200": {
        send(response, 200, "<html>proxy login</html>", { "Content-Type": "text/html" })
        return true
      }
      case "empty": {
        send(response, 200, target === "entries" ? { total: 0, entries: [] } : [])
        return true
      }
      case "missing": {
        send(response, 200, { total: 2 })
        return true
      }
      case "emptyobject": {
        send(response, 200, {})
        return true
      }
      case "missingstatus": {
        const entry = entries.find(({ id }) => String(id) === requestedEntryId) ?? entries[0]
        const { status: _status, ...malformedEntry } = entry
        send(response, 200, malformedEntry)
        return true
      }
      case "missingstarred": {
        const entry = entries.find(({ id }) => String(id) === requestedEntryId) ?? entries[0]
        const { starred: _starred, ...malformedEntry } = entry
        send(response, 200, malformedEntry)
        return true
      }
      case "nullcontent": {
        const list = filterEntries(query, entries, entries).entries.map((entry) => ({
          ...entry,
          content: null,
          title: null,
        }))
        send(response, 200, { total: list.length, entries: list })
        return true
      }
      case "dup": {
        const result = filterEntries(query, entries, entries)
        send(response, 200, {
          total: result.total,
          entries: [...result.entries, ...result.entries.slice(0, 5)],
        })
        return true
      }
      case "slow": {
        setTimeout(() => {
          send(response, 200, target === "entries" ? filterEntries(query, entries, entries) : [])
        }, SLOW_RESPONSE_MS)
        return true
      }
      case "hang": {
        // Never answers at all: the client must bound the wait on its own (AbortController).
        return true
      }
      default: {
        return false
      }
    }
  }

  const counters = () => {
    const unreads = {}
    const reads = {}
    for (const feed of feeds) {
      unreads[feed.id] = entries.filter(
        (entry) => entry.feed_id === feed.id && entry.status === "unread",
      ).length
      reads[feed.id] = entries.filter(
        (entry) => entry.feed_id === feed.id && entry.status === "read",
      ).length
    }
    return { reads, unreads }
  }

  const route = async (request, response, url) => {
    const { pathname, searchParams } = url
    const entryMatch = pathname.match(/^\/v1\/entries\/(\d+)$/)
    const fetchContentMatch = pathname.match(/^\/v1\/entries\/(\d+)\/fetch-content$/)
    const feedImportMatch = pathname.match(/^\/v1\/feeds\/(\d+)\/entries\/import$/)
    const categoryMatch = pathname.match(/^\/v1\/categories\/(\d+)\/entries$/)
    const feedMatch = pathname.match(/^\/v1\/feeds\/(\d+)\/entries$/)
    const feedRefreshMatch = pathname.match(/^\/v1\/feeds\/(\d+)\/refresh$/)
    const feedItemMatch = pathname.match(/^\/v1\/feeds\/(\d+)$/)

    if (pathname === "/api/story-candidates/v1/near-duplicates" && request.method === "POST") {
      // Stand-in for the ranker sidecar: set-based "cosine" of normalized title tokens, same-feed
      // pairs included, 72 h window, top 400. Raw pairs are reported down to the 0.85 review
      // floor; the echoed near_dup_min_cosine (0.92) is the grouping threshold the client applies.
      const payload = JSON.parse((await readBody(request)) || "{}")
      const list = Array.isArray(payload.entries) ? payload.entries : []
      const idsInPayload = new Set(list.map((entry) => Number(entry?.id)))
      nearDupRequests.push({
        entries: list.length,
        ids: [...idsInPayload].toSorted((a, b) => a - b),
        apiKey: request.headers["x-miniflux-api-key"] ?? null,
        // Prominence's phase-2a pairs calls carry this marker header (src/utils/prominence/
        // server-pairs.js); feed triage's L2 calls do not.
        prominence: request.headers["x-newsflux-prominence-pairs"] === "1",
      })
      let pairs = []
      if (nearDupScriptedPairs) {
        // A scripted scenario answers exactly the scripted pairs whose entries are in the payload.
        pairs = nearDupScriptedPairs.filter(
          (pair) => idsInPayload.has(pair.entry_a_id) && idsInPayload.has(pair.entry_b_id),
        )
      } else {
        const tokenSet = (title) =>
          new Set(
            String(title ?? "")
              .normalize("NFKD")
              .replaceAll(/[\u0300-\u036F]/g, "")
              .toLowerCase()
              .match(/[a-z0-9]+/g),
          )
        const windowMs = 72 * 60 * 60 * 1000
        for (let i = 0; i < list.length; i += 1) {
          for (let j = i + 1; j < list.length; j += 1) {
            const a = list[i]
            const b = list[j]
            const ta = Date.parse(a?.published_at ?? "")
            const tb = Date.parse(b?.published_at ?? "")
            if (Math.abs(ta - tb) > windowMs) {
              continue
            }
            const setA = tokenSet(a?.title)
            const setB = tokenSet(b?.title)
            if (setA.size === 0 || setB.size === 0) {
              continue
            }
            let shared = 0
            for (const token of setA) {
              if (setB.has(token)) {
                shared += 1
              }
            }
            const cosine = shared / Math.sqrt(setA.size * setB.size)
            if (cosine >= 0.85) {
              const [entryAId, entryBId] = [Number(a.id), Number(b.id)].toSorted((x, y) => x - y)
              pairs.push({ entry_a_id: entryAId, entry_b_id: entryBId, cosine })
            }
          }
        }
      }
      pairs.sort((left, right) => right.cosine - left.cosine || left.entry_a_id - right.entry_a_id)
      send(response, 200, {
        pairs: pairs.slice(0, 400),
        model: { candidate_k: 250 },
        near_dup_min_cosine: 0.92,
        persistent_state: false,
      })
    } else if (pathname === "/api/story-candidates/v1/affinity" && request.method === "POST") {
      // Stand-in for the ranker sidecar's POST /v1/affinity (prominence phase 2b): per-candidate
      // max cosine to any history title, same-id history rows excluded. A scenario can script the
      // scores via /__e2e/affinityscores; otherwise the token-set cosine of the titles is used.
      // Titles only, like the real endpoint. The payload is validated EXACTLY like
      // services/story_ranker/core.py normalize_title_items (limits, types, id rules, title length
      // in code points), so e2e can never pass what production rejects; violations answer
      // 400 + reason_code like the sidecar.
      const rawBody = await readBody(request)
      const payload = JSON.parse(rawBody || "{}")
      // Python rejects an integral float id (1.0) too; JSON.parse cannot tell 1 from 1.0, so the
      // raw text is scanned for a float/exponent id literal — matching core.py exactly.
      const floatIdLiteral = /"id"\s*:\s*-?(?:\d+\.\d+|\d+[eE][+-]?\d+)/.test(rawBody ?? "")
      const validateTitleItems = (items, field, maxItems, idRequired) => {
        const label = field.toUpperCase()
        if (!Array.isArray(items)) {
          return { reason_code: `${label}_INVALID`, detail: `${field} must be a list` }
        }
        if (items.length > maxItems) {
          return {
            reason_code: `${label}_TOO_MANY`,
            detail: `${field} must contain at most ${maxItems} items`,
          }
        }
        const seen = new Set()
        for (const item of items) {
          if (typeof item !== "object" || item === null || Array.isArray(item)) {
            return { reason_code: `${label}_INVALID`, detail: `${field} must contain objects` }
          }
          // "id" in item, not item.get: an explicit "id": null is rejected, only an ABSENT key
          // means the row has no id (exactly like core.py normalize_title_items).
          if (!Object.hasOwn(item, "id") && idRequired) {
            return { reason_code: "ID_INVALID", detail: `${field} id must be a positive integer` }
          }
          if (
            Object.hasOwn(item, "id") &&
            (floatIdLiteral ||
              typeof item.id !== "number" ||
              !Number.isInteger(item.id) ||
              item.id <= 0)
          ) {
            return { reason_code: "ID_INVALID", detail: `${field} id must be a positive integer` }
          }
          const { title } = item
          if (typeof title !== "string" || !title.trim()) {
            return {
              reason_code: "TITLE_INVALID",
              detail: `${field} title must be a non-empty string`,
            }
          }
          if ([...title].length > 300) {
            return {
              reason_code: "TITLE_TOO_LONG",
              detail: `${field} title must be at most 300 characters`,
            }
          }
          if (Object.hasOwn(item, "id")) {
            if (seen.has(item.id)) {
              return { reason_code: "ID_NOT_UNIQUE", detail: `${field} ids must be unique` }
            }
            seen.add(item.id)
          }
        }
        return null
      }
      const candidatesError = validateTitleItems(payload.candidates, "candidates", 200, true)
      const historyError = candidatesError
        ? null
        : validateTitleItems(payload.history, "history", 100, false)
      const validationError = candidatesError ?? historyError
      if (validationError) {
        send(response, 400, { error: "invalid_request", ...validationError })
        return
      }
      const { candidates } = payload
      const { history } = payload
      const candidateIds = new Set(candidates.map((c) => Number(c.id)))
      affinityRequests.push({
        candidates: candidates.length,
        candidateIds: [...candidateIds].toSorted((a, b) => a - b),
        // Recorded as received: an id-less row has NO id key (an explicit null would have been
        // rejected above), so e2e can assert the wire contract exactly.
        history: history.map((h) =>
          Object.hasOwn(h, "id")
            ? { id: Number(h.id), title: String(h?.title ?? "") }
            : { title: String(h?.title ?? "") },
        ),
        apiKey: request.headers["x-miniflux-api-key"] ?? null,
        // Prominence's phase-2b affinity calls carry this marker header (src/utils/prominence/
        // server-affinity.js).
        prominence: request.headers["x-newsflux-prominence-affinity"] === "1",
      })
      let scores = []
      if (affinityScriptedScores) {
        // A scripted scenario answers exactly the scripted scores whose candidates are in the payload.
        scores = affinityScriptedScores
          .filter((row) => candidateIds.has(row.id))
          .map((row) => ({ id: row.id, max_cosine: row.max_cosine }))
      } else {
        const tokenSet = (title) =>
          new Set(
            String(title ?? "")
              .normalize("NFKD")
              .replaceAll(/[\u0300-\u036F]/g, "")
              .toLowerCase()
              .match(/[a-z0-9]+/g),
          )
        scores = candidates.map((candidate) => {
          const id = Number(candidate?.id)
          const setC = tokenSet(candidate?.title)
          let best = 0
          if (setC.size > 0) {
            for (const row of history) {
              if (Number(row?.id) === id) {
                continue // same-id exclusion
              }
              const setH = tokenSet(row?.title)
              if (setH.size === 0) {
                continue
              }
              let shared = 0
              for (const token of setC) {
                if (setH.has(token)) {
                  shared += 1
                }
              }
              best = Math.max(best, shared / Math.sqrt(setC.size * setH.size))
            }
          }
          return { id, max_cosine: best }
        })
      }
      send(response, 200, {
        scores,
        model: { candidate_k: 250 },
        persistent_state: false,
      })
    } else if (pathname === "/api/story-candidates/v1/triage-review" && request.method === "POST") {
      // Stand-in for POST /v1/triage-review: titles only, <= 40 items, verdicts per item. In
      // "ok" mode a clickbait item is confirmed when its title carries a bait marker the L3
      // model alone scored inside the uncertain band (the "Entenda ..." entry); everything else
      // is cleared. dup_pair items are confirmed (same event) — the client's vetoes still apply.
      const payload = JSON.parse((await readBody(request)) || "{}")
      const items = Array.isArray(payload.items) ? payload.items : []
      triageReviewRequests.push({
        items: items.length,
        kinds: [...new Set(items.map((item) => item?.kind))],
        titlesOnly: items.every((item) =>
          Object.keys(item ?? {}).every((key) =>
            ["id", "feed_id", "kind", "title", "pair_title"].includes(key),
          ),
        ),
        apiKey: request.headers["x-miniflux-api-key"] ?? null,
      })
      if (request.headers["x-miniflux-api-key"] !== "e2e-token") {
        send(response, 401, { error: "unauthenticated" })
        return
      }
      if (triageReviewMode !== "ok") {
        send(response, 200, {
          available: false,
          reason_code: "TRIAGE_LLM_NOT_CONFIGURED",
          verdicts: [],
          persistent_state: false,
        })
        return
      }
      const verdicts = items.map((item) => {
        if (item?.kind === "dup_pair") {
          return { id: item.id, kind: "dup_pair", verdict: "confirm", signals: ["same_event"] }
        }
        const bait = /\bentenda\b|\btruque\b|\bdescubra o que\b/i.test(String(item?.title ?? ""))
        return {
          id: item.id,
          kind: "clickbait",
          verdict: bait ? "confirm" : "clear",
          signals: bait ? ["curiosity_gap"] : [],
        }
      })
      send(response, 200, {
        available: true,
        verdicts,
        reason_code: null,
        persistent_state: false,
      })
    } else if (pathname === "/api/story-candidates/v1/same-story" && request.method === "POST") {
      const rawBody = await readBody(request)
      const payload = JSON.parse(rawBody || "{}")
      const floatIdLiteral = /(?:\d+\.\d+|\d+[eE][+-]?\d+)/.test(rawBody ?? "")
      const bodyKeys =
        payload && typeof payload === "object" && !Array.isArray(payload)
          ? Object.keys(payload)
          : []
      const ids = Array.isArray(payload?.ids) ? payload.ids : null
      const validIds =
        bodyKeys.length === 1 &&
        bodyKeys[0] === "ids" &&
        ids !== null &&
        ids.length > 0 &&
        ids.length <= 500 &&
        !floatIdLiteral &&
        ids.every((id) => typeof id === "number" && Number.isSafeInteger(id) && id > 0) &&
        new Set(ids).size === ids.length
      if (!validIds) {
        send(response, 400, { reason_code: "IDS_INVALID" })
        return
      }
      sameStoryRequests.push({
        ids: [...ids],
        apiKey: request.headers["x-miniflux-api-key"] ?? null,
        bodyKeys,
      })
      if (request.headers["x-miniflux-api-key"] !== "e2e-token") {
        send(response, 401, { error: "unauthenticated" })
        return
      }
      if (sameStoryDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, sameStoryDelayMs))
        if (response.destroyed || response.writableEnded) {
          return
        }
      }
      if (sameStoryMode === "403") {
        send(response, 403, { error: "forbidden" })
      } else if (sameStoryMode === "404") {
        send(response, 404, { error: "not_found" })
      } else if (sameStoryMode === "starting") {
        send(response, 200, { available: false, reason_code: "INDEX_STARTING" })
      } else if (sameStoryMode === "garbage") {
        send(response, 200, sameStoryData ?? "{not json")
      } else if (sameStoryMode === "ok") {
        const idSet = new Set(ids)
        const stories = {}
        for (const [idStr, story] of Object.entries(sameStoryData?.stories ?? {})) {
          if (idSet.has(Number(idStr))) {
            const entry = entries.find(({ id }) => id === Number(idStr))
            stories[idStr] = {
              feed_id: entry?.feed_id,
              published_at: entry?.published_at,
              ...story,
            }
          }
        }
        const pending = (sameStoryData?.pending ?? []).filter((id) => idSet.has(id))
        send(response, 200, {
          available: true,
          complete: sameStoryData?.complete ?? true,
          stories,
          pending,
          persistent_state: false,
        })
      } else {
        send(response, 200, { available: false, reason_code: "INDEX_OFF" })
      }
    } else if (pathname.startsWith("/api/story-candidates/")) {
      // Only the near-duplicates and affinity routes are mocked; /v1/rank stays unavailable
      // (fail-open), like the E2E deployment without the sidecar.
      send(response, 503, { error: "model_unavailable" })
    } else if (pathname === "/api/discover/v1/headlines") {
      const region = searchParams.get("region")
      const topic = searchParams.get("topic")
      discoverRequests.push({
        region,
        topic,
        editions: searchParams.get("editions"),
        apiKey: request.headers["x-miniflux-api-key"] ?? null,
      })
      if (request.headers["x-miniflux-api-key"] !== "e2e-token") {
        send(response, 401, { error: "unauthorized" })
      } else if (discoverMode === "error") {
        send(response, 503, { error: "unavailable" })
      } else {
        const payload = discoverHeadlines({
          region,
          topic,
          editions: searchParams.get("editions"),
          stale: discoverMode === "stale",
        })
        send(response, 200, discoverMode === "empty" ? { ...payload, items: [] } : payload)
      }
    } else if (pathname === "/api/story-candidates/v1/profiles") {
      // The story ranker's profile list, as the sidecar's GET /v1/profiles answers it.
      if (request.headers["x-miniflux-api-key"] === "e2e-token") {
        const hostedUnavailable = storyProfilesMode === "hosted-unavailable"
        send(response, 200, {
          default: "qwen-local",
          profiles: [
            {
              id: "qwen-local",
              label: "Qwen (local)",
              locality: "local",
              available: true,
              calibration: {
                status: "calibrated",
                dataset: "R3C holdout",
                date: "2026-10-24",
                precision_at_10: 0.9,
                precision_at_20: 0.6,
              },
              thresholds: {
                min_score: 2.125,
                max_rank: 10,
                min_local_similarity: 0.2,
                near_dup_min_cosine: 0.92,
              },
            },
            {
              id: "mistral-hosted",
              label: "Mistral (hosted)",
              locality: "hosted",
              available: !hostedUnavailable,
              // Machine-readable code only, like the sidecar: the client localizes it.
              ...(hostedUnavailable ? { reason_code: "LITELLM_KEY_MISSING" } : {}),
              calibration: {
                status: "provisional",
                dataset: "R3C holdout (calibrated with the qwen-local profile)",
                date: "2026-12-18",
                precision_at_10: null,
                precision_at_20: null,
              },
              thresholds: {
                min_score: 2.125,
                max_rank: 10,
                min_local_similarity: 0.2,
                near_dup_min_cosine: 0.92,
              },
            },
          ],
        })
      } else {
        send(response, 401, { error: "unauthenticated" })
      }
    } else if (request.method === "POST" && pathname === "/api/story-candidates/v1/rank") {
      // The rank endpoint: records the request body, refuses unknown profiles with
      // PROFILE_UNAVAILABLE (like the sidecar) and otherwise answers a small ranked set.
      const payload = JSON.parse((await readBody(request)) || "{}")
      const entries = Array.isArray(payload.entries) ? payload.entries : []
      storyRankRequests.push({
        profile: typeof payload.profile === "string" ? payload.profile : null,
        entries: entries.length,
        apiKey: request.headers["x-miniflux-api-key"] ?? null,
      })
      if (request.headers["x-miniflux-api-key"] !== "e2e-token") {
        send(response, 401, { error: "unauthenticated" })
        return
      }
      const known = ["qwen-local", "mistral-hosted"]
      const profile =
        typeof payload.profile === "string" && payload.profile ? payload.profile : "qwen-local"
      if (!known.includes(profile)) {
        send(response, 400, {
          error: "profile_unavailable",
          code: "PROFILE_UNAVAILABLE",
          profile,
          reason_code: "UNKNOWN_PROFILE",
        })
        return
      }
      const candidates = []
      for (let index = 0; index + 1 < entries.length && candidates.length < 250; index += 1) {
        const left = entries[index]
        const right = entries[index + 1]
        if (!left?.id || !right?.id || left.feed_id === right.feed_id) {
          continue
        }
        const withinWindow =
          Math.abs(Date.parse(left.published_at) - Date.parse(right.published_at)) <=
          24 * 3600 * 1000
        if (!withinWindow) {
          continue
        }
        candidates.push({
          entry_a_id: Math.min(left.id, right.id),
          entry_b_id: Math.max(left.id, right.id),
          rank: candidates.length + 1,
          qwen_score: 0.9,
          reranker_score: 4,
        })
      }
      send(response, 200, {
        candidates,
        model: {
          candidate_k: 250,
          candidate_generator: "qwen3-embedding:0.6b",
          embedding_backend: "ollama",
          embedding_digest: "ac6da0dfba84a81fdbfbaf330198c33cd77c4cdfc53e8bc50eb581914a15621d",
          embedding_dimension: 1024,
          reranker_backend: "qwen",
          reranker: "Qwen/Qwen3-Reranker-0.6B",
          reranker_revision: "e61197ed45024b0ed8a2d74b80b4d909f1255473",
          scoring: "mean(raw_logit_A_B,raw_logit_B_A)",
        },
        profile,
        thresholds: {
          min_score: 2.125,
          max_rank: 10,
          min_local_similarity: 0.2,
          near_dup_min_cosine: 0.92,
        },
        persistent_state: false,
      })
    } else if (request.method === "POST" && pathname === "/v1/discover") {
      const { url: websiteUrl } = JSON.parse((await readBody(request)) || "{}")
      followDiscoveries.push(websiteUrl)
      const { origin } = new URL(websiteUrl)
      if (followMode === "error") {
        send(response, 500, { error_message: "discovery failed" })
      } else if (followMode === "none") {
        send(response, 404, { error_message: "Unable to find any feed" })
      } else {
        const found = [{ url: `${origin}/rss.xml`, title: "Main feed", type: "rss" }]
        if (followMode === "many") {
          found.push({ url: `${origin}/atom.xml`, title: "Everything", type: "atom" })
        }
        send(response, 200, found)
      }
    } else if (request.method === "POST" && pathname === "/v1/feeds") {
      const payload = JSON.parse((await readBody(request)) || "{}")
      feedPosts.push(payload)
      const id = nextFeedId
      nextFeedId += 1
      const { origin } = new URL(payload.feed_url)
      feeds.push({
        id,
        user_id: 1,
        // The server reads the address once: the holder takes the Atom feed's own title, the
        // others the host. A disabled feed is never polled again, so its check time stays.
        title:
          payload.feed_url === SAVED_LINKS_FEED_URL
            ? SAVED_LINKS_FEED_TITLE
            : new URL(origin).hostname,
        site_url: origin,
        feed_url: payload.feed_url,
        checked_at: new Date(currentNow()).toISOString(),
        parsing_error_count: 0,
        parsing_error_message: "",
        disabled: payload.disabled === true,
        hide_globally: false,
        category: categories.find((category) => category.id === payload.category_id),
        icon: null,
      })
      send(response, 201, { feed_id: id })
    } else if (request.method === "POST" && feedImportMatch) {
      // POST /v1/feeds/{id}/entries/import: 201 {id} when new, 200 {id} when the address is
      // already there, 400 when it was removed before or the source does not exist.
      const feed = feedById(feedImportMatch[1])
      const payload = JSON.parse((await readBody(request)) || "{}")
      importPosts.push({ feedId: feed?.id ?? Number(feedImportMatch[1]), payload })
      if (importMode === "error") {
        send(response, 500, { error_message: "boom" })
        return
      }
      if (!feed || importMode === "refused" || tombstonedUrls.has(payload.url)) {
        send(response, 400, { error_message: "Unable to import entry" })
        return
      }
      const existing = entries.find((entry) => entry.url === payload.url)
      if (existing) {
        send(response, 200, { id: existing.id })
        return
      }
      const id = nextImportId
      nextImportId += 1
      const stamp = new Date(currentNow()).toISOString()
      const entry = {
        id,
        user_id: 1,
        feed_id: feed.id,
        status: payload.status ?? "unread",
        hash: `i${id}`,
        title: payload.title ?? payload.url,
        url: payload.url,
        comments_url: "",
        published_at: stamp,
        created_at: stamp,
        changed_at: stamp,
        content: payload.content ?? "",
        author: payload.author ?? "",
        share_code: "",
        starred: payload.starred === true,
        reading_time: 1,
        enclosures: [],
        tags: [],
        feed,
      }
      entries.unshift(entry)
      send(response, 201, { id })
    } else if (request.method === "GET" && fetchContentMatch) {
      // GET /v1/entries/{id}/fetch-content: brings the text and, with update_content=true, keeps it.
      const entry = entries.find(({ id }) => String(id) === fetchContentMatch[1])
      if (!entry) {
        send(response, 404, { error_message: "Entry not found" })
        return
      }
      if (fetchContentMode === "fail") {
        send(response, 500, { error_message: "boom" })
        return
      }
      if (fetchContentMode === "empty") {
        send(response, 200, { ...entry, content: "" })
        return
      }
      if (searchParams.get("update_content") === "true") {
        entry.content = `<p>Fetched full text of ${entry.title ?? entry.url}.</p><p>${filler.repeat(4)}</p>`
        entry.changed_at = new Date(currentNow()).toISOString()
      }
      send(response, 200, entry)
    } else if (request.method === "PUT" && entryMatch) {
      // PUT /v1/entries/{id}: takes title and content, one entry at a time.
      const payload = JSON.parse((await readBody(request)) || "{}")
      const entry = entries.find(({ id }) => String(id) === entryMatch[1])
      if (!entry) {
        send(response, 404, { error_message: "Entry not found" })
        return
      }
      if (typeof payload.title === "string") {
        entry.title = payload.title
      }
      if (typeof payload.content === "string") {
        entry.content = payload.content
      }
      entry.changed_at = new Date(currentNow()).toISOString()
      send(response, 200, entry)
    } else if (pathname === "/v1/version") {
      send(response, 200, { version: "2.3.2", commit: "mock", build_date: "2026-01-01" })
    } else if (pathname === "/v1/me") {
      send(response, 200, { id: 1, username: "audit", is_admin: false, theme: "dark" })
    } else if (pathname === "/v1/categories") {
      send(
        response,
        200,
        categories.map((category) => ({ ...category, user_id: 1 })),
      )
    } else if (pathname === "/v1/feeds") {
      send(response, 200, feeds)
    } else if (pathname === "/v1/feeds/counters") {
      send(response, 200, counters())
    } else if (pathname.startsWith("/v1/icons/")) {
      send(response, 200, iconPayload(pathname.split("/", 4)[3]))
    } else if (pathname === "/v1/integrations/status") {
      send(response, 200, { has_integrations: false })
    } else if (pathname === "/v1/entries/ids") {
      const result = filterEntries(searchParams, entries, entries)
      send(response, 200, { total: result.total, entry_ids: result.entries.map(({ id }) => id) })
    } else if (request.method === "GET" && entryMatch) {
      const entry = entries.find(({ id }) => String(id) === entryMatch[1])
      if (entry) {
        send(response, 200, entry)
      } else {
        send(response, 404, { error_message: "Entry not found" })
      }
    } else if (request.method === "GET" && pathname === "/v1/entries") {
      send(response, 200, filterEntries(searchParams, entries, entries))
    } else if (request.method === "GET" && categoryMatch) {
      const source = entries.filter((entry) => String(entry.feed.category.id) === categoryMatch[1])
      send(response, 200, filterEntries(searchParams, source, entries))
    } else if (request.method === "GET" && feedMatch) {
      const source = entries.filter((entry) => String(entry.feed_id) === feedMatch[1])
      send(response, 200, filterEntries(searchParams, source, entries))
    } else if (request.method === "PUT" && pathname === "/v1/entries") {
      const payload = JSON.parse((await readBody(request)) || "{}")
      const mutation = {
        entryIds: [...payload.entry_ids],
        status: payload.status,
        outcome: faults["status-mutation"] === "500" ? "rejected" : "applied",
      }
      mutations.push(mutation)
      if (mutation.outcome === "rejected") {
        send(response, 500, { error_message: "mutation rejected by synthetic backend" })
        return
      }
      for (const entry of entries) {
        if (payload.entry_ids.includes(entry.id)) {
          entry.status = payload.status ?? entry.status
          entry.starred = typeof payload.starred === "boolean" ? payload.starred : entry.starred
          // Miniflux moves this time with every change, whoever made it.
          entry.changed_at = new Date(currentNow()).toISOString()
        }
      }
      response.writeHead(204, CORS_HEADERS)
      response.end()
    } else if (request.method === "PUT" && feedRefreshMatch && feedById(feedRefreshMatch[1])) {
      refreshFeed(feedById(feedRefreshMatch[1]))
      response.writeHead(204, CORS_HEADERS)
      response.end()
    } else if (request.method === "GET" && feedItemMatch && feedById(feedItemMatch[1])) {
      send(response, 200, feedById(feedItemMatch[1]))
    } else if (request.method === "PUT" && feedItemMatch && feedById(feedItemMatch[1])) {
      const payload = JSON.parse((await readBody(request)) || "{}")
      const feed = feedById(feedItemMatch[1])
      feedUpdates.push({ id: feed.id, payload })
      updateFeed(feed, payload)
      send(response, 200, feed)
    } else if (request.method === "PUT") {
      response.writeHead(204, CORS_HEADERS)
      response.end()
    } else {
      send(response, 404, { error_message: `mock: unhandled ${pathname}` })
    }
  }

  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://mock")
    if (request.method === "OPTIONS") {
      response.writeHead(204, CORS_HEADERS)
      response.end()
      return
    }
    if (url.pathname.startsWith("/__e2e/")) {
      control(url, response)
      return
    }
    if (url.pathname.startsWith("/img/")) {
      image(url, response)
      return
    }
    if (mode === "down") {
      send(response, 503, { error_message: "mock down" })
      return
    }
    hits.push(`${request.method} ${url.pathname}${url.search}`)
    if (applyFault(response, url, faultFor(request, url))) {
      return
    }
    request.on("error", () => {}) // a client that aborts mid-body must not take the mock down
    void route(request, response, url).catch(() => {
      try {
        send(response, 500, { error_message: "mock: route failed" })
      } catch {
        // the socket is already gone
      }
    })
  })

  keepConnections(server)

  return {
    server,
    listen: () => new Promise((resolve) => server.listen(port, "127.0.0.1", resolve)),
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

export default createMockMiniflux
