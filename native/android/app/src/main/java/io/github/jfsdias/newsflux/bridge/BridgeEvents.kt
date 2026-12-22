package io.github.jfsdias.newsflux.bridge

import io.github.jfsdias.newsflux.core.SpeechState

/**
 * Delivers contract events to the web layer. The plugin registers itself in
 * load(); system-driven components (tile, notification, widget) call these
 * statics, which no-op when the app is not in the foreground with a bridge.
 */
object BridgeEvents {

    @Volatile
    var plugin: NewsFluxNative? = null

    fun speechState(state: SpeechState) {
        plugin?.emitSpeechState(state)
    }

    fun storiesChanged(ids: Set<Long>, read: Boolean? = null, starred: Boolean? = null) {
        plugin?.emitStoriesChanged(ids, read, starred)
    }

    fun launch(route: String, action: String) {
        plugin?.emitLaunch(route, action)
    }

    fun foldPosture(posture: String, axis: String, bounds: com.getcapacitor.JSObject) {
        plugin?.emitFoldPosture(posture, axis, bounds)
    }
}
