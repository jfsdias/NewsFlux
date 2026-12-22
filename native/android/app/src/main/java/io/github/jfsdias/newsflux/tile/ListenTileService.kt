package io.github.jfsdias.newsflux.tile

import android.content.ComponentName
import android.content.Context
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import io.github.jfsdias.newsflux.listen.Listen

/** Quick Settings tile: reads the Essentials aloud, or pauses and goes on. */
class ListenTileService : TileService() {

    override fun onStartListening() {
        val tile = qsTile ?: return
        tile.state = if (Listen.state.status == "playing") Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        tile.updateTile()
    }

    override fun onClick() = Listen.toggle(this)

    companion object {
        fun update(context: Context) = try {
            requestListeningState(context, ComponentName(context, ListenTileService::class.java))
        } catch (_: RuntimeException) {
            // The tile was never added.
        }
    }
}
