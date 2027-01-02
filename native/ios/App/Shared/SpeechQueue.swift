import Foundation

/// The position in what is being read: story, sentence group ("chunk") and paragraph ("block").
struct SpeechQueue {
    /// A calm reading speed, only to draw the progress bar.
    static let charactersPerSecond = 14.0
    /// The queue of stories to listen to never holds more than this many.
    static let maxItems = 30

    private(set) var items: [SpeechItem]
    private(set) var index: Int
    var chunk: Int

    init(items: [SpeechItem], index: Int = 0, chunk: Int = 0) {
        self.items = items.filter { !$0.chunks.isEmpty }
        // An empty story before the chosen one must not shift the choice.
        let wanted = items.indices.contains(index) ? items[index] : items.first
        self.index = self.items.firstIndex { $0 == wanted } ?? 0
        self.chunk = 0
        if let item = self.items.indices.contains(self.index) ? self.items[self.index] : nil {
            self.chunk = min(max(0, chunk), item.chunks.count - 1)
        }
    }

    var item: SpeechItem? { items.indices.contains(index) ? items[index] : nil }
    var text: String? { item?.chunks[chunk].text }
    var block: Int { item?.chunks[chunk].block ?? 0 }
    var endsBlock: Bool {
        guard let chunks = item?.chunks, chunk + 1 < chunks.count else { return true }
        return chunks[chunk + 1].block != block
    }

    /// Puts stories at the end of the queue: the same story is not added twice and the limit holds.
    /// Returns how many were appended.
    @discardableResult
    mutating func append(_ added: [SpeechItem]) -> Int {
        var count = 0
        for item in added where !item.chunks.isEmpty
            && !items.contains(where: { $0.entryId == item.entryId }) && items.count < Self.maxItems
        {
            items.append(item)
            count += 1
        }
        return count
    }

    /// Takes one story out. The one being read gives way to the next: the index stays on what
    /// follows the removed one, from its beginning. With none after it, the index is left past
    /// the end and the player stops.
    @discardableResult
    mutating func remove(entryId: Int) -> Bool {
        guard let position = items.firstIndex(where: { $0.entryId == entryId }) else { return false }
        items.remove(at: position)
        if position < index {
            index -= 1
        } else if position == index {
            chunk = 0
        }
        if items.isEmpty {
            index = 0
            chunk = 0
        }
        return true
    }

    mutating func advance() -> Bool {
        guard let item else { return false }
        if chunk + 1 < item.chunks.count {
            chunk += 1
            return true
        }
        guard index + 1 < items.count else { return false }
        index += 1
        chunk = 0
        return true
    }

    mutating func skip(items count: Int) {
        guard !items.isEmpty else { return }
        let next = min(max(0, index + count), items.count - 1)
        if next != index || count < 0 { chunk = 0 }
        index = next
    }

    mutating func skip(blocks count: Int) {
        guard let item, count != 0 else { return }
        let numbers = item.chunks.map(\.block).reduce(into: [Int]()) { if $0.last != $1 { $0.append($1) } }
        guard let position = numbers.firstIndex(of: block) else { return }
        let target = numbers[min(max(0, position + count), numbers.count - 1)]
        if target != block || count < 0 { chunk = item.chunks.firstIndex { $0.block == target } ?? 0 }
    }

    func seconds(rate: Double) -> Double { length(item?.chunks[...] ?? [], rate) }
    func elapsed(rate: Double) -> Double { length(item?.chunks[..<chunk] ?? [], rate) }
    func chunkSeconds(rate: Double) -> Double { length(item?.chunks[chunk...chunk] ?? [], rate) }

    private func length(_ chunks: ArraySlice<SpeechItem.Chunk>, _ rate: Double) -> Double {
        Double(chunks.reduce(0) { $0 + $1.text.count }) / (Self.charactersPerSecond * rate)
    }
}
