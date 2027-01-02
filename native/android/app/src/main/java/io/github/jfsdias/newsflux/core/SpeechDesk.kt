package io.github.jfsdias.newsflux.core

/** What the player has to read, and how fast (null keeps the speed). */
class SpeechRequest(val nav: SpeechNav, val rate: Float?)

/** The queue of the running player, as [SpeechDesk] needs it. */
interface SpeechReader {
    val hasQueue: Boolean
    fun navItems(): List<SpeechItem>
    fun addItems(items: List<SpeechItem>): Int
    fun removeItem(entryId: Long): Boolean

    /** Ends the reading by hand. */
    fun end()
}

/**
 * The one queue of stories to hear, whether the player already reads it or its service is still
 * starting. [run] names that queue: the app prepares the stories of one tap one after the other and
 * hands each over with the number it got at the tap, so a story meant for a queue that was replaced
 * or stopped meanwhile is refused instead of starting a player nobody asked for. Pure logic,
 * unit-tested on the JVM; only touched on the main thread.
 */
class SpeechDesk {

    /** What [add] answers: how many were appended, how many are queued now, and the queue's number. */
    data class Added(val added: Int, val queue: Int, val run: Int)

    /** The running player; null when there is none, or when it has nothing left to read. */
    var reader: SpeechReader? = null

    /** For the service that is starting; it takes this when it is up. */
    private var waiting: SpeechRequest? = null

    /**
     * Another number when the queue is replaced, stopped or fails. The end of the last story keeps
     * it: a story of the same tap that is ready only after it goes on from there.
     */
    var run = 1
        private set

    private val reading: SpeechReader? get() = reader?.takeIf { it.hasQueue }

    val items: List<SpeechItem> get() = reading?.navItems() ?: waiting?.nav?.items ?: emptyList()

    fun cut() {
        run += 1
    }

    fun wait(request: SpeechRequest) {
        waiting = request
    }

    fun take(): SpeechRequest? = waiting.also { waiting = null }

    /**
     * Puts stories at the end of the queue without touching the one being read. With no queue,
     * [begin] starts reading them; it says false when the system refuses, and then nothing is queued.
     */
    fun add(incoming: List<SpeechItem>, of: Int?, begin: (SpeechRequest) -> Boolean): Added {
        val reading = reading
        val request = waiting
        val added = when {
            of != null && of != run -> 0
            reading != null -> reading.addItems(incoming)
            request != null -> request.nav.add(incoming)
            else -> {
                val nav = SpeechNav(SpeechNav.merge(emptyList(), incoming))
                if (nav.item != null && begin(SpeechRequest(nav, null))) nav.items.size else 0
            }
        }
        return Added(added, items.size, run)
    }

    fun remove(entryId: Long): Boolean {
        reading?.let { return it.removeItem(entryId) }
        val request = waiting ?: return false
        val removed = request.nav.remove(entryId)
        if (request.nav.item == null) waiting = null
        return removed
    }

    /** By hand or at sign-out: also what the service was still going to read. */
    fun stop() {
        cut()
        waiting = null
        reading?.end()
    }
}
