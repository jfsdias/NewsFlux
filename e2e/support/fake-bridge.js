/**
 * A fake NewsFluxNative plugin for the scenarios that exercise the phone's listening queue in the
 * web build: the page ships the plugin as Capacitor's `Plugins` global, which src/platform/bridge.js
 * connects. The fake keeps the queue the way docs/native-bridge.md says and records every call on
 * `window.__fakeBridge.calls`, so a scenario can assert what the reader asked the phone to do.
 */

export const installFakeBridge = (context) =>
  context.addInitScript(() => {
    const listeners = new Map()
    const fake = {
      calls: [],
      queue: [],
      // The queue's number: another one when it is replaced or stopped.
      run: 1,
      state: {
        status: "idle",
        entryId: null,
        title: "",
        itemIndex: 0,
        itemCount: 0,
        chunk: 0,
        block: 0,
        blockCount: 0,
        rate: 1,
      },
    }
    const emit = () => {
      for (const listener of listeners.get("speechState") ?? []) {
        listener({ ...fake.state })
      }
    }
    const applyCurrent = () => {
      const item = fake.queue[fake.state.itemIndex]
      Object.assign(fake.state, {
        entryId: item?.entryId ?? null,
        title: item?.title ?? "",
        itemCount: fake.queue.length,
        blockCount: item?.chunks?.length ? (item.chunks.at(-1).block ?? 0) + 1 : 0,
      })
    }
    const plugin = {
      addListener: async (event, listener) => {
        const set = listeners.get(event) ?? new Set()
        set.add(listener)
        listeners.set(event, set)
        return { remove: () => set.delete(listener) }
      },
      removeListener: async () => {},
      speechStart: async ({ items, itemIndex = 0, chunk = 0, rate = 1 }) => {
        fake.calls.push(["speechStart", items.map((item) => item.entryId)])
        fake.run += 1
        fake.queue = items.filter((item) => item.chunks.length > 0)
        fake.state.itemIndex = Math.min(Math.max(itemIndex, 0), Math.max(fake.queue.length - 1, 0))
        fake.state.chunk = chunk
        fake.state.rate = rate
        if (fake.queue.length > 0) {
          fake.state.status = "playing"
        }
        applyCurrent()
        emit()
      },
      speechAdd: async ({ items, run }) => {
        let added = 0
        if (run !== undefined && run !== fake.run) {
          fake.calls.push(["speechAdd", items.map((item) => item.entryId), added])
          return { added, queue: fake.queue.length, run: fake.run }
        }
        for (const item of items) {
          if (
            item.chunks.length > 0 &&
            !fake.queue.some((row) => row.entryId === item.entryId) &&
            fake.queue.length < 30
          ) {
            fake.queue.push(item)
            added += 1
          }
        }
        fake.calls.push(["speechAdd", items.map((item) => item.entryId), added])
        if (fake.state.status === "idle" && fake.queue.length > 0) {
          fake.state.status = "playing"
          fake.state.itemIndex = 0
          fake.state.chunk = 0
        }
        applyCurrent()
        emit()
        return { added, queue: fake.queue.length, run: fake.run }
      },
      speechRemove: async ({ entryId }) => {
        const position = fake.queue.findIndex((row) => row.entryId === entryId)
        if (position === -1) {
          return { removed: false }
        }
        const wasCurrent = position === fake.state.itemIndex
        const wasLast = position === fake.queue.length - 1
        fake.queue.splice(position, 1)
        fake.calls.push(["speechRemove", entryId])
        if ((wasCurrent && wasLast) || fake.queue.length === 0) {
          // The one being read, and the last: with none after it the player stops and its queue is
          // gone, as on the phones.
          fake.queue = []
          Object.assign(fake.state, {
            status: "idle",
            entryId: null,
            title: "",
            itemIndex: 0,
            itemCount: 0,
            chunk: 0,
          })
        } else {
          if (position < fake.state.itemIndex) {
            fake.state.itemIndex -= 1
          } else if (position === fake.state.itemIndex) {
            fake.state.chunk = 0
          }
          applyCurrent()
        }
        emit()
        return { removed: true }
      },
      speechQueue: async () => {
        fake.calls.push(["speechQueue"])
        return {
          queue: fake.queue.map(({ entryId, title, source }) => ({ entryId, title, source })),
          run: fake.run,
        }
      },
      speechState: async () => {
        fake.calls.push(["speechState"])
        return { ...fake.state }
      },
      speechPause: async () => {
        fake.calls.push(["speechPause"])
        if (fake.state.status === "playing") {
          fake.state.status = "paused"
          emit()
        }
      },
      speechResume: async () => {
        fake.calls.push(["speechResume"])
        if (fake.state.status === "paused") {
          fake.state.status = "playing"
          emit()
        }
      },
      speechStop: async () => {
        fake.calls.push(["speechStop"])
        fake.run += 1
        fake.queue = []
        Object.assign(fake.state, {
          status: "idle",
          entryId: null,
          title: "",
          itemIndex: 0,
          itemCount: 0,
          chunk: 0,
        })
        emit()
      },
      speechSkip: async ({ blocks = 0, items = 0 }) => {
        fake.calls.push(["speechSkip", { blocks, items }])
        if (items !== 0 && fake.queue.length > 0) {
          fake.state.itemIndex = Math.min(
            Math.max(fake.state.itemIndex + items, 0),
            fake.queue.length - 1,
          )
          fake.state.chunk = 0
        } else if (blocks !== 0) {
          fake.state.chunk = Math.max(fake.state.chunk + blocks, 0)
        }
        applyCurrent()
        emit()
      },
      speechSetRate: async ({ rate }) => {
        fake.calls.push(["speechSetRate", rate])
        fake.state.rate = rate
        emit()
      },
      haptic: async () => {},
    }
    fake.plugin = plugin
    globalThis.__fakeBridge = fake
    globalThis.Capacitor = { Plugins: { NewsFluxNative: plugin } }
  })

/** Every call the reader made to the fake phone, as [method, ...details]. */
export const fakeBridgeCalls = (page) => page.evaluate(() => globalThis.__fakeBridge.calls)

/** The queue the fake phone holds. */
export const fakeBridgeQueue = (page) =>
  page.evaluate(() =>
    globalThis.__fakeBridge.queue.map(({ entryId, title, source }) => ({ entryId, title, source })),
  )
