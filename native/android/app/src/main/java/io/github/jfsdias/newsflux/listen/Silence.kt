package io.github.jfsdias.newsflux.listen

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack

/**
 * The voice comes from the text-to-speech app, so for the system NewsFlux itself plays nothing and
 * headphone buttons go elsewhere. A silent track of our own, only while reading, brings them here.
 */
internal class Silence(attributes: AudioAttributes) {

    private val track: AudioTrack? = runCatching {
        AudioTrack.Builder()
            .setAudioAttributes(attributes)
            .setAudioFormat(
                AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build(),
            )
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(RATE * 2)
            .build()
            .apply {
                write(ShortArray(RATE), 0, RATE)
                setLoopPoints(0, RATE, -1)
            }
    }.getOrNull()

    fun start() = act { play() }
    fun stop() = act { pause() }
    fun release() = act { release() }

    /** Without it only the headphone buttons are lost: never a reason to stop reading. */
    private fun act(change: AudioTrack.() -> Unit) {
        runCatching { track?.change() }
    }

    private companion object {
        const val RATE = 8000
    }
}
