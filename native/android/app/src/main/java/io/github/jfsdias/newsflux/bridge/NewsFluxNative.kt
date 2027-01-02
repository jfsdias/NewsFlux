package io.github.jfsdias.newsflux.bridge

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Base64
import android.view.HapticFeedbackConstants
import android.view.WindowManager
import androidx.activity.result.ActivityResult
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.graphics.toColorInt
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import io.github.jfsdias.newsflux.MainActivity
import io.github.jfsdias.newsflux.core.Addresses
import io.github.jfsdias.newsflux.core.Credentials
import io.github.jfsdias.newsflux.core.MinifluxClient
import io.github.jfsdias.newsflux.core.NotificationSettings
import io.github.jfsdias.newsflux.core.Routes
import io.github.jfsdias.newsflux.core.Snapshot
import io.github.jfsdias.newsflux.core.Source
import io.github.jfsdias.newsflux.core.SpeechItem
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.core.TroubleRecord
import io.github.jfsdias.newsflux.fold.FoldTracker
import io.github.jfsdias.newsflux.listen.Listen
import io.github.jfsdias.newsflux.ml.MlKit
import io.github.jfsdias.newsflux.ml.PhoneModel
import io.github.jfsdias.newsflux.ml.SummaryText
import io.github.jfsdias.newsflux.notify.DigestScheduler
import io.github.jfsdias.newsflux.notify.Notifier
import io.github.jfsdias.newsflux.notify.RefreshWorker
import io.github.jfsdias.newsflux.shortcuts.Shortcuts
import io.github.jfsdias.newsflux.widget.Widgets
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.net.InetAddress
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The `NewsFluxNative` Capacitor plugin implementing every method and event
 * of docs/native-bridge.md. Blocking work runs off the main thread.
 */
@CapacitorPlugin(
    name = "NewsFluxNative",
    permissions = [
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications"),
        Permission(strings = [Manifest.permission.ACCESS_LOCAL_NETWORK], alias = "localNetwork"),
    ],
)
@OptIn(androidx.media3.common.util.UnstableApi::class)
class NewsFluxNative : Plugin() {

    companion object {
        @Volatile
        var reading: String? = null

        private const val SHARE_KEPT_MS = 24 * 60 * 60 * 1000L
        private const val SAVE_CHOSEN = "io.github.jfsdias.newsflux.SAVE_CHOSEN"
    }

    private val executor = Executors.newCachedThreadPool()

    /**
     * Changing the account clears what belongs to it, so that and the choices that go
     * with it run one after the other, in the order the reader sent them.
     */
    private val accountQueue = Executors.newSingleThreadExecutor()
    private val client = MinifluxClient()

    override fun load() {
        BridgeEvents.plugin = this
        ContextCompat.registerReceiver(requireContext(), saveChosen, IntentFilter(SAVE_CHOSEN), ContextCompat.RECEIVER_NOT_EXPORTED)
        // A launch that arrived while the app was not running is delivered once,
        // retained until the web consumes it; takeLaunch never repeats it.
        val pending = store().takePendingLaunch()
        if (pending != null) {
            val launch = Routes.sanitize(pending.first, pending.second)
            emitLaunch(launch.route, launch.action)
        }
        BridgeEvents.deliverChanges(requireContext())
        // The file of an earlier save goes after a day: the app that received it may read it late.
        executor.execute {
            val old = System.currentTimeMillis() - SHARE_KEPT_MS
            shareFolder().listFiles()?.forEach { if (it.lastModified() < old) it.delete() }
        }
    }

    private fun shareFolder() = File(requireContext().cacheDir, "newsflux-share")

