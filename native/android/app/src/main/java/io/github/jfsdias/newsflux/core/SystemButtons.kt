package io.github.jfsdias.newsflux.core

/**
 * The strip of the window that belongs to the system's own buttons (the three of the bar, or the
 * taskbar of an open Fold). The page ends above it. A gesture line has no buttons and lies over the
 * page, as Android intends. Pure logic, unit-tested on the JVM.
 */
object SystemButtons {

    data class Edges(val left: Int, val right: Int, val bottom: Int)

    /**
     * [bars] is what the bars take now (nothing at the bottom while the keyboard is open);
     * [tappable] says on which sides they have something to touch.
     */
    fun strip(bars: Edges, tappable: Edges): Edges = Edges(
        left = if (tappable.left > 0) bars.left else 0,
        right = if (tappable.right > 0) bars.right else 0,
        bottom = if (tappable.bottom > 0) bars.bottom else 0,
    )
}
