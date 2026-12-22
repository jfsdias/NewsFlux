package io.github.jfsdias.newsflux.core

/**
 * Turns snapshot stories into something to listen to when the reader itself
 * is not open. Ported from the iPhone SpeechBuilder. Pure logic; the language
 * is detected on the device and passed in. Unit-tested on the JVM.
 */
object SpeechItems {

    const val MAX_ITEMS = Snapshot.MAX_ESSENTIALS
    const val MAX_CHUNK = 280

    /** What to read or listen to next: the unread Essentials, else the newest unread. */
    fun Snapshot.upNext(): List<Story> {
        val unreadEssentials = essentials.filter { !it.read }
        return if (unreadEssentials.isNotEmpty()) unreadEssentials
        else latest.filter { !it.read }.take(MAX_ITEMS)
    }

    fun fromSnapshot(snapshot: Snapshot, lang: (Story) -> String = { "" }): List<SpeechItem> =
        snapshot.upNext().take(MAX_ITEMS).map { item(it, lang(it)) }

    fun item(story: Story, lang: String): SpeechItem {
        val chunks = ArrayList<SpeechChunk>()
        chunks.add(SpeechChunk(story.title, 0))
        var block = 0
        if (story.source.isNotEmpty()) {
            block += 1
            chunks.add(SpeechChunk(story.source, block))
        }
        // The excerpt of many feeds starts with the title again.
        var excerpt = story.excerpt
        if (story.title.isNotEmpty() && excerpt.lowercase().startsWith(story.title.lowercase())) {
            excerpt = excerpt.drop(story.title.length).dropWhile { " .:-–—|\n".contains(it) }
        }
        if (excerpt.isNotEmpty()) {
            block += 1
            for (sentence in Html.sentences(excerpt, MAX_CHUNK)) {
                chunks.add(SpeechChunk(sentence, block))
            }
        }
        return SpeechItem(
            entryId = story.id,
            title = story.title,
            source = story.source,
            image = story.image,
            lang = lang,
            chunks = chunks,
        )
    }
}
