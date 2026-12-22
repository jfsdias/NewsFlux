package io.github.jfsdias.newsflux.core

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Miniflux credentials encrypted with an AES-GCM key that never leaves the
 * AndroidKeyStore. No deprecated security-crypto dependency is used.
 */
class Credentials(context: Context) {

    private val appContext = context.applicationContext
    private val keyStore: KeyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "newsflux_session_key"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_TAG_BITS = 128
        private const val GCM_IV_BYTES = 12
    }

    data class Session(val server: String, val token: String, val readerUrl: String)

    private fun key(): SecretKey {
        (keyStore.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
            .apply { init(spec) }
            .generateKey()
    }

    /** Encrypts and stores the session triple. */
    fun save(session: Session) {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val plain = "${session.server}\n${session.token}\n${session.readerUrl}".toByteArray(Charsets.UTF_8)
        val ct = cipher.doFinal(plain)
        val blob = Base64.encodeToString(cipher.iv + ct, Base64.NO_WRAP)
        Store.of(appContext).saveSessionBlob(blob)
        Store.of(appContext).saveReaderUrl(session.readerUrl)
    }

    /** Returns the stored session triple, or null when absent or undecryptable. */
    fun load(): Session? {
        val blob = Store.of(appContext).getSessionBlob() ?: return null
        return try {
            val all = Base64.decode(blob, Base64.DEFAULT)
            val iv = all.copyOfRange(0, GCM_IV_BYTES)
            val ct = all.copyOfRange(GCM_IV_BYTES, all.size)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(GCM_TAG_BITS, iv))
            val parts = String(cipher.doFinal(ct), Charsets.UTF_8).split('\n')
            if (parts.size != 3) null else Session(parts[0], parts[1], parts[2])
        } catch (_: Exception) {
            null
        }
    }

    fun clear() {
        Store.of(appContext).saveSessionBlob(null)
        Store.of(appContext).saveReaderUrl("")
        try {
            if (keyStore.containsAlias(KEY_ALIAS)) keyStore.deleteEntry(KEY_ALIAS)
        } catch (_: Exception) {
            // Keystore housekeeping is best-effort; the encrypted blob is already gone.
        }
    }
}
