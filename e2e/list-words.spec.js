import { IPHONE_UA } from "./support/duo.js"
import { expect, test } from "./support/fixtures.js"
import { EVERY_LIST_TOOL } from "./support/list-tools.js"
import { paintedContrast } from "./support/painted-contrast.js"

const devices = {
  air: { width: 420, height: 912, insets: { bottom: 34 }, userAgent: IPHONE_UA },
  duoClosed: { width: 466, height: 678, insets: { right: 84 }, userAgent: IPHONE_UA },
  foldClosed: { width: 475, height: 751 },
  duoOpen: { width: 951, height: 669, insets: { right: 84, bottom: 34 }, userAgent: IPHONE_UA },
  foldOpen: { width: 933, height: 704 },
  desktop: { width: 1440, height: 900, touch: false },
}

const AIR_LYING = { width: 912, height: 420, insets: { bottom: 21 } }
const AIR_LYING_WORDS = ["Next", "Save", "Mark read", "Text", "More"]

const open = async (openApp, device, settings = {}) => {
  const { insets, ...viewport } = device
  const { context, page } = await openApp({
    path: null,
    touch: true,
    ...viewport,
    settings: { themeMode: "dark", markReadBy: "manually", ...settings },
  })
  const cdp = await context.newCDPSession(page)
  if (insets) {
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
  }
  return { context, page, cdp }
}

test("LIST-WORDS-A: phone counts keep their word and Refresh always gives the age", async ({
  mock,
  openApp,
}) => {
  await mock.dataset("morning")
  test.setTimeout(120_000)
  for (const device of [devices.duoClosed, devices.air, devices.foldClosed]) {
    for (const language of ["en-US", "pt-BR"]) {
      const pt = language === "pt-BR"
      const { context, page } = await open(openApp, device, { language, showStatus: "unread" })
      let count = 18
      await context.route(/\/v1\/(?:feeds\/\d+\/)?entries\?/u, async (route) => {
        const response = await route.fetch()
        const body = await response.json()
        await route.fulfill({
          json: { ...body, total: count, entries: count ? body.entries : [] },
          response,
        })
      })
      await context.route("**/v1/feeds/counters", async (route) => {
        const response = await route.fetch()
        const body = await response.json()
        const unreads = Object.fromEntries(
          Object.keys(body.unreads).map((id, index) => [id, index === 0 ? count : 0]),
        )
        await route.fulfill({ json: { ...body, unreads }, response })
      })
      for (count of [18, 0, 1234, 12_345]) {
        await page.goto("/all")
        const row = page.locator(".list-header-row-secondary")
        const label = row.locator(".list-header-count")
        const number = count > 9999 ? "12k" : count.toLocaleString(language)
        const word = pt ? (count < 2 && count > 0 ? "não lida" : "não lidas") : "unread"
        await expect(label).toContainText(number)
        await expect(label.locator(".list-header-count-word")).toHaveText(word)
        await expect(label.locator(".list-header-count-word")).toHaveCSS("opacity", "1")
        if (count === 18 && device !== devices.duoClosed) {
          await expect(row.locator(".list-header-updated")).toBeVisible()
        }
        await expect(row.locator(".list-header-mark-all")).toBeVisible()
        await page.addStyleTag({ content: "html { font-size: 200% !important }" })
        await expect(label).toBeVisible()
        const metrics = await row.evaluate((node) => ({
          width: node.clientWidth,
          scroll: node.scrollWidth,
        }))
        expect(metrics.scroll).toBeLessThanOrEqual(metrics.width)
        const { height } = await row.boundingBox()
        const withoutCount = await row.evaluate((node) => {
          const status = node.querySelector(".list-header-status")
          status.style.display = "none"
          const heightWithoutStatus = node.getBoundingClientRect().height
          status.style.removeProperty("display")
          return heightWithoutStatus
        })
        expect(height).toBe(withoutCount)
        // The word stays, on one line with the number or under it, and nothing leaves the row.
        await expect(label.locator(".list-header-count-word")).toHaveCSS("opacity", "1")
        const spill = () =>
          row.evaluate((node) => {
            const own = node.getBoundingClientRect()
            return [...node.querySelectorAll(".list-header-status span")]
              .filter((part) => getComputedStyle(part).visibility === "visible")
              .filter((part) => {
                const { top, bottom } = part.getBoundingClientRect()
                return top < own.top - 0.5 || bottom > own.bottom + 0.5
              })
              .map((part) => {
                const { top, bottom } = part.getBoundingClientRect()
                return `${part.className} ${top - own.top}..${bottom - own.top} of ${own.height}`
              })
          })
        await expect.poll(spill, { message: `${device.width} ${language} ${count}` }).toEqual([])
        await page.locator(".list-options-trigger").click()
        await expect(
          page.getByRole("menuitem", { name: pt ? /^Atualizar/u : /^Refresh/u }),
        ).toHaveText(pt ? /Atualizado/u : /Updated/u)
      }
      await context.close()
    }
  }
})

