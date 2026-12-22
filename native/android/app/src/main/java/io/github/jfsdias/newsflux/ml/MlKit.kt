package io.github.jfsdias.newsflux.ml

import kotlinx.coroutines.suspendCancellableCoroutine
import java.lang.reflect.Proxy
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/**
 * On-device ML Kit: language identification and translation. The thin SDKs
 * publish their public API only to the runtime classpath in this toolchain, so
 * the same SDK is called through reflection; models are downloaded on demand
 * (the system shows the download prompt when required).
 */
object MlKit {

    private fun cls(name: String): Class<*> = Class.forName(name)

    /** Awaits a com.google.android.gms.tasks.Task through its listener interfaces. */
    private suspend fun awaitTask(task: Any): Any? = suspendCancellableCoroutine { cont ->
        val successClass = cls("com.google.android.gms.tasks.OnSuccessListener")
        val failureClass = cls("com.google.android.gms.tasks.OnFailureListener")
        val loader = successClass.classLoader
        val onSuccess = Proxy.newProxyInstance(loader, arrayOf(successClass)) { _, method, args ->
            if (method.name == "onSuccess" && cont.isActive) cont.resume(args?.get(0))
            null
        }
        val onFailure = Proxy.newProxyInstance(loader, arrayOf(failureClass)) { _, method, args ->
            if (method.name == "onFailure" && cont.isActive) {
                cont.resumeWithException(args?.get(0) as? Exception ?: RuntimeException("ML Kit task failed"))
            }
            null
        }
        task.javaClass.getMethod("addOnSuccessListener", successClass).invoke(task, onSuccess)
        task.javaClass.getMethod("addOnFailureListener", failureClass).invoke(task, onFailure)
    }

    /** Detects the BCP 47 language of a text; "" when undetermined. */
    suspend fun detectLanguage(text: String): String {
        if (text.isBlank()) return ""
        return try {
            val builderClass = cls("com.google.mlkit.nlp.languageid.LanguageIdentificationOptions\$Builder")
            val builder = builderClass.getConstructor().newInstance()
            builderClass.getMethod("setConfidenceThreshold", Float::class.javaPrimitiveType).invoke(builder, 0.4f)
            val options = builderClass.getMethod("build").invoke(builder)
            val client = cls("com.google.mlkit.nlp.languageid.LanguageIdentification")
                .getMethod("getClient", options.javaClass)
                .invoke(null, options)
            val task = client.javaClass.getMethod("identifyLanguage", String::class.java).invoke(client, text)
            val tag = awaitTask(task) as? String
            try {
                client.javaClass.getMethod("close").invoke(client)
            } catch (_: Exception) {}
            if (tag == null || tag == "und") "" else tag
        } catch (_: Exception) {
            ""
        }
    }

    /**
     * Translates [texts] from [source] (may be "" to detect) to [target],
     * keeping the array aligned. Returns the translated texts and the
     * detected source language actually used.
     */
    suspend fun translate(texts: List<String>, source: String, target: String): Pair<List<String>, String> {
        if (texts.isEmpty()) return emptyList<String>() to source
        val effectiveSource = if (source.isNotEmpty()) source
        else detectLanguage(texts.first().take(500)).ifEmpty { "en" }
        val builderClass = cls("com.google.mlkit.nlp.translate.TranslatorOptions\$Builder")
        val builder = builderClass.getConstructor().newInstance()
        builderClass.getMethod("setSourceLanguage", String::class.java).invoke(builder, effectiveSource)
        builderClass.getMethod("setTargetLanguage", String::class.java).invoke(builder, target)
        val options = builderClass.getMethod("build").invoke(builder)
        val translation = cls("com.google.mlkit.nlp.translate.Translation")
        val translator = translation.getMethod("getClient", options.javaClass).invoke(null, options)
        try {
            // Downloads the model on demand; may show the system download prompt.
            awaitTask(translator.javaClass.getMethod("downloadModelIfNeeded").invoke(translator))
            val out = texts.map { text ->
                if (text.isEmpty()) "" else awaitTask(
                    translator.javaClass.getMethod("translate", String::class.java).invoke(translator, text),
                ) as String
            }
            return out to effectiveSource
        } finally {
            try {
                translator.javaClass.getMethod("close").invoke(translator)
            } catch (_: Exception) {}
        }
    }

    /** Whether the on-device translation SDK is present at all. */
    fun translateSupported(): Boolean = try {
        cls("com.google.mlkit.nlp.translate.Translation")
        cls("com.google.mlkit.nlp.translate.TranslateLanguage")
        true
    } catch (_: Exception) {
        false
    }
}
