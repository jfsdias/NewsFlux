package io.github.jfsdias.newsflux.ml

import com.google.android.gms.tasks.Task
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.nl.languageid.LanguageIdentification
import com.google.mlkit.nl.languageid.LanguageIdentifier
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.TranslatorOptions
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** On-device language identification and translation. Each language is downloaded once, on first use. */
object MlKit {

    /** The [code] tells the reader why, next to a sentence of its own. */
    class NoTranslation(val code: String) : Exception(code)

    private suspend fun <T> Task<T>.await(): T = suspendCancellableCoroutine { waiting ->
        addOnCompleteListener { done ->
            val problem = done.exception
            when {
                !waiting.isActive -> Unit
                problem != null -> waiting.resumeWithException(problem)
                done.isCanceled -> waiting.cancel()
                else -> waiting.resume(done.result)
            }
        }
    }

    /** The BCP 47 language of a text; "" when undetermined. */
    suspend fun detectLanguage(text: String): String {
        if (text.isBlank()) return ""
        return try {
            LanguageIdentification.getClient().use { client ->
                val tag = client.identifyLanguage(text).await()
                if (tag == LanguageIdentifier.UNDETERMINED_LANGUAGE_TAG) "" else tag
            }
        } catch (_: Exception) {
            ""
        }
    }

    /** Translates [texts], keeping order and length; also returns the source language used. */
    suspend fun translate(texts: List<String>, source: String, target: String): Pair<List<String>, String> {
        if (texts.all { it.isBlank() }) return texts to source
        val from = source.ifEmpty { detectLanguage(texts.joinToString("\n").take(1000)) }
        val (known, wanted) = language(from) to language(target)
        if (known == null || wanted == null) throw NoTranslation("UNSUPPORTED_LANGUAGE")
        if (known == wanted) throw NoTranslation("SAME_LANGUAGE")
        val options = TranslatorOptions.Builder().setSourceLanguage(known).setTargetLanguage(wanted).build()
        return Translation.getClient(options).use { translator ->
            translator.downloadModelIfNeeded(DownloadConditions.Builder().build()).await()
            texts.map { if (it.isBlank()) it else translator.translate(it).await() } to from
        }
    }

    private fun language(tag: String): String? =
        TranslateLanguage.fromLanguageTag(tag.substringBefore('-').lowercase())
}