const CREASE = [467, 483]
const RAIL = ".list-control-rail"
const READER_RAIL = '[data-testid="reader-rail"]'

const COPY = {
  "en-US": {
    few: ["Search", "More", "Mark all", "Undo"],
    history: ["Search", "More", "Undo"],
    all: ["Search", "Dates", "Sort", "Select", "Mark older", "Refresh", "Mark all", "Undo"],
    menu: [/^Select$/u, /^Date/u, /^Sort/u, /^Mark older/u, /^Refresh/u],
    age: /Updated/u,
    reader: ["Next", "Save", "Mark read", "Full text", "Text", "Share", "More"],
    shareName: "Share",
  },
  "pt-BR": {
    few: ["Buscar", "Mais", "Marcar todas", "Desfazer"],
    history: ["Buscar", "Mais", "Desfazer"],
    all: [
      "Buscar",
      "Datas",
      "Ordem",
      "Selecionar",
      "Marcar antigas",
      "Atualizar",
      "Marcar todas",
      "Desfazer",
    ],
    menu: [
      /^Selecionar$/u,
      /^Data/u,
      /^Ordem|^Ordenar|^Classificar/u,
      /^Marcar .*antig/u,
      /^Atualizar/u,
    ],
    age: /Atualizado/u,
    reader: ["Próxima", "Salvar", "Marcar lida", "Texto completo", "Texto", "Enviar", "Mais"],
    shareName: "Enviar (compartilhar)",
  },
}

/** Every cell of a rail that is on screen: its word, its button's name and what both measure. */
const readCells = (page, rail) =>
  page.locator(rail).evaluate((node) =>
    [...node.querySelectorAll(".rail-action-cell")]
      .filter((cell) => cell.querySelector("button")?.getClientRects().length > 0)
      .map((cell) => {
        const button = cell.querySelector("button")
        const word = cell.querySelector(".rail-action-word")
        const own = cell.getBoundingClientRect()
        const disc = button.getBoundingClientRect()
        const corners = [
          [own.left + 1, own.top + 1],
          [own.right - 1, own.top + 1],
          [own.left + 1, own.bottom - 1],
          [own.right - 1, own.bottom - 1],
        ]
        // A word of the label broken over two lines has two rectangles.
        const broken = []
        for (const match of word?.textContent.matchAll(/\S+/gu) ?? []) {
          const range = document.createRange()
          range.setStart(word.firstChild, match.index)
          range.setEnd(word.firstChild, match.index + match[0].length)
          if (range.getClientRects().length > 1) {
            broken.push(match[0])
          }
        }
        return {
          action: button.dataset.action ?? null,
          name: button.getAttribute("aria-label"),
          word: word?.getClientRects().length > 0 ? word.textContent : null,
          cell: own.toJSON(),
          disc: { height: disc.height, width: disc.width },
          isDim: button.matches(':disabled, [aria-disabled="true"], .arco-btn-disabled'),
          isTarget: corners.every(([x, y]) => button.contains(document.elementFromPoint(x, y))),
          fontSize: word ? getComputedStyle(word).fontSize : null,
          isCut: word
            ? word.scrollWidth > word.clientWidth || word.getBoundingClientRect().height > 28.5
            : false,
          broken,
        }
      }),
  )

const wordsOf = (cells) => cells.map(({ word }) => word)

const boxesOf = (...locators) => Promise.all(locators.map((locator) => locator.boundingBox()))

