// The rules that tell what is not news, by kind. Data only: detect.js reads them. Every pattern runs
// on folded text (lower case, no accents), so it is written that way. A rule is added with an
// example of what it catches and a news item it must leave alone in research/not-news/examples.jsonl.

const words = (text) => text.trim().split(/\s+/u)

/** What an item can be instead of news, the first one that fits wins. */
export const NOT_NEWS_KINDS = Object.freeze(["sponsored", "lottery", "deal", "guide", "clickbait"])

// A folder of the address that holds one kind of item, on any site. Whole folder names only: the
// last part of an address is the story's own name, and "loterias" there may be a story about them.
export const SECTIONS = Object.freeze({
  sponsored: words(`
    especial-publicitario publieditorial publieditoriais branded-content branded brand-content
    conteudo-de-marca conteudo-patrocinado conteudos-patrocinados patrocinado patrocinados publi
    informe-publicitario informe-especial conteudo-publicitario publicidade-legal estudio-folha
    estudiofolha brandstudio brand-studio brandvoice sponsored sponsor-content sponsored-content
    sponsored-post partner-content partnercontent partners-content paid-post paid-content paidpost
    paid-program advertorial advertorials ad press-release press-releases dino releases-dino
    contenido-patrocinado
  `),
  lottery: words(`
    loterias loteria resultado-loterias resultados-loterias mega-sena megasena mega-da-virada
    lotofacil quina lotomania timemania dupla-sena dia-de-sorte super-sete loteca loteria-federal
    lottery lotteries lotto powerball mega-millions
  `),
  deal: words(`
    ofertas oferta cupons cupom cupom-de-desconto descontos promocoes promocao guia-de-compras
    guias-de-compras guia-de-compra achados achadinhos melhores-compras compras-online deals deal
    coupons coupon promo-codes buying-guide buying-guides shopping-guide shopping-guides gift-guide
    gift-guides gift-ideas shopping commerce wirecutter
  `),
  guide: words(`
    how-to howto how-tos tutorial tutoriais tutorials dicas dicas-e-tutoriais dicas-e-truques
    como-fazer passo-a-passo responde tips tips-and-tricks onde-assistir where-to-watch
    how-to-watch horoscopo horoscope horoscopes astrologia
    astrology signos quizzes quiz receitas recipes simpatias
  `),
})

// The labels a site gives its own story (RSS categories), compared whole.
export const TAGS = Object.freeze({
  sponsored: [
    "publieditorial",
    "publi",
    "branded",
    "branded content",
    "/branded-content",
    "conteudo de marca",
    "conteudo patrocinado",
    "informe publicitario",
    "patrocinado",
    "sponsored",
    "sponsored content",
    "sponsored post",
    "partner content",
    "advertorial",
    "press release",
  ],
  lottery: ["loterias", "loteria", "mega-sena", "lottery"],
  deal: [
    "deal",
    "deals",
    "oferta",
    "ofertas",
    "cupom",
    "cupons",
    "guia de compras",
    "guias de compras",
    "mm ofertas",
    "buying guides",
    "gear / buying guides",
    "gift guides",
    "verge shopping",
  ],
  guide: [
    "tutorial",
    "tutoriais",
    "tutorials",
    "how-to",
    "how to",
    "truque caseiro",
    "horoscopo",
    "horoscope",
    "receita",
    "receitas",
    "recipes",
    "how to watch",
  ],
})

// Where a site keeps its columns and essays. "How to avoid an AI apocalypse" there is an opinion.
export const OPINION_PLACES = words(`
  opiniao opinion colunas coluna colunistas colunista columnists ensaio ensaios essays editorial
  editoriais op-ed comentario commentary
`)

// Who signs it.
export const AUTHORS =
  /^(?:por )?(?:publieditorial|conteudo (?:de marca|patrocinado|publicitario)|especial publicitario|informe publicitario|brand ?voice|branded content|sponsored|paid program|dino|estudio folha|mashable shopping|stackcommerce)\b/u

// Paid stories some sites mark only at the start of the story's own address.
export const SPONSORED_SLUG =
  /^(?:sponsored|partner-content|paid-post|publieditorial|branded-content|conteudo-patrocinado|conteudo-de-marca)-/u

