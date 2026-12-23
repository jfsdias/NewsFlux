package io.github.jfsdias.newsflux.ml

import com.google.mlkit.genai.common.DownloadStatus
import com.google.mlkit.genai.common.ExperimentalGenAiApi
import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.common.GenAiException
import com.google.mlkit.genai.prompt.GenerateContentRequest
import com.google.mlkit.genai.prompt.Generation
import com.google.mlkit.genai.prompt.GenerativeModel
import com.google.mlkit.genai.prompt.SystemInstruction
import com.google.mlkit.genai.prompt.TextPart
import com.google.mlkit.genai.prompt.generateContentRequest
import io.github.jfsdias.newsflux.core.Html
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Gemini Nano on the phone, through the ML Kit Prompt API
 * (com.google.mlkit:genai-prompt). This is the only file that touches those
 * classes. The text never leaves the phone, nothing is generated without a
 * summarize call, and nothing — no text, title or answer — is ever logged.
 *
 * The class and method names were checked in the resolved artifact
 * (com.google.mlkit:genai-prompt:1.0.0 and genai-common:1.0.0):
 * Generation.getClient(), GenerativeModel.checkStatus/download/
 * generateContentStream/countTokens/getTokenLimit/close,
 * generateContentRequest(...), FeatureStatus, DownloadStatus and
 * GenAiException.ErrorCode.
 */
@OptIn(ExperimentalGenAiApi::class)
object PhoneModel {

    const val NAME = "Gemini Nano"

    /** The phone's abilities now, as in docs/native-bridge.md. */
    data class Intelligence(val summarize: Boolean, val reason: String, val progress: Double?)

    /** The reject code of a summary, as in docs/native-bridge.md. */
    class SummaryError(val code: String) : Exception(code)

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var model: GenerativeModel? = null

    @Volatile
    private var progress: Double? = null

    private val downloading = AtomicBoolean(false)

    @Synchronized
    private fun client(): GenerativeModel = model ?: Generation.getClient().also { model = it }

    /** The model's status now; any exception becomes UNAVAILABLE, never a crash. */
    suspend fun intelligence(): Intelligence = try {
        when (client().checkStatus()) {
            FeatureStatus.AVAILABLE -> Intelligence(true, "", null)
            // A download just asked for takes a moment to show in the status.
            FeatureStatus.DOWNLOADABLE ->
                if (downloading.get()) Intelligence(false, "PREPARING", progress) else Intelligence(false, "NEEDS_DOWNLOAD", null)
            FeatureStatus.DOWNLOADING -> Intelligence(false, "PREPARING", progress)
            else -> Intelligence(false, "UNSUPPORTED_DEVICE", null)
        }
    } catch (e: GenAiException) {
        Intelligence(false, if (e.errorCode == GenAiException.ErrorCode.NEEDS_SYSTEM_UPDATE) "NEEDS_UPDATE" else "UNAVAILABLE", null)
    } catch (_: Exception) {
        // Phones without AICore behave as before: the model is simply not there.
        Intelligence(false, "UNAVAILABLE", null)
    }

    /**
     * Starts the download of the model after a tap, when the reason is
     * NEEDS_DOWNLOAD, and resolves with the intelligence as soon as it started;
     * [onEvent] then gets every intelligenceChanged. One download at a time;
     * progress events come at most twice a second.
     */
    suspend fun prepare(onEvent: (Intelligence) -> Unit): Intelligence {
        val now = intelligence()
        if (now.reason != "NEEDS_DOWNLOAD" || !downloading.compareAndSet(false, true)) return now
        scope.launch {
            download(client(), onEvent)
            downloading.set(false)
            progress = null
            // Ready, or the download can be asked for again: the phone says which.
            emit(onEvent, intelligence(), force = true)
        }
        return Intelligence(false, "PREPARING", null)
    }

    private suspend fun download(m: GenerativeModel, onEvent: (Intelligence) -> Unit) {
        var total = 0L
        try {
            m.download().collect { status ->
                when (status) {
                    is DownloadStatus.DownloadStarted -> {
                        total = status.bytesToDownload
                        progress = if (total > 0) 0.0 else null // known only when it carries a size
                        emit(onEvent, Intelligence(false, "PREPARING", progress), force = true)
                    }
                    is DownloadStatus.DownloadProgress -> {
                        if (total > 0) progress = status.totalBytesDownloaded.toDouble() / total
                        emit(onEvent, Intelligence(false, "PREPARING", progress), force = false)
                    }
                    // The end, good or bad, is told once by prepare.
                    is DownloadStatus.DownloadCompleted, is DownloadStatus.DownloadFailed -> Unit
                }
            }
        } catch (_: Exception) {
            // A download that breaks ends like one that fails.
        }
    }

    /** Progress events at most twice a second; a start, an end or a failure always comes through. */
    private fun emit(onEvent: (Intelligence) -> Unit, value: Intelligence, force: Boolean) {
        val now = System.currentTimeMillis()
        if (!force && now - lastEmit < 500) return
        lastEmit = now
        onEvent(value)
    }

    @Volatile
    private var lastEmit = 0L