/** Each cell is one target of 60px or more round a 44px button, with its whole word under it. */
const expectCells = async (page, rail, words, where) => {
  await expect
    .poll(async () => wordsOf(await readCells(page, rail)), { message: where })
    .toEqual(words)
  const cells = await readCells(page, rail)
  for (const [index, cell] of cells.entries()) {
    const at = `${where} ${cell.word}`
    expect(cell.cell.width, at).toBeGreaterThanOrEqual(60)
    expect(cell.cell.height, at).toBeGreaterThanOrEqual(60)
    expect(cell.disc, at).toEqual({ height: 44, width: 44 })
    expect(cell.fontSize, at).toBe("12px")
    expect(cell.isCut, at).toBe(false)
    expect(cell.broken, at).toEqual([])
    expect(cell.name.toLowerCase(), at).toContain(cell.word.toLowerCase())
    if (!cell.isDim) {
      expect(cell.isTarget, at).toBe(true)
    }
    if (index > 0) {
      const gap = cell.cell.top - cells[index - 1].cell.bottom
      expect(gap, at).toBeGreaterThanOrEqual(4)
    }
  }
  return cells
}

const enlargeText = (page) => page.addStyleTag({ content: "html { font-size: 200% !important }" })

/** The list's cells stand in its 72px gutter; on the open Duo, clear of crease, strip and foot. */
const expectInGutter = async (page, cells, device, where) => {
  const column = await page
    .locator(".entry-col")
    .evaluate((node) => node.getBoundingClientRect().right)
  const cards = await page
    .locator(".entry-list .article-entry")
    .evaluateAll((nodes) => Math.max(...nodes.map((node) => node.getBoundingClientRect().right)))
  for (const { cell, word } of cells) {
    const at = `${where} ${word}`
    expect(cell.left, at).toBeGreaterThanOrEqual(column - 72)
    expect(cell.left, at).toBeGreaterThanOrEqual(cards - 0.5)
    expect(cell.right, at).toBeLessThanOrEqual(column)
    expect(cell.right, at).toBeLessThanOrEqual(device.width - (device.insets?.right ?? 0))
    expect(cell.bottom, at).toBeLessThanOrEqual(device.height - (device.insets?.bottom ?? 0))
    expect(cell.right <= CREASE[0] || cell.left >= CREASE[1], at).toBe(true)
  }
}

const openList = async (openApp, device, settings) => {
  const opened = await open(openApp, device, { showStatus: "unread", ...settings })
  await opened.page.goto("/all")
  await expect(opened.page.locator(".entry-list .article-entry").first()).toBeVisible()
  return opened
}

