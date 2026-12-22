package io.github.jfsdias.newsflux

import io.github.jfsdias.newsflux.core.Addresses
import io.github.jfsdias.newsflux.core.Change
import io.github.jfsdias.newsflux.core.ChangeQueue
import io.github.jfsdias.newsflux.core.Html
import io.github.jfsdias.newsflux.core.KeyValueStore
import io.github.jfsdias.newsflux.core.Merge
import io.github.jfsdias.newsflux.core.MinifluxClient
import io.github.jfsdias.newsflux.core.NotificationSettings
import io.github.jfsdias.newsflux.core.Routes
import io.github.jfsdias.newsflux.core.Snapshot
import io.github.jfsdias.newsflux.core.SpeechChunk
import io.github.jfsdias.newsflux.core.SpeechItem
import io.github.jfsdias.newsflux.core.SpeechItems
import io.github.jfsdias.newsflux.core.SpeechNav
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.core.Story
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import io.github.jfsdias.newsflux.notify.Notifier
import io.github.jfsdias.newsflux.notify.Pictures
import org.junit.Test

/** In-memory KeyValueStore so the Store logic runs on the JVM. */
class MemoryKv : KeyValueStore {
    val map = HashMap<String, String?>()
    override fun get(key: String): String? = map[key]
    override fun put(key: String, value: String?) {
        if (value == null) map.remove(key) else map[key] = value
    }
    override fun clear() = map.clear()
}

private fun story(id: Long, read: Boolean = false, at: String = "2026-12-21T10:00:00Z") = Story(
    id, "Story $id", "Feed", 7, at, "https://example.org/$id",
    "First sentence. Second sentence.", "", false, read,
)

private fun snapshot(ids: List<Long>, unread: Int? = null) = Snapshot(
    "2026-12-21T10:00:00Z", unread ?: ids.size,
    ids.take(2).map { story(it) }, ids.map { story(it) },
)

class StoreTest {

    private fun newStore() = Store(MemoryKv())

    @Test
    fun changeIsVisibleAtOnceQueuedAndTold() {
        val store = newStore()
        store.publish(snapshot(listOf(1, 2, 3)))
        store.change(Change(1, read = true))
        assertEquals(2, store.getSnapshot()?.unread)
        assertEquals(true, store.getSnapshot()?.essentials?.first()?.read)
        assertEquals(listOf(Change(1, read = true)), store.getQueue().toList())
        assertEquals(listOf(Change(1, read = true)), store.takeOutbox())
        assertEquals(emptyList<Change>(), store.takeOutbox())
    }

    @Test
    fun waitingChangesWinOverAnOlderSnapshot() {
        val store = newStore()
        store.change(Change(1, read = true))
        assertEquals(true, store.publish(snapshot(listOf(1, 2))).story(1)?.read)
    }

    @Test
    fun queueKeepsTheLatestValueAndItsLimit() {
        val merged = ChangeQueue.merge(
            listOf(Change(1, read = true, starred = true)),
            listOf(Change(1, starred = false)),
        )
        assertEquals(listOf(Change(1, read = true, starred = false)), merged)
        val many = ChangeQueue.merge(emptyList(), (1..250L).map { Change(it, read = true) })
        assertEquals(200, many.size)
        assertEquals(250L, many.last().id)
    }

    @Test
    fun sentKeepsAChoiceMadeMeanwhile() {
        val store = newStore()
        store.change(Change(1, starred = true))
        store.change(Change(1, starred = false))
        store.sent(listOf(Change(1, starred = true)))
        assertEquals(listOf(Change(1, starred = false)), store.getQueue().toList())
        store.sent(listOf(Change(1, starred = false)))
        assertEquals(emptyList<Change>(), store.getQueue().toList())
    }

    @Test
    fun firstRunRecordsWithoutNews() {
        val store = newStore()
        assertEquals(emptySet<Long>(), store.newIdsAmong(listOf(1, 2)))
        assertEquals(setOf(3L), store.newIdsAmong(listOf(1, 2, 3)))
        assertEquals(emptySet<Long>(), store.newIdsAmong(listOf(3)))
    }

