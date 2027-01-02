package io.github.jfsdias.newsflux.core

/**
 * The position in what is being read: story, sentence group ("chunk") and
 * paragraph ("block"). Ported from the iPhone SpeechQueue. Pure logic,
 * unit-tested on the JVM.
 */
class SpeechNav(items: List<SpeechItem>, index: Int = 0, chunk: Int = 0) {

    var items: List<SpeechItem> = items.filter { it.chunks.isNotEmpty() }
        private set
    var index: Int = 0
        private set
    var chunk: Int = 0
        private set

    init {
        // An empty story before the chosen one must not shift the choice.
        val wanted = if (index in items.indices) items[index] else items.firstOrNull()
        this.index = this.items.indexOfFirst { it == wanted }.let { if (it >= 0) it else 0 }
        val item = this.items.getOrNull(this.index)
        this.chunk = item?.let { minOf(maxOf(chunk, 0), it.chunks.size - 1) } ?: 0
    }

    val item: SpeechItem? get() = items.getOrNull(index)
    val text: String? get() = item?.chunks?.getOrNull(chunk)?.text
    val block: Int get() = item?.chunks?.getOrNull(chunk)?.block ?: 0

    /**
     * Puts stories at the end of the queue: the same story is not added twice and the limit
     * holds. Returns how many were appended.
     */
    fun add(incoming: List<SpeechItem>): Int {
        val merged = merge(items, incoming)
        val added = merged.size - items.size
        if (added > 0) items = merged
        return added
    }

    /**
     * Takes one story out of the queue. The one being read gives way to the next: the index
     * stays on what follows the removed one, from its beginning. With none after it, the index
     * is left past the end and the player stops.
     */
    fun remove(entryId: Long): Boolean {
        val position = items.indexOfFirst { it.entryId == entryId }
        if (position < 0) return false
        val next = items.toMutableList()
        next.removeAt(position)
        items = next
        if (position < index) {
            index -= 1
        } else if (position == index) {
            chunk = 0
        }
        if (items.isEmpty()) {
            index = 0
            chunk = 0
        }
        return true
    }

    fun advance(): Boolean {
        val item = item ?: return false
        if (chunk + 1 < item.chunks.size) {
            chunk++
            return true
        }
        if (index + 1 < items.size) {
            index++
            chunk = 0
            return true
        }
        return false
    }

    fun skip(itemsCount: Int) {
        if (items.isEmpty()) return
        val next = minOf(maxOf(index + itemsCount, 0), items.size - 1)
        if (next != index || itemsCount < 0) chunk = 0
        index = next
    }

    fun skipBlocks(count: Int) {
        val item = item ?: return
        if (count == 0) return
        val numbers = item.chunks.map { it.block }.fold(mutableListOf<Int>()) { acc, b ->
            if (acc.lastOrNull() != b) acc.add(b)
            acc
        }
        val position = numbers.indexOfFirst { it == block }
        if (position < 0) return
        val target = numbers[minOf(maxOf(position + count, 0), numbers.size - 1)]
        if (target != block || count < 0) {
            chunk = item.chunks.indexOfFirst { it.block == target }.let { if (it >= 0) it else 0 }
        }
    }

    /** Estimated times at normal speed, for the system player's progress bar. */
    fun durationMs(of: SpeechItem): Long = millis(of.chunks)
    val elapsedMs: Long get() = item?.let { millis(it.chunks.take(chunk)) } ?: 0
    val chunkMs: Long get() = item?.let { millis(listOf(it.chunks[chunk])) } ?: 0

    private fun millis(chunks: List<SpeechChunk>): Long = chunks.sumOf { it.text.length } * 1000L / CHARACTERS_PER_SECOND

    companion object {
        const val CHARACTERS_PER_SECOND = 15
        /** The queue of stories to listen to never holds more than this many. */
        const val MAX_ITEMS = 30

        /** The queue plus the incoming stories: no duplicates, no empty story, at most [MAX_ITEMS]. */
        fun merge(queue: List<SpeechItem>, incoming: List<SpeechItem>): List<SpeechItem> {
            val known = queue.map { it.entryId }.toHashSet()
            val out = queue.filter { it.chunks.isNotEmpty() }.toMutableList()
            for (item in incoming) {
                if (item.chunks.isEmpty() || !known.add(item.entryId)) continue
                if (out.size >= MAX_ITEMS) break
                out.add(item)
            }
            return out
        }
    }
}
