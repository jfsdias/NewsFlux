package io.github.jfsdias.newsflux.tile

import android.content.Context
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import io.github.jfsdias.newsflux.listen.ListenService

/**
 * Quick Settings tile "Listen": toggles play/pause; when nothing is running
 * it starts the Essentials.
 */
class ListenTileService : TileService() {

    companion object {
        fun refreshTile(context: Context) {
            val service = getService() ?: return
            service.updateTile()
        }

        @Volatile
        private var service: ListenTileService? = null

        private fun getService(): ListenTileService? = service
    }

    override fun onStartListening() {
        service = this
        updateTile()
        super.onStartListening()
    }

    override fun onStopListening() {
        service = null
        super.onStopListening()
    }

    override fun onClick() {
        super.onClick()
        ListenService.toggle(this)
        updateTile()
    }

    private fun updateTile() {
        val tile = qsTile ?: return
        val playing = ListenService.isPlaying()
        tile.state = if (playing) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        tile.label = "Listen"
        tile.updateTile()
    }
}