    @Test
    fun seenKeepsInsertionOrderAndAtMost2000() {
        val store = newStore()
        store.markSeen((1..2500L).toList())
        val seen = store.seenIds()
        assertEquals(2000, seen.size)
        assertTrue(2500L in seen)
        assertFalse(1L in seen)
        assertEquals(501L, seen.first())
    }
}

class MergeTest {

    @Test
    fun mergeKeepsEssentialsOrderWithoutReadStories() {
        val old = Snapshot("", 3, listOf(story(3), story(1), story(2)), emptyList())
        val next = Merge.mergeSnapshot(old, 2, listOf(story(1), story(3)), "now")
        assertEquals(listOf(3L, 1L), next.essentials.map { it.id })
        assertEquals(2, next.unread)
    }

    @Test
    fun mergeKeepsAStoryOlderThanTheAnswer() {
        val old = Snapshot("", 500, listOf(story(9, at = "2026-12-01T10:00:00Z")), emptyList())
        val next = Merge.mergeSnapshot(old, 500, listOf(story(1), story(2)), "now")
        assertEquals(listOf(9L), next.essentials.map { it.id })
    }

    @Test
    fun mergeKeepsOwnTextAndTakesStarredFromFresh() {
        val oldStory = story(1).copy(excerpt = "own text", image = "https://img/own.png")
        val old = Snapshot("", 1, listOf(oldStory), listOf(oldStory))
        val fresh = story(1).copy(starred = true, excerpt = "fresh", image = "")
        val next = Merge.mergeSnapshot(old, 1, listOf(fresh), "now")
        assertEquals("own text", next.essentials[0].excerpt)
        assertEquals("https://img/own.png", next.essentials[0].image)
        assertTrue(next.essentials[0].starred)
    }

    @Test
    fun applyChangeAdjustsUnreadOncePerStoryAndAppliesBothFields() {
        val snap = snapshot(listOf(1, 2, 3))
        val changed = Merge.applyChange(snap, setOf(1), read = true, starred = true)
        assertEquals(2, changed.unread)
        assertTrue(changed.story(1)!!.read)
        assertTrue(changed.story(1)!!.starred)
        // Applying the same change again does not adjust the count again.
        val again = Merge.applyChange(changed, setOf(1), read = true, starred = true)
        assertEquals(2, again.unread)
    }
}

class RoutesTest {

    @Test
    fun links() {
        assertEquals(Routes.catchUp, Routes.fromLink("newsflux://open/catch-up"))
        assertEquals(Routes.entry(42), Routes.fromLink("newsflux://open/entry/42"))
        assertEquals(Routes.listen, Routes.fromLink("newsflux://open/listen"))
        assertEquals(Routes.search, Routes.fromLink("newsflux://open/search"))
        assertEquals(Routes.Launch("/all", ""), Routes.fromLink("newsflux://open/all"))
        assertEquals(Routes.Launch("/sources", ""), Routes.fromLink("newsflux://open/sources"))
        assertEquals(Routes.starred, Routes.fromLink("newsflux://open/starred"))
        assertEquals(Routes.home, Routes.fromLink("newsflux://open/entry/-1"))
        assertEquals(Routes.home, Routes.fromLink("newsflux://delete/everything"))
        assertEquals(Routes.home, Routes.fromLink("https://example.org"))
        val wanted = "/subscribe?url=https%3A%2F%2Fexample.org%2Ffeed%3Fa%3D1%26b%3D2"
        assertEquals(wanted, Routes.fromLink("feed://example.org/feed?a=1&b=2").route)
        assertEquals(wanted, Routes.fromLink("feed:https://example.org/feed?a=1&b=2").route)
        assertEquals(wanted, Routes.fromLink("feeds://example.org/feed?a=1&b=2").route)
        assertEquals(
            wanted,
            Routes.fromLink("newsflux://subscribe?url=https%3A%2F%2Fexample.org%2Ffeed%3Fa%3D1%26b%3D2").route,
        )
        assertEquals(Routes.home, Routes.fromLink("newsflux://subscribe?url=javascript:alert(1)"))
        for (item in listOf(Routes.home, Routes.catchUp, Routes.starred, Routes.listen, Routes.search, Routes.entry(5))) {
            assertEquals(item, Routes.fromLink(Routes.linkOf(item)))
        }
    }

