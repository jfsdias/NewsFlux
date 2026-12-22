package io.github.jfsdias.newsflux.core

import kotlin.math.roundToInt

/**
 * Fold posture conversion. Pure logic, unit-tested on the JVM; the Android
 * constants are passed in as ints by the caller.
 */
object Posture {

    // Mirrors androidx.window.layout.FoldingFeature constants.
    const val STATE_HALF_OPENED = 1
    const val STATE_FLAT = 2
    const val ORIENTATION_VERTICAL = 0
    const val ORIENTATION_HORIZONTAL = 1

    data class CssRect(val left: Int, val top: Int, val right: Int, val bottom: Int)

    data class PostureInfo(
        val posture: String, // "flat" | "half-opened" | "none"
        val axis: String,    // "vertical" | "horizontal" | ""
        val bounds: CssRect,
    )

    fun postureName(state: Int): String = when (state) {
        STATE_FLAT -> "flat"
        STATE_HALF_OPENED -> "half-opened"
        else -> "none"
    }

    fun axisName(orientation: Int): String = when (orientation) {
        ORIENTATION_VERTICAL -> "vertical"
        ORIENTATION_HORIZONTAL -> "horizontal"
        else -> ""
    }

    /**
     * Converts a fold feature's window-coordinate bounds to CSS pixels relative
     * to the WebView: (window coord - view location in window) / density.
     */
    fun toCssRect(
        boundsLeft: Int, boundsTop: Int, boundsRight: Int, boundsBottom: Int,
        viewXInWindow: Int, viewYInWindow: Int,
        density: Float,
    ): CssRect {
        val d = if (density > 0f) density else 1f
        return CssRect(
            ((boundsLeft - viewXInWindow) / d).roundToInt(),
            ((boundsTop - viewYInWindow) / d).roundToInt(),
            ((boundsRight - viewXInWindow) / d).roundToInt(),
            ((boundsBottom - viewYInWindow) / d).roundToInt(),
        )
    }
}
