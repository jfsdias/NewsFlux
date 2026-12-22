package io.github.jfsdias.newsflux.fold

import io.github.jfsdias.newsflux.core.Posture

/** Latest fold posture in CSS pixels relative to the WebView; set by MainActivity. */
object FoldTracker {

    @Volatile
    var latest: Posture.PostureInfo? = null

    fun update(posture: Posture.PostureInfo) {
        latest = posture
    }
}
