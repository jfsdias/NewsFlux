/**
 * "What is not news" dataset (`/__e2e/dataset?name=not-news`): two invented papers whose feeds mix
 * news with offers, lottery draws, tutorials, paid pieces and bait. Some news looks like it is not
 * (a lottery fraud, prices in the economy), and must stay in the list.
 */

const MINUTE = 60_000
export const notNewsCategories = [
  { id: 31, title: "Papers" },
  { id: 32, title: "Shopping" },
]
const feedSpecs = [
  { id: 41, title: "Daily Bulletin", categoryId: 31 },
  { id: 42, title: "Jornal da Orla", categoryId: 31 },
  { id: 43, title: "Bargain Post", categoryId: 32 },
]

// [id, feed, photo, title, section of the address, tags]
const stories = [
  [701, 41, true, "Senate committee approves new limits on bank fees", "politics"],
  [702, 41, false, "Mega Millions winning numbers for Tuesday's drawing", "news"],
  [703, 41, true, "Heavy rain closes two highways in the south; no injuries reported", "weather"],
  [704, 41, true, "These wireless earbuds are 45% off today only", "gear"],
  [705, 41, true, "Police arrest three over lottery ticket fraud", "crime"],
  [706, 41, true, "How to recover a deleted conversation on your phone", "tech"],
  [707, 41, false, "Inflation slows for the third month as food prices ease", "economy"],
  [708, 41, true, "The best robot vacuums under $300 for long hair, thick rugs and stairs", "gear"],
  [709, 41, true, "A port town votes to keep its night ferry for another ten years", "world"],
  [710, 41, true, "Why more families choose modular kitchens", "brand-studio", ["Sponsored"]],
  [711, 41, true, "Museum returns forty carved doors to the village that made them", "culture"],
  [712, 41, false, "You won't believe what this mechanic found under the seat", "viral"],
  [713, 41, true, "Teachers and city hall reach a deal after nine days", "education"],
  [714, 41, true, "Rail strike called off hours before the first train", "transport"],
  [715, 41, false, "Glacier survey finds the ice thinner than the maps say", "science"],
  [721, 42, true, "Câmara aprova novas regras para a venda de remédios", "politica"],
  [722, 42, false, "Mega-Sena, concurso 2.955: veja os números sorteados", "loterias"],
  [723, 42, true, "Polícia prende grupo que fraudava bilhetes de loteria", "policia"],
  [724, 42, true, "Air fryer com 40% de desconto: veja as melhores ofertas do dia", "ofertas"],
  [725, 42, true, "Preço dos alimentos cai pelo terceiro mês seguido", "economia"],
  [726, 42, true, "Como recuperar mensagens apagadas do celular: passo a passo", "tecnologia"],
]
// Every story of this paper is an offer.
const offers = [
  [731, 43, true, "Save $60 on this folding bike at its lowest price yet", "deals"],
  [732, 43, true, "The 9 best travel backpacks we tested this year", "deals"],
  [733, 43, false, "Today's best deals: headphones, lamps and a kettle", "deals"],
]
const BODY =
  "The work began before the light did, and by noon the whole street had something to say about it. Neighbours compared notes and the kettles went on. "

export const buildNotNewsFeeds = (now) =>
  feedSpecs.map(({ id, title, categoryId }) => ({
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
    category: notNewsCategories.find((category) => category.id === categoryId),
    icon: { feed_id: id, icon_id: id },
  }))

export const buildNotNewsEntries = (now, feeds, imageBase) =>
  [...stories, ...offers].map(([id, feedId, hasPhoto, title, section, tags = []], index) => {
    const feed = feeds.find((candidate) => candidate.id === feedId)
    const published = new Date(now - (index + 1) * 9 * MINUTE).toISOString()
    const figure = hasPhoto
      ? `<figure><img src="${imageBase}/img/photo/${id}.png" width="640" height="400" alt="Illustration ${id}"></figure>`
      : ""
    return {
      id,
      user_id: 1,
      feed_id: feedId,
      status: "unread",
      hash: `n${id}`,
      title,
      url: `https://feed${feedId}.example.invalid/${section}/story-${id}`,
      comments_url: "",
      published_at: published,
      created_at: published,
      changed_at: published,
      content: `${figure}<p>${BODY.repeat(2)}Item ${id}.</p>`,
      author: "Desk",
      share_code: "",
      starred: false,
      reading_time: 3,
      enclosures: [],
      tags,
      feed,
    }
  })