// What a paid story must say about itself. Only sentences that name this story: a site's standing
// note on shop links says nothing about the item.
export const SPONSORED_TEXT =
  /\b(?:conteudo (?:patrocinado|publicitario) (?:por|de|produzido)|(?:este|esse) (?:e um )?(?:conteudo|artigo|texto|post) (?:e |foi )?(?:um )?(?:patrocinado|publicitario|publieditorial|oferecido por)|(?:de|sob) (?:inteira )?responsabilidade do anunciante|informe publicitario|this (?:is a )?(?:post|article|content|story) (?:is |was )?(?:sponsored|paid for|brought to you) by|this is a sponsored (?:post|article|story)|sponsored (?:post|content) by|paid (?:post|content) by)\b/u

// Games of chance that need no second word, and those that are also common words.
export const LOTTERY_GAME =
  /\b(?:mega[- ]?sena|mega da virada|lotofacil|lotomania|timemania|dupla[- ]sena|super sete|loteca|mais milionaria|loteria federal|loterias? (?:da )?caixa|tele ?sena|powerball|mega millions|euro ?millions|(?:national|state|mega) lottery|lottery (?:numbers|results?|jackpot|drawing|ticket))\b|\+milionaria\b/u
export const LOTTERY_COMMON = /\b(?:quina|dia de sorte|lottery|lotto|loterias?)\b/u
// The draw itself. Nothing else in the title turns this into news.
export const LOTTERY_DRAW =
  /\b(?:resultado d[oae]|numeros sorteados|dezenas sorteadas|concurso \d|quina \d{4}|sorteio d[oae]|winning numbers|lottery results?|jackpot (?:grows|climbs|rises|hits))\b/u

