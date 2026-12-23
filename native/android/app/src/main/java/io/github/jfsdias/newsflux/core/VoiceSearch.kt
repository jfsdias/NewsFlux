package io.github.jfsdias.newsflux.core

import java.text.Normalizer

/**
 * Voice search in the car and with the assistant ("play Folha de S.Paulo on
 * NewsFlux"), as docs/native-bridge.md: match without accents or case, a source
 * by name first (the whole name, then every word of the query in the name, then
 * every word of the name in the query: "Folha de São Paulo" is "Folha de S.Paulo"),
 * else the stories of the snapshot whose title or source has every word; an
 * empty query is the Essentials. No match is an empty result, never an error.
 * Pure logic, unit-tested on the JVM.
 */
object VoiceSearch {

    /** Case and diacritics folded away, so " cafés " finds "cafe". */
    fun fold(text: String): String = Normalizer.normalize(text, Normalizer.Form.NFD)
        .replace(Regex("\\p{Mn}+"), "")
        .lowercase()

    private fun words(text: String): List<String> =
        fold(text).split(Regex("\\s+")).filter { it.isNotEmpty() }

    /** The words that tell a name apart: the ones with 3 letters or more, or all when it has none ("G1"). */
    private fun nameWords(title: String): List<String> {
        val all = fold(title).split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }
        return all.filter { it.length >= 3 }.ifEmpty { all }
    }

    /**
     * The stories a query means. [sourceStories] gives the unread stories of a
     * source through SourceStories. An empty query is the unread Essentials.
     */
    suspend fun match(
        query: String,
        sources: List<Source>,
        snapshot: Snapshot?,
        sourceStories: suspend (Long) -> List<Story>,
    ): List<Story> {
        val q = fold(query).trim()
        if (q.isEmpty()) return snapshot?.essentials.orEmpty().filter { !it.read }
        val source = sources.firstOrNull { fold(it.title) == q }
            ?: sources.firstOrNull { s -> words(query).all { w -> fold(s.title).contains(w) } }
            ?: sources.map { it to nameWords(it.title) }
                .filter { (_, name) -> name.isNotEmpty() && words(query).containsAll(name) }
                .maxByOrNull { (_, name) -> name.sumOf(String::length) }?.first
        if (source != null) return sourceStories(source.id)
        val ws = words(query)
        if (ws.isEmpty()) return emptyList()
        val stories = snapshot?.let { (it.essentials + it.latest).distinctBy(Story::id) }.orEmpty()
        return stories.filter { story -> ws.all { w -> fold(story.title).contains(w) || fold(story.source).contains(w) } }
    }
}
