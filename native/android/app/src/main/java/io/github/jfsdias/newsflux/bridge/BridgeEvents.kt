package io.github.jfsdias.newsflux.bridge

import android.content.Context
import com.getcapacitor.JSObject
import io.github.jfsdias.newsflux.core.ChangeQueue
import io.github.jfsdias.newsflux.core.SpeechState
import io.github.jfsdias.newsflux.core.Store

/** Tells the open reader what happened outside it. Without a reader, changes wait in the store. */
object BridgeEvents {

    @Volatile
    var plugin: NewsFluxNative? = null

    fun speechState(state: SpeechState) {
        plugin?.emitSpeechState(state)
    }

    /** The last choice per story made in widgets and notifications since the last time, told once. */
    fun deliverChanges(context: Context) {
        val reader = plugin ?: return
        val changes = ChangeQueue.of(Store.of(context).takeOutbox())
        for ((kind, group) in changes.toList().groupBy { it.read to it.starred }) {
            reader.emitStoriesChanged(group.map { it.id }.toSet(), kind.first, kind.second)
        }
    }

    fun launch(route: String, action: String) {
        plugin?.emitLaunch(route, action)
    }

    fun foldPosture(posture: String, axis: String, bounds: JSObject) {
        plugin?.emitFoldPosture(posture, axis, bounds)
    }
}