// An offer in the title. Money alone is not one: the price of a house or of petrol is news.
export const DEAL_TITLE = [
  /\b\d{1,2}(?:[.,]\d+)?\s?%\s?(?:off|de desconto)\b/u,
  /\b(?:desconto|off) (?:historico |imbativel |agressivo )?de (?:ate )?\d{1,2}\s?%/u,
  /(?:r\$|us\$|\$|£|€)\s?[\d.,]+(?: mil)?\s?(?:off\b|de desconto|mais barat)/u,
  /\bdescontos? (?:de|em ate) (?:ate )?r\$/u,
  /\bcom (?:cupom|\d+ ?% off|desconto (?:imbativel|historico|agressivo))\b/u,
  /\bcupo(?:m|ns) (?:de desconto|de r\$|da|do|para)\b/u,
  // "em oferta na Amazon", "tem melhor oferta para o Natal"; not "recebe oferta do Barcelona".
  /\b(?:em|tem|recebe|melhor(?:es)?|com|super|veja) (?:a |uma )?(?:boa |otima |super |melhor(?:es)? )?(?:ofertas?|promoc(?:ao|oes))\b(?! (?:de (?!natal|black|fim|ano)|publica|hostil|inicial|por|pel[oa]|d[oa]s?|a|ao|oficial|milionaria|bilionaria|formal|salarial))/u,
  /^(?:ofertas?|promoc(?:ao|oes)|descontos?|achados?|achadinhos|deals?)\s*[:|]|^(?:ofertas|promocoes) (?:do dia|relampago|n[ao])\b/u,
  /\b(?:cai|caiu|despenca|despencou|baixa|queda) (?:\w+ )?de preco\b(?! d[oa]s? (?:cafe|acucar|trigo|cacau|azeite|frango|boi|gado|minerio|aco|gas|algodao|laranja|commodit|remedio|plano))/u,
  /\b(?:atinge|tem|com|pelo|recebe|volta ao|no) (?:o )?(?:seu )?(?:menor|melhor) preco\b(?! d[ea]s? (?:acao|acoes|mercado))/u,
  /\bsai (?:por (?:menos de |apenas |so )?r\$|(?:quase )?pela metade d|\d+ ?% mais barat)/u,
  /\bem ate \d{1,2}x\b|\b\d{1,2}x sem juros\b/u,
  /\b(?:ideias?|sugestoes|opcoes|dicas?|listas?|guia) de presentes?\b|\b(?:veja|esqueceu o) (?:[\w ]+ )?presentes? de natal\b|\bpresentes (?:criativos |tech |geek |baratos |uteis |de natal )*(?:de ate|por ate|ate r\$|a partir de|para (?:dar|comprar|ele|ela|quem|pais|maes)) |\bpara (?:presentear|dar de presente)\b/u,
  /\b(?:vale a pena|antes de|onde) comprar\b(?!.*\b(?:imovel|casa propria|ingressos?|briga)\b)/u,
  /\b(?:modelos|opcoes|itens|produtos|marcas) (?:\w+ ){0,2}para comprar\b/u,
  /\b(?:bom|boa|melhor|melhores) custo[- ]beneficio\b|\b(?:quanto )?vale (?:a pena )?pagar\b/u,
  // "Melhor headset em 2026: 10 modelos", "5 celulares para fugir das redes".
  /^(?:os |as )?(?:\d+ )?melhor(?:es)? [\w -]+ (?:em|de|para) .*\b(?:modelos|opcoes|comprar)\b/u,
  /(?:^|[:?!] )(?:veja |confira |conheca )?(?:os |as )?(?:\d+|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez) (?:\w+ ){0,2}(?:celulares|smartphones|tablets|notebooks|processadores|monitores|fones|tvs|teclados|mouses|cadeiras|relogios|smartwatches|achadinhos|presentes|eletrodomesticos|air ?fryers|ventiladores|tenis|perfumes) (?:\w+ ){0,4}(?:para|ate|por|bons|baratos)\b/u,
  /\b(?:jogos?|games?) gratis (?:nesta|na|da|esta|para)\b|\b(?:libera|recebe|ganhe|baixe) (?:\S+ ){0,3}jogos? gratis\b|\besta de graca (?:na|no|por)\b|\bde graca hoje\b|\bresgate (?:aqui|gratis|ja|agora)\b/u,
  /^black friday(?: 20\d\d)?: (?:veja|confira|onde|os|as|\d+) |\bmelhores (?:[\w-]+ ){1,3}com desconto\b/u,
  /\bqual (?:o |a |e o |e a )?(?:melhor )?\w+ (?:comprar|escolher)\b/u,
  /(?:\$|£|€)\s?[\d,.]+\+? off\b|\b\d{1,2}% off\b|\b(?:half|half-price) off\b/u,
  /\bsave (?:up to |over |an extra |nearly )?(?:\$|£|€)?[\d.,]+ ?%?(?: or more)? (?:on|off|with|when)\b/u,
  /\b(?:promo code|coupon codes?|discount code|flash sale|gift card deal|lifetime (?:subscription|license|access|plan)|steeply discounted|deeply discounted)\b/u,
  /^deals?:|\bdeals? of the (?:day|week)\b|\b(?:best|top|early|last-minute|holiday|christmas|weekend|black friday|cyber monday|prime day|boxing day|amazon|apple|kindle|laptop|headphone|tv|phone|macbook|iphone|airpods|ipad|tech) (?:[\w+-]+ ){0,3}deals\b(?! (?:blow|with|a|another|fatal|huge|major|worth))/u,
  /\bdeals? for (?:less than|under|just|only) |\btop \d+ (?:\w+ )?deals\b/u,
  /\b(?:black friday|cyber monday|cyber week|prime day|boxing day|last-minute) (?:[\w-]+ ){0,2}sale\b|\blast-minute (?:[\w-]+ )?sales\b/u,
  /\b(?:after-christmas|memorial day|labor day|presidents' day) (?:[\w-]+ ){0,2}sales\b(?! (?:r[io]se|f[ae]ll|gr[eo]w|jump|surge|climb|hit|top|reach|drop|slump|figures|data|up|down))/u,
  /\b(?:mattresses|laptops|tablets|tvs|phones|headphones|earbuds|speakers|monitors|toys) under (?:\$|£|€)\s?\d/u,
  /^\d+ (?:[\w'-]+ ){1,4}to buy (?:instead|now|today|before|for|this)\b/u,
  /\bwhen buying an? (?:new )?(?:[\w-]+ )?(?:phone|laptop|tablet|tv|monitor|mattress|camera|smartwatch)\b/u,
  /\bepic (?:games )?(?:store )?(?:is )?giv(?:es|ing) away\b/u,
  /\b(?:for|to|at) (?:just|only|under|as low as|as little as) (?:\$|£|€)\s?\d[\d.,]*(?![\d.,]| ?(?:million|billion|trillion|m\b|bn|k\b))/u,
  /\bgift[- ]guide\b|\bgift ideas\b|\bgifts (?:under|to give|you can)\b|\bto gift\b|\b(?:best|great|good|perfect|last-minute|unique|top|\d+) (?:[\w'-]+ ){0,4}gifts?\b(?! (?:exchanged|received|given|presented|from|ban|tax))/u,
  /\bbest (?:[\w'&,-]+ ){1,6}(?:to buy|under (?:\$|£|€)|you can buy|we.ve (?:ever )?tested)\b/u,
  // A shop list, not the year's best films or the best cities to live in.
  /^(?:the )?(?:\d+ )?best (?![\w' -]*\b(?:films?|movies?|books?|albums?|songs?|shows?|series|episodes|performances|photos?|cities|countries|places|restaurants|schools|colleges|universities|employers)\b)[\w' -]+ \(20\d\d\)/u,
  /^(?:the )?(?:\d+ )?best (?:[\w'-]+ ){0,3}(?:headphones|earbuds|laptops?|tablets?|phones?|tvs?(?! (?:shows?|series|moments))|monitors?|mattress(?:es)?|vacuums?|air fryers?|keyboards?|speakers?|soundbars?|chargers?|power banks?|vpns?|smartwatch(?:es)?|cameras?|routers?|e-?readers?|power tools)\b/u,
]
// Words an offer shares with the weather, the polls and the markets: they count only next to a price
// or a shop.
export const DEAL_TITLE_WEAK =
  /\b(?:on sale|lowest prices?|all-time low|record low|best price|price drop|price cut|back in stock|discount(?:ed|s)?|bogo)\b/u
export const SHOP_NAME = /\b(?:amazon|best buy|walmart|target|costco|ebay)\b/u

// Shops and link sellers whose address earns the site a commission.
export const SHOP_LINKS =
  /(?:^|\.)(?:amzn\.to|link\.amazon|howl\.link|zdcs\.link|click\.linksynergy\.com|awin1\.com|go\.skimresources\.com|go\.redirectingat\.com|s\.shopee\.com\.br|shopee\.com\.br|mercadolivre\.com(?:\.br)?|magazinevoce\.com\.br|magazineluiza\.com\.br|magalu\.com|tidd\.ly|shareasale\.com|narrativ\.com|bhphotovideo\.com|anrdoezrs\.net|dpbolvw\.net|jdoqocy\.com|kqzyfj\.com|tkqlhce\.com|s\.click\.aliexpress\.com)$/u
// The price of a thing in a shop, not an investment or a debt.
export const PRICE =
  /(?:r\$|us\$|\$|£|€)\s?\d[\d.,]*(?![\d.,]|\s?(?:mil\b|mi\b|bi\b|tri\b|milh|bilh|trilh|million|billion|trillion|bn\b|m\b|k\b))/u

// What prices do on their own: never an offer, whatever the title says of a discount or a low.
export const ECONOMY =
  /\b(?:gasolina|diesel|etanol|combustive(?:l|is)|petroleo|barril|energia|conta de luz|aluguel|alugueis|imove(?:l|is)|cesta basica|alimentos|carnes?|arroz|feijao|soja|milho|leite|ovos?|dolar|euro|bitcoin|ouro|bolsa|ibovespa|acoes|juros (?:do|da|de)|selic|passagens|mensalidades?|multas?|impostos?|medicamentos|mercado (?:de trabalho|imobiliario)|transferencia|atacante|zagueiro|goleiro|meia|jogador\w*|oil|petrol|gas prices|gold|stocks?|shares|housing|homes|rents?|mortgage|bitcoin|currency|approval|temperature\w*|tickets)\b/u

// A timeless item written to be found by a search.
const NOT_A_VERB = String.raw`(?:mulher|poder|militar|lugar|celular|bar|par|mar|lar|dolar|radar|altar|avatar|bazar|czar|hangar|pilar|pomar|titular|popular|familiar|auxiliar|escolar|solar|polar|nuclear|vestibular|lider|chanceler|cancer|prazer|reporter|premier|hacker|gamer|streamer|influencer|youtuber|uber|trailer|emir)(?:es|s)?\b`
const DO =
  "(?:nao )?(?:se )?(?:[a-z]+(?:ar|er|ir)|(?:com|dis|re|su)?por|[a-z]+[aei]-l[oa]s?)(?:-[a-z]+)?"
export const GUIDE_TITLE = [
  // "Como tirar print", "saiba como limpar". Portuguese infinitives tell a tutorial from an analysis
  // ("Como o calor afeta a economia"). News often ends in "; veja como se proteger" or ": veja como
  // sacar": past the start of the title, "veja" and "confira" count only as the answer to a question.
  new RegExp(
    String.raw`(?:^(?:saiba |veja |confira |aprenda |entenda |descubra )?|[:?–-] (?:saiba |aprenda |descubra )?|\? (?:veja |confira ))como (?!${NOT_A_VERB})${DO}\b`,
    "u",
  ),
  /^(?:aprenda|passo a passo|tutorial|guia (?:completo|pratico|rapido))\b|\baprenda a [a-z]+r\b/u,
  /\b(?:passo a passo|truque (?:caseiro|simples|para)|o jeito certo de|jeito facil de)\b/u,
  /^o que (?:e|sao) .*\b(?:e como|e para que)\b|\b(?:o que significa sonhar|para que serve|qual (?:e )?a diferenca entre)\b/u,
  /\b(?:e|onde \w+ e|quando \w+ e) como (?:usar|limpar|lavar|tirar|fazer|evitar|cuidar|escolher|guardar|preparar|plantar|conservar|resolver|remover|aproveitar|desembaracar|ativar|desativar|instalar|configurar)\b/u,
  /\bo que fazer (?:em|quando|se|no|na)\b|\b\d+ passos (?:a seguir|para|simples)\b/u,
  // Numbered lists. Bare "dez cidades" or "cinco jogos" may count things that happened.
  /(?:^|[:?!] )(?:veja |confira |conheca )?(?:os |as )?(?:\d+|tres|quatro|cinco|seis|sete|oito|nove|dez) (?:\w+ )?(?:coisas|dicas|truques|receitas|curiosidades|sinais|habitos|erros|formas|maneiras|ideias|exercicios|motivos|razoes|sugestoes)\b/u,
  /\b\d+ itens (?:\w+ )?para (?:conferir|levar|ter|incluir)\b|\bo que (?:comer|beber|vestir|levar) (?:para|em|no|na)\b/u,
  /(?:^|[:?!] )(?:os |as )?(?:\d+|tres|quatro|cinco|seis|sete|oito|nove|dez) (?:\w+ )?(?:filmes|series|livros|jogos|games|animes|podcasts) (?:[\w-]+ ){0,6}para (?:ver|assistir|ler|jogar|maratonar|curtir|quem|voce|o fim de semana|o feriado|as ferias)\b/u,
  /^(?:os |as )?(?:\d+|cinco|seis|sete|oito|nove|dez) (?:\w+ ){0,2}(?:filmes|series|livros|jogos|games|animes|lugares|destinos|praias|cidades|apps|aplicativos|funcoes|alimentos|plantas|personagens|gadgets) (?:(?!estao|sao|improprias|selecionad|escolhid|indicad|cotad|aprovad|classificad|eleit)\w+ ){0,2}(?:para|que voce|imperdiveis|escondid[oa]s|secret[oa]s)\b/u,
  /^(?:here.?s )?how to\b/u,
  /\byour (?:[\w'-]+ )?guide to\b|\b(?:fastest|easiest|quickest|simplest|right) way to\b/u,
  /\b(?:use these|these|here are|with these) \d+ (?:[\w'-]+ ){0,2}(?:tips|methods|steps|tricks|ways)\b/u,
  /^(?:the )?(?:\d+|three|four|five|six|seven|eight|nine|ten) (?:[\w'.-]+ ){0,4}(?:tips|hacks|tricks|ways to|recipes|gadgets|mistakes (?:to|you)|habits|hidden \w+|things (?:to do|you can|you should|every)|places (?:to|you)|reasons (?:to|you))\b/u,
  /\b\d+ (?:[\w-]+ ){0,2}(?:things|settings|features) (?:you (?:should|need to|have to)|to) (?:do|change|try|turn|check|cook|buy|avoid|tweak|enable|disable)\b|\bchange these \d+ (?:[\w-]+ ){0,3}settings\b/u,
  /\bhere.?s how to (?:use|fix|turn|stop|set|clean|change|make) \b|\(and how to (?:fix|stop|avoid|prevent) (?:it|them|that)\)/u,
  /\b(?:just )?(?:got|unwrapped|bought) (?:a|your) new (?:[\w-]+ )?(?:iphone|ipad|mac|macbook|phone|tablet|tv|laptop|apple watch|airpods|console|kindle)\b.*\?/u,
  /\b(?:tips and tricks|step[- ]by[- ]step|beginner.?s guide|ultimate guide|complete guide)\b/u,
  // Where to watch, what time.
  /\b(?:onde (?:assistir|ver)|como assistir|que horas (?:e|joga|comeca|passa)|horario e onde|how to (?:watch|stream)|where to (?:watch|stream)|live ?stream(?:ing)?:)/u,
  /^o que (?:assistir|ver) (?:n[ao]|hoje|nest[ae]|em) /u,
  /\b(?:lancamentos|estreias|novidades) d[aoe] (?:netflix|globoplay|disney\+?|prime video|hbo max|max|mubi|apple tv\+?|paramount\+?|crunchyroll|streaming)(?=\s|$).*\b(?:janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|semana|mes)\b/u,
  /\bwhat to watch (?:this|tonight|on|in|over)\b|\b\d+ (?:[\w'+-]+ ){0,7}(?:movies|shows|series|films) (?:and (?:movies|shows|series) )?to (?:watch|stream|binge)\b/u,
  /\b(?:new|everything (?:new|coming)) (?:on|to) (?:netflix|hulu|disney\+?|prime video|hbo max|max|apple tv\+?|paramount\+?|peacock)\b.*\b(?:in|this) (?:january|february|march|april|may|june|july|august|september|october|november|december|week|month)\b/u,
  // The daily fill.
  /\b(?:horoscopo|horoscope|tarot|numerologia|resumo (?:da|das|de) novelas?|confira (?:o )?resumo de|palavras cruzadas|wordle|crossword|quordle|hints and answers|(?:hints?|answers?) (?:today|for (?:today|[a-z]+\.? \d))|connections (?:hints?|answers?)|programa na integra)\b/u,
  /^(?:videos?: )?assista (?:ao|a) (?!(?:\w+ )?(?:pronunciamento|entrevista|discurso|coletiva|debate|depoimento|sessao|julgamento|momento|cerimonia|posse|votacao))|\bquiz\b/u,
  /\b(?:signos? (?:que|mais|do zodiaco|chines)|simpatias? (?:para|de))\b/u,
]

// A title that holds back what the story is about. Only phrases that do nothing else: in real feeds
// clickbait is rare (about one title in two hundred) and a guess is wrong far more often than right.
export const CLICKBAIT_TITLE = [
  /\b(?:voce|vc) nao vai acreditar\b|\bvai (?:te |lhe )?(?:surpreender|chocar) (?:voce|muita gente)\b|\bvai te (?:surpreender|chocar)\b/u,
  /\b(?:motivo|resposta|razao|explicacao) (?:surpreende|impressiona|choca|vai te)\b/u,
  /\bo que (?:aconteceu|acontece) (?:depois|em seguida|a seguir) (?:vai|e|surpreende|choca|impressiona)\b/u,
  /\bo que (?:quase )?ninguem (?:te )?(?:conta|contou|fala|diz)\b/u,
  /^(?:ess[ea]|est[ea]|ess[ea]s|est[ea]s) (?:\w+ )?(?:empresa|homem|mulher|jovem|casal|truque|habito|alimento|fruta|planta|bebida|cha|aplicativo|app|site|cidade|pais|carro|celular|jogo|filme|serie|marca|profissao|signos?|erro|detalhe)\b/u,
  /\byou won't believe\b|\bwhat happen(?:ed|s) next\b|\b(?:will|might|may) (?:blow your mind|surprise you|shock you)\b/u,
  /\bthis (?:one )?(?:simple|weird|easy|little-known) (?:trick|hack|thing)\b|\b(?:doctors|experts) hate\b|\b(?:no one|nobody) (?:tells you|is telling you)\b/u,
]

// What makes it news all the same: something happened, was decided or is investigated. In a story
// about a lottery only the draw itself says otherwise.
export const HARD_EVENT =
  /\b(?:policia\w*|ministerio publico|promotoria|justica|judicial|juiz|juiza|tribunal|procon|senacon|auditoria|senado|camara|congresso|deputad\w+|senador\w*|governo|ministr\w+|projeto de lei|proib\w+|suspens\w+|suspend\w+|investig\w+|fraude\w*|golpes?|golpistas?|esquema|pres[oa]s?|prende\w*|detid\w+|condena\w*|denunci\w+|processad[oa]s?|indeniz\w+|roub\w+|furt\w+|assalt\w+|assassin\w+|sequestr\w+|mort[eo]s?|morre\w*|briga|disputa|lavagem de dinheiro|police|arrest\w*|charged|court|judge|lawsuit|sue[sd]?|suing|congress|senate|parliament|lawmakers|prosecutors|indict\w*|laundering|regulat\w+|banned|bans|fraud|scams?|probe|investigat\w+|killed|dies|death|stole\w*|theft)\b/u
export const EVENT =
  /\b(?:pf|pm|mpf?|mp-?[a-z]{2}|stf|stj|tcu|tse|cade|anatel|anvisa|inmetro|prefeitura|lula|trump|lei|decreto|regras?|contrato|operacao|julgamento|dividas?|credor\w*|recuperacao judicial|processo|mata|matou|mataram|socos|greve|paralisacao|recall\w*|recolh\w+|crise|inflacao|ipca|preco medio|pesquisa aponta|levantamento|estudo|cresce\w*|crescimento|fatur\w+|lucro|receita (?:liquida|federal)|vendas (?:sobem|caem|crescem|do varejo|da)|varejo|comercio|lojistas|leilao|monitora|pesquisados|checados|mais caros|anuncia\w*|ftc|fcc|doj|minister|law|bill|antitrust|breach|strike|inflation|tariffs?|earnings|profits?|sales (?:surge|soar|jump|rise|climb|fall|drop|slump|plunge)|merger|acqui\w+|ceasefire|(?:peace|trade|nuclear) deal|study finds|researchers|spending|watchdog|unveils|launches|losing|cancellations?|complain\w*)\b/u

// A right, a duty or an emergency: a how-to that serves the reader today.
export const SERVICE =
  /\b(?:imposto de renda|irpf|inss|fgts|pis|pasep|bolsa familia|cadunico|nis|aposentadoria|vota(?:r|cao)|voto|titulo de eleitor|eleic\w+|vacin\w+|enem|sisu|prouni|fies|cnh|ipva|iptu|rg|passaporte|certida(?:o|oes)|tarifa social|isencao|matricul\w+|inscric\w+|concurso publico|vagas|saque|13o|decimo terceiro|abono|alerta|temporal|enchente|chuvas?|golpes?|dengue|doacao|doar sangue|vaza\w+|hackers?|brecha|falha|vulnerab\w+|cancelad\w+|paralisacao|vot(?:e|er|ers|ing)|ballot|vaccines?|taxes|tax return|social security|medicare|student loan|small[- ]claims|recall\w*|scams?|flaw|evacuat\w+|hurricane|wildfire|emergency)\b/u