    @Test
    fun listenAndSearchKeepTheCurrentPage() {
        assertEquals(Routes.Launch("", "listen"), Routes.listen)
        assertEquals(Routes.Launch("", "search"), Routes.fromLink("newsflux://open/search"))
        assertEquals(Routes.Launch("", "search"), Routes.searching(""))
        assertEquals("/all?search=hello%20world", Routes.searching("hello world").route)
    }

    @Test
    fun sanitizeKeepsOnlyKnownRoutes() {
        assertEquals(Routes.entry(3), Routes.sanitize("/entry/3", ""))
        assertEquals(Routes.home, Routes.sanitize("/entry/abc", ""))
        assertEquals(Routes.home, Routes.sanitize("/admin", "listen"))
        assertEquals(Routes.listen, Routes.sanitize("", "listen"))
        assertEquals(Routes.home, Routes.sanitize("/", "delete"))
        val route = "/subscribe?url=https%3A%2F%2Fexample.org%2Ffeed%3Fa%3D1%26b%3D2"
        assertEquals(route, Routes.sanitize(route, "").route)
        assertEquals(Routes.home, Routes.sanitize("/subscribe?url=javascript:alert(1)", ""))
    }

    @Test
    fun apiPathStaysOnReaderOrigin() {
        val reader = "https://news.example.org"
        assertEquals(reader + "/api/x?y=1", Addresses.serviceUrl("/api/x?y=1", reader))
        assertEquals(reader + "/api/x?q=a..z", Addresses.serviceUrl("/api/x?q=a..z", reader))
        for (bad in listOf("/v1/entries", "/api/../v1", "/api/%2e%2e/v1", "//evil.example/api/", "https://evil.example/api/")) {
            assertNull(Addresses.serviceUrl(bad, reader))
        }
    }
}

class AddressesTest {
    @Test
    fun knowsPrivateAddresses() {
        fun private(text: String) = Addresses.isPrivate(java.net.InetAddress.getByName(text).address)
        for (text in listOf("10.0.2.2", "172.16.0.1", "172.31.9.9", "192.168.1.20", "169.254.3.4", "100.64.0.1", "100.127.255.1", "fd7a:115c::1", "fe80::1")) {
            assertTrue(text, private(text))
        }
        for (text in listOf("8.8.8.8", "172.32.0.1", "192.169.0.1", "100.128.0.1", "100.63.0.1", "2606:4700::1111")) {
            assertFalse(text, private(text))
        }
    }


    @Test
    fun serverAddresses() {
        assertEquals("https://rss.example.org/miniflux", Addresses.server(" https://rss.example.org/miniflux/ "))
        for (bad in listOf("http://example.org", "https://a:b@example.org", "https://example.org?x=1", "ftp://x", "")) {
            assertNull(Addresses.server(bad))
        }
    }
}

class HtmlTest {

    @Test
    fun plainText() {
        assertEquals(
            "Olá, mundo – dia B & C",
            Html.text("<p>Ol&aacute;,&nbsp;mundo &#8211; <b>dia</b></p><script>x()</script><p>B &amp; C"),
        )
        assertEquals("a & b &unknown; A", Html.decode("a & b &unknown; &#x41;"))
        assertEquals(
            "https://example.org/a.jpg?x=1&y=2",
            Html.firstImage("""<img class="a" src="https://example.org/a.jpg?x=1&amp;y=2">"""),
        )
        assertEquals("One sentence here.", Html.shorten("One sentence here. Another that is longer.", 30))
        // Emoji above U+FFFF decode with toChars.
        assertEquals("a \uD83D\uDE00 b", Html.decode("a &#x1F600; b"))
        // Block tags separate words; inline tags do not split a word.
        assertEquals("two blocks one word", Html.text("<p>two blocks</p><p>one <b>word</b></p>"))
    }

    @Test
    fun excerptIsCappedAndCutAtSentenceOrWord() {
        val big = "<p>" + "word ".repeat(300) + "</p>"
        val excerpt = Html.excerpt(big)
        assertTrue(excerpt.length <= 600)
        assertFalse(excerpt.endsWith("wor")) // never mid-word
    }
}

class ServerAnswerTest {