    /** Whether a destination was chosen in the sheet of the last save: a sheet just closed chooses none. */
    @Volatile
    private var savedToSomething = false
    private val saveChosen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            savedToSomething = true
        }
    }

    /** Emits the `launch` event retained until consumed by the web layer. */
    fun emitLaunch(route: String, action: String) {
        val o = JSObject().put("route", route).put("action", action)
        notifyListeners("launch", o, true)
    }

    fun emitSpeechState(state: io.github.jfsdias.newsflux.core.SpeechState) {
        notifyListeners("speechState", state.toJson())
    }

    fun emitStoriesChanged(ids: Set<Long>, read: Boolean?, starred: Boolean?) {
        val o = JSObject()
        val a = com.getcapacitor.JSArray()
        ids.forEach { a.put(it) }
        o.put("ids", a)
        if (read != null) o.put("read", read)
        if (starred != null) o.put("starred", starred)
        notifyListeners("storiesChanged", o, true)
    }

    fun emitFoldPosture(posture: String, axis: String, bounds: JSObject) {
        val o = JSObject()
            .put("posture", posture)
            .put("axis", axis)
            .put("bounds", bounds)
        notifyListeners("foldPosture", o)
    }

    override fun handleOnDestroy() {
        if (BridgeEvents.plugin === this) BridgeEvents.plugin = null
        runCatching { requireContext().unregisterReceiver(saveChosen) }
    }

    private fun store() = Store.of(requireContext())
    private fun creds() = Credentials(requireContext())
    private fun requireContext() = bridge?.context ?: throw IllegalStateException("no context")

    // ---------------------------------------------------------- server access

    /**
     * From Android 17 a server at home, or on a private network such as Tailscale, is out of
     * reach until the owner allows it. Asks only when one of the addresses is really there.
     */
    @PluginMethod
    fun prepareServer(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.CINNAMON_BUN ||
            getPermissionState("localNetwork") == PermissionState.GRANTED
        ) {
            serverAccess(call, "granted", asked = false)
            return
        }
        val hosts = listOf("server", "readerUrl").mapNotNull { key ->
            call.getString(key)?.let(Addresses::web)?.let { Uri.parse(it).host }
        }
        executor.execute {
            val local = hosts.any { host ->
                runCatching { InetAddress.getAllByName(host) }.getOrNull()
                    ?.any { Addresses.isPrivate(it.address) } == true
            }
            if (local) {
                activity.runOnUiThread {
                    requestPermissionForAlias("localNetwork", call, "localNetworkCallback")
                }
            } else {
                serverAccess(call, "granted", asked = false)
            }
        }
    }

    @PermissionCallback
    fun localNetworkCallback(call: PluginCall) {
        val granted = getPermissionState("localNetwork") == PermissionState.GRANTED
        serverAccess(call, if (granted) "granted" else "denied", asked = true)
    }

    private fun serverAccess(call: PluginCall, status: String, asked: Boolean) {
        call.resolve(JSObject().put("status", status).put("asked", asked))
    }

    // ---------------------------------------------------------------- session

    @PluginMethod
    fun setSession(call: PluginCall) {
        val server = call.getString("server", "") ?: ""
        val token = call.getString("token", "") ?: ""
        val readerUrl = call.getString("readerUrl", "") ?: ""
        accountQueue.execute {
            if (!client.isValidHttpsAddress(server) || token.isEmpty()) {
                call.reject("INVALID_ARGUMENT: server must be an HTTPS address without credentials and token must not be empty", "INVALID_ARGUMENT")
                return@execute
            }
            if (readerUrl.isNotEmpty() && !client.isValidHttpsAddress(readerUrl)) {
                call.reject("INVALID_ARGUMENT: readerUrl must be HTTPS or empty", "INVALID_ARGUMENT")
                return@execute
            }
            val store = store()
            val creds = creds()
            val normalized = Addresses.server(server)!!
            // The same server keeps what waits to be sent and the notification settings.
            store.startAccount(creds.load(), normalized, token)
            creds.save(Credentials.Session(normalized, token, readerUrl))
            store.setAuthInvalid(false)
            RefreshWorker.enqueuePeriodic(requireContext())
            DigestScheduler.scheduleAll(requireContext())
            Widgets.refreshAll(requireContext())
            // Another account loses the sources of the previous one.
            Shortcuts.refresh(requireContext())
            // What waited through a sign-out goes now.
            if (!store.getQueue().isEmpty()) RefreshWorker.sendChanges(requireContext())
            call.resolve()
        }
    }

    @PluginMethod
    fun clearSession(call: PluginCall) {
        val keepWaiting = call.getBoolean("keepWaiting", false) == true
        val logout = call.getBoolean("logout", false) == true
        accountQueue.execute {
            val store = store()
            // Signed out by the server, not by the reader: what waits to be sent stays for that server.
            val kept = if (keepWaiting) creds().load()?.server ?: store.keptServer() else null
            creds().clear()
            store.endAccount(keeping = kept)
            Listen.stop()
            Notifier(requireContext()).cancelAll()
            androidx.work.WorkManager.getInstance(requireContext()).cancelAllWorkByTag("newsflux")
            DigestScheduler.cancel(requireContext())
            Shortcuts.refresh(requireContext())
            Widgets.refreshAll(requireContext())
            if (logout) {
                TroubleRecord.onDisk(requireContext()) {
                    it.sessionEnded(logout)
                    call.resolve()
                }
            } else {
                call.resolve()
            }
        }
    }

    @PluginMethod
    fun recordBridgeFailure(call: PluginCall) {
        val method = call.getString("method") ?: return call.resolve()
        val code = call.getString("code") ?: return call.resolve()
        val known = method == "setSummaryStyle" || javaClass.methods.any {
            it.name == method && it.isAnnotationPresent(PluginMethod::class.java)
        }
        TroubleRecord.onDisk(requireContext()) { it.bridge(if (known) method else "unknown", code) }
        call.resolve()
    }

    @PluginMethod
    fun getTroubleRecord(call: PluginCall) {
        val context = requireContext()
        TroubleRecord.onDisk(context) {
            val version = runCatching {
                context.packageManager.getPackageInfo(context.packageName, 0).versionName
            }.getOrNull().orEmpty()
            call.resolve(JSObject().put("notes", it.read()).put("appVersion", version)
                .put("systemVersion", "Android " + Build.VERSION.RELEASE))
        }
    }

    @PluginMethod
    fun eraseTroubleRecord(call: PluginCall) {
        TroubleRecord.onDisk(requireContext()) {
            it.erase()
            call.resolve()
        }
    }

    // -------------------------------------------------------------- snapshot

    @PluginMethod
    fun publishSnapshot(call: PluginCall) {
        executor.execute {
            val snapshot = Snapshot.fromJson(call.data)
            if (snapshot == null) {
                call.reject("INVALID_ARGUMENT: snapshot must have v: 1", "INVALID_ARGUMENT")
                return@execute
            }
            val store = store()
            store.publish(snapshot)
            store.markSeen((snapshot.essentials + snapshot.latest).map { it.id })
            Widgets.refreshAll(requireContext())
            call.resolve()
        }
    }

    @PluginMethod
    fun getSnapshot(call: PluginCall) {
        executor.execute {
            val snapshot = store().getSnapshot()
            val result = JSObject()
            result.put("snapshot", snapshot?.toJson() ?: JSONObject.NULL)
            call.resolve(result)
        }
    }

    @PluginMethod
    fun getWaitingChanges(call: PluginCall) {
        executor.execute {
            val changes = if (creds().load() == null) JSArray() else store().getQueue().waitingChanges()
            call.resolve(JSObject().put("changes", changes))
        }
    }

    /**
     * The reader changed these stories: its choice takes the place of an older, opposite
     * one made outside it that still waits for the server. Answers which stories had one.
     */
    @PluginMethod
    fun overruleChanges(call: PluginCall) {
        val ids = call.getArray("ids")
        if (ids == null) {
            call.reject("INVALID_ARGUMENT: ids must be an array", "INVALID_ARGUMENT")
            return
        }
        // On the thread that the calls arrive on, one after the other: the last one must win.
        val stories = (0 until ids.length()).map { ids.optLong(it) }.toSet()
        val overruled = store().overrule(stories, call.getBoolean("read"), call.getBoolean("starred"))
        call.resolve(JSObject().put("ids", JSArray(overruled)))
    }

    // --------------------------------------------------------------- sources

    /**
     * The sources the reader can open, in its own order and without the hidden
     * ones. At most 2000, each with a positive id and a non-blank title (cut at
     * 500 characters); anything malformed rejects INVALID_ARGUMENT. Deleted with
     * the session, so another account never sees them.
     */
    @PluginMethod
    fun publishSources(call: PluginCall) {
        val arr = call.getArray("sources")
        if (arr == null) {
            call.reject("INVALID_ARGUMENT: sources must be an array", "INVALID_ARGUMENT")
            return
        }
        executor.execute {
            val sources = Source.parseList(arr)
            if (sources == null) {
                call.reject("INVALID_ARGUMENT: at most 2000 sources, each with a positive id and a non-blank title", "INVALID_ARGUMENT")
                return@execute
            }
            store().saveSources(sources)
            Widgets.refreshAll(requireContext())
            Shortcuts.refresh(requireContext())
            call.resolve()
        }
    }

    /** The sources opened last, for the menu of the app's icon; deleted with the session. */
    @PluginMethod
    fun setQuickSources(call: PluginCall) {
        val arr = call.getArray("sources")
        if (arr == null) {
            call.reject("INVALID_ARGUMENT: sources must be an array", "INVALID_ARGUMENT")
            return
        }
        executor.execute {
            val sources = Source.parseList(arr, Source.MAX_QUICK)
            if (sources == null) {
                call.reject("INVALID_ARGUMENT: at most 3 sources, each with a positive id and a non-blank title", "INVALID_ARGUMENT")
                return@execute
            }
            store().saveQuickSources(sources)
            Shortcuts.refresh(requireContext())
            call.resolve()
        }
    }

    /** The launcher asks to add a Home screen icon that opens the source. */
    @PluginMethod
    fun pinSource(call: PluginCall) {
        val idRaw = call.data.opt("id")
        val title = call.getString("title", "") ?: ""
        if (idRaw !is Number || idRaw.toLong() <= 0 || title.isBlank()) {
            call.reject("INVALID_ARGUMENT: id must be a positive number and title a non-blank string", "INVALID_ARGUMENT")
            return
        }
        val id = idRaw.toLong()
        executor.execute {
            val asked = kotlinx.coroutines.runBlocking { Shortcuts.pinSource(requireContext(), id, title) }
            call.resolve(JSObject().put("asked", asked))
        }
    }

    // -------------------------------------------------- full texts offline

    /**
     * Whether the background refresh keeps the newest unread stories with their
     * full text, for reading without internet. False (and before the first
     * call) keeps none and deletes what was kept.
     */
    @PluginMethod
    fun keepArticles(call: PluginCall) {
        val on = call.getBoolean("on", false) ?: false
        accountQueue.execute {
            store().setKeepArticles(on)
            call.resolve()
        }
    }

    /**
     * Whether widgets and the digest notification hide unread numbers. Rejects
     * a missing or non-boolean `on`; reloads widgets only when it changed.
     */
    @PluginMethod
    fun hideCounts(call: PluginCall) {
        val on = call.data.opt("on") as? Boolean
        if (on == null) {
            call.reject("INVALID_ARGUMENT: on must be a boolean", "INVALID_ARGUMENT")
            return
        }
        accountQueue.execute {
            if (store().setHideCounts(on)) {
                Widgets.refreshAll(requireContext())
            }
            call.resolve()
        }
    }

    /**
     * The kept answer once: when it arrived and its JSON text exactly as the
     * server sent it; empty when there is none.
     */
    @PluginMethod
    fun takeArticles(call: PluginCall) {
        executor.execute {
            val kept = store().takeKeptArticles()
            val result = JSObject()
            result.put("receivedAt", kept?.first ?: "")
            result.put("body", kept?.let { String(it.second, Charsets.UTF_8) } ?: "")
            call.resolve(result)
        }
    }

    /**
     * A picture of a story for the offline copy: the one the refresh kept, else from its site. With
     * `kept` only the first, and it stays kept.
     */
    @PluginMethod
    fun fetchImage(call: PluginCall) {
        val url = call.getString("url", "") ?: ""
        val onlyKept = call.getBoolean("kept", false) ?: false
        executor.execute {
            val pictures = store().offlinePictures()
            val picture = pictures?.kept(url) ?: if (onlyKept) null else pictures?.load(url)
            if (picture == null) {
                call.reject("UNAVAILABLE: no picture", "UNAVAILABLE")
                return@execute
            }
            if (!onlyKept && store().isKeepArticles()) pictures?.handedOver(url)
            val data = Base64.encodeToString(picture.bytes, Base64.NO_WRAP)
            call.resolve(JSObject().put("type", picture.type).put("data", data))
        }
    }

    // --------------------------------------------------------------- request

    @PluginMethod
    fun request(call: PluginCall) {
        val path = call.getString("path") ?: ""
        val readerUrl = store().getReaderUrl()
        if (readerUrl.isEmpty()) {
            call.reject("UNAVAILABLE: no readerUrl", "UNAVAILABLE")
            return
        }
        if (Addresses.serviceUrl(path, readerUrl) == null) {
            call.reject("INVALID_ARGUMENT: path must start with /api/ and stay on the reader origin", "INVALID_ARGUMENT")
            return
        }
        val method = call.getString("method", "GET") ?: "GET"
        if (method.uppercase() == "PATCH") {
            call.reject("INVALID_ARGUMENT: PATCH is not supported; use POST, PUT or DELETE", "INVALID_ARGUMENT")
            return
        }
        val body = call.getString("body", null)
        val timeoutMs = call.getInt("timeoutMs", 15_000) ?: 15_000
        val headers = HashMap<String, String>()
        val headersObj = call.getObject("headers")
        if (headersObj != null) {
            for (key in headersObj.keys()) {
                headers[key] = headersObj.getString(key) ?: continue
            }
        }
        executor.execute {
            try {
                val res = client.request(readerUrl, path, method, headers, body, timeoutMs)
                val result = JSObject()
                result.put("status", res.status)
                val hs = JSObject()
                res.headers.forEach { (k, v) -> hs.put(k, v) }
                result.put("headers", hs)
                result.put("body", res.body)
                call.resolve(result)
            } catch (e: Exception) {
                call.reject("UNAVAILABLE: ${e.javaClass.simpleName}", "UNAVAILABLE")
            }
        }
    }

    // ---------------------------------------------------------------- speech

    @PluginMethod
    fun speechStart(call: PluginCall) {
        val arr = call.getArray("items") ?: JSArray()
        val items = List(arr.length()) { i -> SpeechItem.fromJson(arr.getJSONObject(i)) }
        val index = call.getInt("itemIndex", 0) ?: 0
        val chunk = call.getInt("chunk", 0) ?: 0
        val rate = (call.getDouble("rate", 1.0) ?: 1.0).toFloat()
        if (items.isEmpty() || rate !in 0.5..2.0) {
            call.reject("INVALID_ARGUMENT: items empty or rate outside 0.5..2", "INVALID_ARGUMENT")
            return
        }
        if (Listen.start(requireContext(), items, index, chunk, rate)) call.resolve()
        else call.reject("UNAVAILABLE: nothing to read", "UNAVAILABLE")
    }

    @PluginMethod
    fun speechAdd(call: PluginCall) {
        val arr = call.getArray("items") ?: JSArray()
        if (arr.length() == 0 || arr.length() > 100) {
            call.reject("INVALID_ARGUMENT: items empty or more than 100", "INVALID_ARGUMENT")
            return
        }
        val items = List(arr.length()) { i -> SpeechItem.fromJson(arr.getJSONObject(i)) }
        Listen.add(requireContext(), items) { added ->
            // The queue is read from the main thread too, like every answer here.
            Listen.queue { queue ->
                call.resolve(JSObject().put("added", added).put("queue", queue.size))
            }
        }
    }

    @PluginMethod
    fun speechRemove(call: PluginCall) {
        val entryId = call.getLong("entryId")
        if (entryId == null || entryId <= 0) {
            call.reject("INVALID_ARGUMENT: entryId missing", "INVALID_ARGUMENT")
            return
        }
        Listen.remove(entryId) { removed -> call.resolve(JSObject().put("removed", removed)) }
    }

    @PluginMethod
    fun speechQueue(call: PluginCall) {
        Listen.queue { queue ->
            val arr = JSArray()
            for (item in queue) {
                arr.put(JSObject().put("entryId", item.entryId).put("title", item.title).put("source", item.source))
            }
            call.resolve(JSObject().put("queue", arr))
        }
    }

    @PluginMethod
    fun speechPause(call: PluginCall) {
        Listen.pause()
        call.resolve()
    }

    @PluginMethod
    fun speechResume(call: PluginCall) {
        Listen.resume()
        call.resolve()
    }

    @PluginMethod
    fun speechStop(call: PluginCall) {
        Listen.stop()
        call.resolve()
    }

    @PluginMethod
    fun speechSkip(call: PluginCall) {
        Listen.skip(blocks = call.getInt("blocks", 0) ?: 0, items = call.getInt("items", 0) ?: 0)
        call.resolve()
    }

    @PluginMethod
    fun speechSetRate(call: PluginCall) {
        val rate = call.getDouble("rate", 1.0) ?: 1.0
        if (rate !in 0.5..2.0) {
            call.reject("INVALID_ARGUMENT: rate must be 0.5..2", "INVALID_ARGUMENT")
            return
        }
        Listen.rate(rate.toFloat())
        call.resolve()
    }

    @PluginMethod
    fun speechState(call: PluginCall) {
        call.resolve(Listen.state.toJson())
    }

    // ------------------------------------------------------------ share/save

    @PluginMethod
    fun share(call: PluginCall) {
        val title = call.getString("title", "") ?: ""
        val url = call.getString("url", "") ?: ""
        val text = call.getString("text", "") ?: ""
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, title)
            // The name the sheet shows above the text.
            if (title.isNotEmpty()) putExtra(Intent.EXTRA_TITLE, title)
            putExtra(Intent.EXTRA_TEXT, listOf(text, url).filter { it.isNotEmpty() }.joinToString("\n"))
        }
        val chooser = Intent.createChooser(intent, title.ifEmpty { "Share" })
        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        ContextCompat.startActivity(requireContext(), chooser, null)
        call.resolve(JSObject().put("completed", true))
    }

    @PluginMethod
    fun saveFile(call: PluginCall) {
        val name = call.getString("name", "") ?: ""
        val type = call.getString("type", "text/plain") ?: "text/plain"
        val text = call.getString("text", "") ?: ""
        if (name.isEmpty() || name.contains("/") || name.contains("\\") || name == "." || name == ".." || name.contains("..")) {
            call.reject("INVALID_ARGUMENT: name must be a plain file name", "INVALID_ARGUMENT")
            return
        }
        executor.execute {
            try {
                val dir = shareFolder().apply { mkdirs() }
                // Leftovers from earlier saves go now, this file when the app starts a day later.
                dir.listFiles()?.forEach { if (it.name != name) it.delete() }
                val file = File(dir, name)
                file.writeText(text)
                val uri = FileProvider.getUriForFile(requireContext(), "${requireContext().packageName}.fileprovider", file)
                val intent = Intent(Intent.ACTION_SEND).apply {
                    this.type = type
                    putExtra(Intent.EXTRA_STREAM, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                savedToSomething = false
                // The system adds the chosen destination to it, so it must be mutable.
                val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
                val chosen = PendingIntent.getBroadcast(
                    requireContext(), 0, Intent(SAVE_CHOSEN).setPackage(requireContext().packageName),
                    PendingIntent.FLAG_UPDATE_CURRENT or mutable,
                )
                // No new task: the answer of the sheet would then come at once.
                val chooser = Intent.createChooser(intent, name, chosen.intentSender)
                activity.runOnUiThread {
                    runCatching { startActivityForResult(call, chooser, "saveFileClosed") }
                        .onFailure { call.reject("UNAVAILABLE: ${it.javaClass.simpleName}", "UNAVAILABLE") }
                }
            } catch (e: Exception) {
                call.reject("UNAVAILABLE: ${e.javaClass.simpleName}", "UNAVAILABLE")
            }
        }
    }

    @ActivityCallback
    fun saveFileClosed(call: PluginCall?, @Suppress("UNUSED_PARAMETER") result: ActivityResult) {
        // The result says nothing: many destinations answer "cancelled" after taking the file.
        call?.resolve(JSObject().put("completed", savedToSomething))
    }

    // ------------------------------------------------------------- haptics etc

    @PluginMethod
    fun haptic(call: PluginCall) {
        val kind = call.getString("kind", "") ?: ""
        val constant = when (kind) {
            "selection" -> if (Build.VERSION.SDK_INT >= 33) HapticFeedbackConstants.SEGMENT_TICK else HapticFeedbackConstants.KEYBOARD_TAP
            "light" -> HapticFeedbackConstants.KEYBOARD_TAP
            "success" -> if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.LONG_PRESS
            "warning" -> if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
            else -> {
                call.reject("INVALID_ARGUMENT: kind must be selection|light|success|warning", "INVALID_ARGUMENT")
                return
            }
        }
        val view = bridge?.webView
        if (view != null) {
            // No flag overrides: the system haptic setting is respected.
            view.post { view.performHapticFeedback(constant) }
        }
        call.resolve()
    }

    @PluginMethod
    fun keepAwake(call: PluginCall) {
        val on = call.getBoolean("on", false) ?: false
        bridge?.activity?.runOnUiThread {
            val window = bridge?.activity?.window ?: return@runOnUiThread
            if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
        call.resolve()
    }

    @PluginMethod
    fun setAppearance(call: PluginCall) {
        val dark = call.getBoolean("dark", true) ?: true
        val background = call.getString("background")?.let { runCatching { it.toColorInt() }.getOrNull() }
        (bridge?.activity as? MainActivity)?.run { runOnUiThread { wearPage(dark, background) } }
        call.resolve()
    }

    /** The open story: "Circle to Search" and the assistant get its address (MainActivity). */
    @PluginMethod
    fun setReading(call: PluginCall) {
        val id = call.data.opt("entryId")
        reading = if (id is Number) call.getString("url")?.takeIf { Addresses.web(it) != null } else null
        if (id is Number) Notifier(requireContext()).cancelFor(id.toLong())
        call.resolve()
    }

    // ---------------------------------------------------------- notifications

    @PluginMethod
    fun notificationStatus(call: PluginCall) {
        call.resolve(notificationResult())
    }

    private fun notificationResult(): JSObject {
        val manager = requireContext().getSystemService(android.app.ActivityManager::class.java)
        return JSObject()
            .put("permission", permissionState())
            .put("settings", store().getSettings().toJson())
            .put("background", Build.VERSION.SDK_INT < Build.VERSION_CODES.P || !manager.isBackgroundRestricted)
            .put("lastCheck", store().getLastCheck())
    }

    private fun permissionState(): String {
        val ctx = requireContext()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return "granted"
        if (androidx.core.app.NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return "granted"
        return if (store().isNotifAsked()) "denied" else "prompt"
    }

    @PluginMethod
    fun requestNotifications(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            call.resolve(notificationResult())
            return
        }
        store().setNotifAsked(true)
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(notificationResult())
            return
        }
        requestPermissionForAlias("notifications", call, "notificationsCallback")
    }

    @PermissionCallback
    fun notificationsCallback(call: PluginCall) {
        call.resolve(notificationResult())
    }

    @PluginMethod
    fun setNotifications(call: PluginCall) {
        val settings = NotificationSettings.fromJson(call.data)
        if (settings.digest && settings.digestTimes.isNotEmpty()) {
            val bad = settings.digestTimes.any { !Regex("^([01]\\d|2[0-3]):[0-5]\\d$").matches(it) }
            if (bad) {
                call.reject("INVALID_ARGUMENT: digestTimes must be HH:MM", "INVALID_ARGUMENT")
                return
            }
        }
        executor.execute {
            val before = store().getSettings()
            store().saveSettings(settings)
            val ctx = requireContext()
            if (settings.enabled) {
                RefreshWorker.enqueuePeriodic(ctx)
                if (settings.digest == before.digest && settings.digestTimes == before.digestTimes) DigestScheduler.scheduleAll(ctx)
                else DigestScheduler.reschedule(ctx)
                Notifier(ctx).ensureChannels()
            } else {
                DigestScheduler.cancel(ctx)
            }
            call.resolve()
        }
    }

    @PluginMethod
    fun testNotification(call: PluginCall) {
        executor.execute {
            Notifier(requireContext()).ensureChannels()
            val snapshot = store().getSnapshot()
            if (snapshot != null) Notifier(requireContext()).testNotification(snapshot)
            else Notifier(requireContext()).testNotification(Snapshot("", 0, emptyList(), emptyList()))
            call.resolve()
        }
    }

    @PluginMethod
    fun openNotificationSettings(call: PluginCall) {
        val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
            putExtra(Settings.EXTRA_APP_PACKAGE, requireContext().packageName)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        ContextCompat.startActivity(requireContext(), intent, null)
        call.resolve()
    }

    // ------------------------------------------------------------ intelligence

    private val summaryScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val summaryLock = Any()
    private var currentSummary: Pair<String, Job>? = null

    private fun intelligenceJson(i: PhoneModel.Intelligence): JSObject = JSObject()
        .put("summarize", i.summarize)
        .put("translate", true)
        .put("name", PhoneModel.NAME)
        .put("reason", i.reason)
        .put("progress", i.progress ?: JSONObject.NULL)

    fun emitIntelligenceChanged(i: PhoneModel.Intelligence) {
        notifyListeners("intelligenceChanged", intelligenceJson(i))
    }

    fun emitSummaryProgress(requestId: String, text: String) {
        notifyListeners("summaryProgress", JSObject().put("requestId", requestId).put("text", text))
    }

    /** On-device abilities only; asked again when the app comes back to the front. Never crashes: phones without AICore answer UNAVAILABLE. */
    @PluginMethod
    fun intelligence(call: PluginCall) {
        executor.execute {
            val i = kotlinx.coroutines.runBlocking { PhoneModel.intelligence() }
            call.resolve(intelligenceJson(i))
        }
    }

    /** Starts the download of the phone's model after a tap; resolves with the current Intelligence, intelligenceChanged tells the rest. */
    @PluginMethod
    fun prepareIntelligence(call: PluginCall) {
        executor.execute {
            val current = kotlinx.coroutines.runBlocking {
                PhoneModel.prepare { i -> emitIntelligenceChanged(i) }
            }
            call.resolve(intelligenceJson(current))
        }
    }

    /**
     * One summary written by the phone's model; summaryProgress tells what is
     * written so far. A newer request cancels the previous one, which rejects
     * with CANCELLED. No text, title or answer is ever logged: rejects carry codes only.
     */
    @PluginMethod
    fun summarize(call: PluginCall) {
        val requestId = call.getString("requestId") ?: ""
        val title = call.getString("title", "") ?: ""
        val text = call.getString("text") ?: ""
        val language = call.getString("language", "") ?: ""
        val length = call.getString("length", "standard") ?: "standard"
        val focus = SummaryText.Focus.of((call.getArray("focus") ?: JSArray()).toList<Any>().filterIsInstance<String>())
        if (requestId.isEmpty() || requestId.length > 100 || text.isEmpty() ||
            length !in listOf("brief", "standard", "detailed")
        ) {
            call.reject("INVALID_ARGUMENT: requestId, a non-empty text and length brief|standard|detailed are required", "INVALID_ARGUMENT")
            return
        }
        val answered = AtomicBoolean(false)
        // Registered before it starts, so that requests keep the order of the calls and one that is
        // cancelled before its first line still gets its answer.
        val job = summaryScope.launch(start = CoroutineStart.LAZY) {
            try {
                val written = PhoneModel.summarize(
                    title, text, language, SummaryText.Length.of(length), focus,
                ) { piece -> emitSummaryProgress(requestId, piece) }
                if (answered.compareAndSet(false, true)) call.resolve(JSObject().put("text", written))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                val code = (e as? PhoneModel.SummaryError)?.code ?: "UNAVAILABLE"
                if (answered.compareAndSet(false, true)) call.reject(code, code)
            }
        }
        job.invokeOnCompletion {
            synchronized(summaryLock) {
                if (currentSummary?.second === job) currentSummary = null
            }
            if (answered.compareAndSet(false, true)) call.reject("CANCELLED", "CANCELLED")
        }
        // The reader shows one summary at a time: the newest request wins.
        synchronized(summaryLock) {
            currentSummary?.second?.cancel()
            currentSummary = requestId to job
        }
        job.start()
    }

    /** Stops that summary; its summarize rejects with CANCELLED. Nothing happens when it already ended. */
    @PluginMethod
    fun cancelSummary(call: PluginCall) {
        val requestId = call.getString("requestId") ?: ""
        synchronized(summaryLock) {
            if (currentSummary?.first == requestId) currentSummary?.second?.cancel()
        }
        call.resolve()
    }

    @PluginMethod
    fun translate(call: PluginCall) {
        val arr = call.getArray("texts") ?: JSArray()
        val texts = List(arr.length()) { i -> arr.getString(i) ?: "" }
        val source = call.getString("source", "") ?: ""
        val target = call.getString("target", "") ?: ""
        if (target.isEmpty() || !Regex("^[a-z]{2,3}(-[A-Za-z0-9]+)?$").matches(target)) {
            call.reject("INVALID_ARGUMENT: target must be a BCP 47 language tag", "INVALID_ARGUMENT")
            return
        }
        executor.execute {
            try {
                val (out, detected) = kotlinx.coroutines.runBlocking { MlKit.translate(texts, source, target) }
                val arr = JSArray()
                out.forEach { arr.put(it) }
                val result = JSObject()
                result.put("texts", arr)
                result.put("source", if (source.isNotEmpty()) source else detected)
                call.resolve(result)
            } catch (e: MlKit.NoTranslation) {
                call.reject(e.code, e.code)
            } catch (e: Exception) {
                call.reject("UNAVAILABLE: ${e.javaClass.simpleName}", "UNAVAILABLE")
            }
        }
    }

    // ---------------------------------------------------------------- launch

    @PluginMethod
    fun takeLaunch(call: PluginCall) {
        val pending = store().takePendingLaunch()
        val launch = if (pending != null) Routes.sanitize(pending.first, pending.second) else Routes.Launch("", "")
        val result = JSObject()
        result.put("route", launch.route)
        result.put("action", launch.action)
        call.resolve(result)
    }

    // --------------------------------------------------------- widgets and tile

    @PluginMethod
    fun addableItems(call: PluginCall) {
        call.resolve(JSObject().put("kinds", JSArray(Widgets.addable(requireContext()))))
    }

    @PluginMethod
    fun addItem(call: PluginCall) {
        activity.runOnUiThread {
            if (Widgets.add(activity, call.getString("kind", "") ?: "")) call.resolve()
            else call.reject("UNAVAILABLE", "UNAVAILABLE")
        }
    }

    // ------------------------------------------------------------------ fold

    @PluginMethod
    fun foldPosture(call: PluginCall) {
        val posture = FoldTracker.latest
        val result = JSObject()
        result.put("posture", posture?.posture ?: "none")
        result.put("axis", posture?.axis ?: "")
        val b = JSObject()
        val bounds = posture?.bounds
        b.put("left", bounds?.left ?: 0)
        b.put("top", bounds?.top ?: 0)
        b.put("right", bounds?.right ?: 0)
        b.put("bottom", bounds?.bottom ?: 0)
        result.put("bounds", b)
        call.resolve(result)
    }
}
