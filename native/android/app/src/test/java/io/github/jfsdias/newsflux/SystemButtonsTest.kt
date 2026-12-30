package io.github.jfsdias.newsflux

import io.github.jfsdias.newsflux.core.SystemButtons
import io.github.jfsdias.newsflux.core.SystemButtons.Edges
import org.junit.Assert.assertEquals
import org.junit.Test

class SystemButtonsTest {
    private val none = Edges(0, 0, 0)

    @Test
    fun theThreeButtonsKeepTheirStrip() {
        assertEquals(Edges(0, 0, 126), SystemButtons.strip(bars = Edges(0, 0, 126), tappable = Edges(0, 0, 126)))
    }

    @Test
    fun aGestureLineLiesOverThePage() {
        assertEquals(none, SystemButtons.strip(bars = Edges(0, 0, 63), tappable = none))
    }

    @Test
    fun onItsSideThePhoneHasTheButtonsAtTheSide() {
        assertEquals(Edges(126, 0, 0), SystemButtons.strip(bars = Edges(126, 0, 0), tappable = Edges(126, 0, 0)))
        assertEquals(Edges(0, 126, 0), SystemButtons.strip(bars = Edges(90, 126, 0), tappable = Edges(0, 126, 0)))
    }

    // The window already ends above the keyboard, and the buttons are below it.
    @Test
    fun underTheKeyboardThereIsNothingToKeep() {
        assertEquals(none, SystemButtons.strip(bars = none, tappable = Edges(0, 0, 126)))
    }
}