    @Test
    fun parseEntriesLiteral() {
        val data = """{"total":2,"entries":[{"id":5,"title":"A &amp; B","url":"https://e.org/5","published_at":"2026-12-21T10:00:00.123456-03:00","content":"<p>Text</p>","starred":true,"status":"unread","feed_id":3,"feed":{"title":"F"},"enclosures":[{"url":"https://e.org/i.jpg","mime_type":"image/jpeg"}]},{"id":6,"enclosures":null}]}"""
        val (total, stories) = MinifluxClient.parseEntries(data)
        assertEquals(2, total)
        assertEquals("A & B", stories[0].title)
        assertEquals("https://e.org/i.jpg", stories[0].image)
        assertEquals("2026-12-21T10:00:00.123456-03:00", stories[0].publishedAt)
        assertEquals("Untitled story", stories[1].title)
        assertEquals("", stories[1].image)
    }
}

class SpeechNavTest {

    private fun item(id: Long, blocks: List<Int>) = SpeechItem(
        id, "T$id", "", "", "en", blocks.map { SpeechChunk("text", it) },
    )

    @Test
    fun queueNavigation() {
        var nav = SpeechNav(listOf(item(0, emptyList()), item(1, listOf(0, 1, 1, 2)), item(2, listOf(0))), index = 1)
        assertEquals(1L, nav.item?.entryId)
        nav.skipBlocks(1)
        assertEquals(1, nav.chunk)
        assertTrue(nav.advance())
        nav.skipBlocks(1)
        assertEquals(2, nav.block)
        nav.skipBlocks(9)
        assertEquals(3, nav.chunk)
        assertTrue(nav.advance())
        assertEquals(2L, nav.item?.entryId)
        assertFalse(nav.advance())
        nav.skip(itemsCount = -5)
        assertEquals(1L, nav.item?.entryId)
        assertNull(SpeechNav(emptyList()).text)
    }
}

class SpeechItemsTest {

    @Test
    fun itemChunksTitleSourceAndDedupedExcerpt() {
        val s = story(1).copy(
            title = "O governo anunciou hoje novas medidas",
            excerpt = "O governo anunciou hoje novas medidas. A decisão foi publicada nesta terça-feira em Brasília.",
        )
        val speech = SpeechItems.item(s, "pt")
        assertEquals("pt", speech.lang)
        assertEquals(
            listOf(s.title, "Feed", "A decisão foi publicada nesta terça-feira em Brasília."),
            speech.chunks.map { it.text },
        )
        assertEquals(3, speech.blockCount)
    }

    @Test
    fun upNextPrefersUnreadEssentials() {
        val snap = Snapshot("t", 9, listOf(story(1), story(2, read = true)), listOf(story(3)))
        assertEquals(listOf(1L), SpeechItems.fromSnapshot(snap).map { it.entryId })
        val snap2 = Snapshot("t", 9, listOf(story(2, read = true)), (1..12).map { story(it.toLong()) })
        assertEquals(8, SpeechItems.fromSnapshot(snap2).size)
    }
}

class TimesTest {

    @Test
    fun onlyValidTimesInOrderAtMostThree() {
        val settings = NotificationSettings(false, true, emptyList(), true, listOf("18:30", "07:00", "25:00", "7:00", "12:00", "20:00"))
        assertEquals(listOf(7 to 0, 12 to 0, 18 to 30), settings.times)
    }
}

class NotificationsTest {
    @Test
    fun aStoryReadElsewhereLosesItsNotification() {
        assertEquals(listOf(7L), Notifier.noLongerUnread(listOf(7, 8), setOf(8, 9), complete = true))
        // 100 newest of many: story 3 may still be unread, story 12 is not.
        assertEquals(listOf(12L), Notifier.noLongerUnread(listOf(3, 12), setOf(10, 11, 13), complete = false))
        assertEquals(emptyList<Long>(), Notifier.noLongerUnread(listOf(3), emptySet(), complete = false))
    }

    @Test
    fun picturesShrinkButStaySharp() {
        assertEquals(1, Pictures.sample(300, 200, 192))
        assertEquals(4, Pictures.sample(1600, 900, 192))
        assertEquals(1, Pictures.sample(-1, -1, 192))
    }
}