test("LIST-WORDS-B: the list's rail writes its names, keeps two tools and More, and drops all words together", async ({
  mock,
  openApp,
}) => {
  test.setTimeout(240_000)
  await mock.dataset("morning")

  for (const [name, device] of Object.entries({
    duoOpen: devices.duoOpen,
    foldOpen: devices.foldOpen,
    desktop: devices.desktop,
  })) {
    for (const language of ["en-US", "pt-BR"]) {
      const where = `${name} ${language}`
      const copy = COPY[language]
      const { context, page } = await openList(openApp, device, { language })
      const cells = await expectCells(page, RAIL, copy.few, where)
      await expectInGutter(page, cells, device, where)

      // The other five, by name, and the age beside Refresh.
      await page.locator(`${RAIL} .list-options-trigger`).click()
      for (const item of copy.menu) {
        await expect(page.getByRole("menuitem", { name: item }), where).toBeVisible()
      }
      await expect(page.getByRole("menuitem", { name: copy.menu.at(-1) })).toContainText(copy.age)
      await page.keyboard.press("Escape")

      // Mark all and Undo do not move when the offer comes or goes.
      const markAll = page.locator(`${RAIL} .mark-all-read-action`)
      const undo = page.locator(`${RAIL} button.nf-undo-slot`)
      const before = await boxesOf(markAll, undo)
      await expect(undo).toHaveAttribute("aria-disabled", "true")
      await markAll.click()
      await expect(undo).toHaveAttribute("aria-disabled", "false")
      expect(await boxesOf(markAll, undo), where).toEqual(before)
      await undo.click()
      await expect(undo).toHaveAttribute("aria-disabled", "true")
      expect(await boxesOf(markAll, undo), where).toEqual(before)

      // History has nothing to mark.
      await page.goto("/history")
      await expectCells(page, RAIL, copy.history, `${where} history`)
      // With the reader's text at 200% the words keep their size: whole, and off the next button.
      await enlargeText(page)
      await expectCells(page, RAIL, copy.history, `${where} 200%`)
      await context.close()
    }
  }

  // A dim button dims its word too, and the word still reads, dark and light.
  for (const themeMode of ["dark", "light"]) {
    const { context, page } = await openList(openApp, devices.desktop, { themeMode })
    const word = `${RAIL} button.nf-undo-slot + .rail-action-word`
    const full = await page
      .locator(`${RAIL} .list-options-trigger + .rail-action-word`)
      .evaluate((node) => getComputedStyle(node).color)
    expect(await page.locator(word).evaluate((node) => getComputedStyle(node).color)).not.toBe(full)
    expect(await paintedContrast(page, word), themeMode).toBeGreaterThanOrEqual(3)
    // A tooltip only where it says more than the written word.
    await page.locator(`${RAIL} .rail-action-cell button`).first().hover()
    await page.waitForTimeout(600)
    await expect(page.locator(".custom-tooltip")).toHaveCount(0)
    await page.locator(`${RAIL} .mark-all-read-action`).hover()
    await expect(page.locator(".custom-tooltip")).toHaveText("Mark all as read")
    await context.close()
  }

  // All seven on the open Duo: they still fit with their words, 4px apart.
  for (const language of ["en-US", "pt-BR"]) {
    const { context, page } = await openList(openApp, devices.duoOpen, {
      language,
      listTools: EVERY_LIST_TOOL,
    })
    const cells = await expectCells(page, RAIL, COPY[language].all, `all seven ${language}`)
    await expectInGutter(page, cells, devices.duoOpen, `all seven ${language}`)
    await expect(page.locator(RAIL)).toHaveAttribute("data-rail-tight", "true")
    await context.close()
  }

  // Where they do not fit, no button has a word and the rail is the plain one.
  const short = { ...devices.duoOpen, height: 560 }
  const plain = await openList(openApp, short, { listTools: EVERY_LIST_TOOL })
  await expect(plain.page.locator(RAIL)).not.toHaveAttribute("data-rail-words", /.*/u)
  await expect(plain.page.locator(`${RAIL} .rail-action-word:visible`)).toHaveCount(0)
  const discs = plain.page.locator(`${RAIL} :is(.list-rail-button, .nf-undo-slot):visible`)
  await expect(discs).toHaveCount(8)
  // Asked again until it holds: the date button is replaced once, when its picker has loaded, and a
  // button replaced between the look for it and its measure is 0 by 0.
  await expect
    .poll(async () => {
      const sizes = await discs.evaluateAll((nodes) =>
        nodes.map((node) => {
          const { height, width } = node.getBoundingClientRect()
          return `${width}x${height}`
        }),
      )
      return [...new Set(sizes)]
    })
    .toEqual(["48x48"])
  await plain.context.close()

  // The choice stored under the old key: all seven was nobody's, a smaller set stays.
  const stored = [
    [{ listRailButtons: EVERY_LIST_TOOL }, COPY["en-US"].few],
    [{ listRailButtons: ["sort"] }, ["Sort", "More", "Undo"]],
    [{ listRailButtons: ["sort"], listTools: EVERY_LIST_TOOL }, COPY["en-US"].all],
  ]
  for (const [settings, words] of stored) {
    const { context, page } = await openList(openApp, devices.duoOpen, settings)
    await expectCells(page, RAIL, words, JSON.stringify(settings))
    await context.close()
  }
})

const openStory = async (openApp, device, { language = "en-US" } = {}) => {
  const opened = await open(openApp, device, { language })
  await opened.page.addInitScript(() =>
    Object.defineProperty(navigator, "share", { value: async () => {} }),
  )
  await opened.page.goto("/all/entry/601")
  await expect(opened.page.locator(".article-title")).toBeVisible()
  return opened
}