    /**
     * One summary written by the phone's model, like the iPhone's Summarizer:
     * text that does not fit is condensed in parts, each in its own request, and
     * the summary is written from those notes. [onProgress] gets the whole tidy
     * text so far, at most ten times a second. Rejects with [SummaryError].
     */
    suspend fun summarize(
        title: String,
        text: String,
        language: String,
        length: SummaryText.Length,
        focus: List<SummaryText.Focus>,
        onProgress: (String) -> Unit,
    ): String {
        val m = client()
        val status = try {
            m.checkStatus()
        } catch (e: Exception) {
            throw map(e)
        }
        if (status != FeatureStatus.AVAILABLE) throw SummaryError("UNAVAILABLE")
        val lang = language.ifEmpty { MlKit.detectLanguage(text) } // "" is the language of the story
        val locale = SummaryText.locale(lang)
        val instructions = SummaryText.instructions(locale)
        var body = text.take(SummaryText.MAX_TEXT)
        val size = room(m, body, length.tokens)
        if (body.length > size) {
            val notes = ArrayList<String>()
            for (piece in SummaryText.pieces(body, size)) {
                notes.add(answer(m, instructions, SummaryText.condense(piece), 250, null))
            }
            body = notes.joinToString("\n")
        }
        body = Html.shorten(body, size)
        val written = SummaryText.tidy(answer(m, instructions, SummaryText.prompt(title, body, length, focus), length.tokens, onProgress))
        if (written.isEmpty()) throw SummaryError("BLOCKED")
        return written
    }

    /** BUSY is tried once more after two seconds, as in the contract. */
    private suspend fun answer(
        m: GenerativeModel, instructions: String, prompt: String, tokens: Int, onProgress: ((String) -> Unit)?,
    ): String {
        try {
            return write(m, instructions, prompt, tokens, onProgress)
        } catch (e: SummaryError) {
            if (e.code != "BUSY") throw e
            delay(2_000)
            return write(m, instructions, prompt, tokens, onProgress)
        }
    }

    private suspend fun write(
        m: GenerativeModel, instructions: String, prompt: String, tokens: Int, onProgress: ((String) -> Unit)?,
    ): String {
        val request = request(m, instructions, prompt, tokens)
        var text = ""
        var last = 0L
        try {
            m.generateContentStream(request).collect { response ->
                // Each emission carries a piece of text to append.
                val piece = response.candidates.firstOrNull()?.text.orEmpty()
                if (piece.isNotEmpty()) text += piece
                val now = System.currentTimeMillis()
                if (onProgress != null && now - last >= 100) {
                    last = now
                    onProgress(SummaryText.tidy(text))
                }
            }
        } catch (e: Exception) {
            throw map(e)
        }
        return text
    }

    /** The request: system instructions when the artifact offers them, else the instructions first, then a blank line, then the prompt. */
    private suspend fun request(m: GenerativeModel, instructions: String, prompt: String, tokens: Int): GenerateContentRequest {
        val system = try {
            m.isSystemPromptAvailable()
        } catch (_: Exception) {
            false
        }
        return if (system) {
            generateContentRequest(SystemInstruction(instructions), TextPart(prompt)) {
                temperature = 0.2f
                topK = 10
                maxOutputTokens = tokens
            }
        } else {
            generateContentRequest(TextPart("$instructions\n\n$prompt")) {
                temperature = 0.2f
                topK = 10
                maxOutputTokens = tokens
            }
        }
    }

    /** How many characters of [text] fit in one request with the instructions and the answer; sizes come from the model's own counter. */
    private suspend fun room(m: GenerativeModel, text: String, answerTokens: Int): Int {
        val tokens = maxOf(1_000, m.getTokenLimit() - answerTokens - 450)
        var perToken = 2.5
        if (text.isNotEmpty()) {
            val count = try {
                m.countTokens(generateContentRequest(TextPart(text)) {}).totalTokens
            } catch (_: Exception) {
                0
            }
            if (count > 0) perToken = text.length.toDouble() / count
        }
        return (tokens * perToken * 0.9).toInt()
    }

    private fun map(e: Throwable): SummaryError = when {
        e is SummaryError -> e
        e is CancellationException -> SummaryError("CANCELLED") // a newer request or cancelSummary
        e is GenAiException -> SummaryError(codeFor(e.errorCode))
        else -> SummaryError("UNAVAILABLE")
    }

    /**
     * The reject code of a model error. The names of the resolved artifact win:
     * GenAiException.ErrorCode has no separate power-save code, so the battery
     * quota code carries LIMIT.
     */
    fun codeFor(errorCode: Int): String = when (errorCode) {
        GenAiException.ErrorCode.BUSY -> "BUSY"
        GenAiException.ErrorCode.PER_APP_BATTERY_USE_QUOTA_EXCEEDED -> "LIMIT"
        GenAiException.ErrorCode.BACKGROUND_USE_BLOCKED -> "BACKGROUND"
        GenAiException.ErrorCode.CANCELLED -> "CANCELLED"
        // The three ways the model's own policy refuses: the story, the answer, or while writing it.
        GenAiException.ErrorCode.REQUEST_PROCESSING_ERROR,
        GenAiException.ErrorCode.RESPONSE_PROCESSING_ERROR,
        GenAiException.ErrorCode.RESPONSE_GENERATION_ERROR,
        -> "BLOCKED"
        else -> "UNAVAILABLE"
    }
}