/** The reader's rail: under Full screen, clear of the text, and what it could not take in More. */
const expectReaderRail = async (page, { words, folded, readable = [] }, where) => {
  const cells = await expectCells(page, READER_RAIL, words, where)
  // The words stay readable over the photo at the top of the story.
  for (const action of readable) {
    const word = `${READER_RAIL} [data-action="${action}"] + .rail-action-word`
    expect(await paintedContrast(page, word), `${where} ${action}`).toBeGreaterThanOrEqual(4.5)
  }
  const text = await page
    .locator(".article-body p")
    .first()
    .evaluate((node) => node.getBoundingClientRect().right)
  const fullScreen = page.locator('[data-action="full-screen"]')
  const top = (await fullScreen.count()) > 0 ? await fullScreen.boundingBox() : null
  for (const { cell, word } of cells) {
    expect(cell.left, `${where} ${word}`).toBeGreaterThanOrEqual(text - 0.5)
    if (top) {
      expect(cell.top, `${where} ${word}`).toBeGreaterThanOrEqual(top.y + top.height)
    }
  }
  await page.locator(`${READER_RAIL} [data-action="more"]`).click()
  const first = page.locator(".reader-action-sheet__group").first()
  await expect(first).toBeVisible()
  const actions = await first
    .locator(".reader-action-sheet__item")
    .evaluateAll((items) => items.map((item) => item.dataset.action))
  expect(actions, where).toEqual(folded.length > 0 ? folded : ["previous", "back"])
  await page.keyboard.press("Escape")
  await expect(first).toHaveCount(0)
  return cells
}

test("LIST-WORDS-C: the reader's rail writes its names and folds actions into More by priority", async ({
  mock,
  openApp,
}) => {
  test.setTimeout(240_000)
  await mock.dataset("immersive")

  // The open Duo in full screen and the open Fold take all of them.
  for (const language of ["en-US", "pt-BR"]) {
    const copy = COPY[language]
    for (const [name, device] of Object.entries({
      duoOpen: devices.duoOpen,
      foldOpen: devices.foldOpen,
    })) {
      const { context, page } = await openStory(openApp, device, { language })
      if (name === "duoOpen") {
        await page.locator('[data-action="full-screen"]').click()
        await expect(page.locator(".article-container")).toHaveClass(/article-container-full-size/u)
      }
      const readable = ["next", "star", "status", "more"]
      const cells = await expectReaderRail(
        page,
        { words: copy.reader, folded: [], readable },
        `${name} ${language}`,
      )
      expect(cells.map((cell) => cell.name)).toContain(copy.shareName)
      // Full screen and Back have no word.
      await expect(page.locator(".imm-chrome__back + .rail-action-word")).toHaveCount(0)
      await context.close()
    }
  }

  // Less height: Share first, then Full text, then the status; Next, Save, Text and More stay.
  const tablet = { width: 933, height: 500 }
  const steps = [
    [500, ["Next", "Save", "Mark read", "Full text", "Text", "More"], ["share"]],
    [420, ["Next", "Save", "Mark read", "Text", "More"], ["fetch", "share"]],
    [380, ["Next", "Save", "Text", "More"], ["status", "fetch", "share"]],
  ]
  for (const [height, words, folded] of steps) {
    const { context, page } = await openStory(openApp, { ...tablet, height })
    await expectReaderRail(page, { words, folded }, `${height} high`)
    await context.close()
  }

  // Not even those four fit: the rail has no words and holds what it did without them.
  const low = await openStory(openApp, { ...tablet, height: 300 })
  await expect(low.page.locator(READER_RAIL)).not.toHaveAttribute("data-rail-words", /.*/u)
  await expect(low.page.locator(`${READER_RAIL} .rail-action-word`)).toHaveCount(0)
  await expect(low.page.locator(`${READER_RAIL} button`)).toHaveCount(6)
  await low.context.close()

  // A phone lying down: no word under the strip at the foot.
  const lying = await openStory(openApp, { ...devices.air, ...AIR_LYING })
  const words = await expectCells(lying.page, READER_RAIL, AIR_LYING_WORDS, "lying")
  for (const { cell, word } of words) {
    expect(cell.bottom, word).toBeLessThanOrEqual(AIR_LYING.height - AIR_LYING.insets.bottom)
  }
  await lying.context.close()

  // Half-folded on a horizontal hinge the rail keeps to the lower segment.
  const hinge = await openStory(openApp, { width: 951, height: 669 })
  await hinge.cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 951,
    height: 669,
    deviceScaleFactor: 2,
    mobile: true,
    displayFeature: { orientation: "horizontal", offset: 326, maskLength: 16 },
  })
  const cells = await expectReaderRail(
    hinge.page,
    { words: ["Next", "Save", "Text", "More"], folded: ["status", "fetch", "share"] },
    "hinge",
  )
  expect(cells[0].cell.top).toBeGreaterThanOrEqual(342)
  await hinge.context.close()
})
