package io.github.jfsdias.newsflux

import android.app.assist.AssistContent
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import androidx.core.graphics.Insets
import androidx.core.graphics.toColorInt
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import androidx.window.layout.WindowInfoTracker
import androidx.window.layout.FoldingFeature
import com.getcapacitor.BridgeActivity
import io.github.jfsdias.newsflux.bridge.BridgeEvents
import io.github.jfsdias.newsflux.bridge.NewsFluxNative
import io.github.jfsdias.newsflux.core.Posture
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.core.SystemButtons
import io.github.jfsdias.newsflux.core.SystemButtons.Edges
import io.github.jfsdias.newsflux.fold.FoldTracker
import io.github.jfsdias.newsflux.notify.RefreshWorker
import java.net.CookieHandler
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import com.getcapacitor.JSObject

/**
 * The reader activity. The plugin is registered before super.onCreate. The
 * activity is not recreated on fold/rotation/resize (configChanges), so the
 * WebView keeps its state; fold changes are reported through foldPosture.
 * Links arrive through intents/LinkActivity.
 */
class MainActivity : BridgeActivity() {

    private var isPageDark: Boolean? = null
    private var pageColor: Int? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(NewsFluxNative::class.java)
        super.onCreate(savedInstanceState)
        // Capacitor lends the cookies of the page to every connection the app makes. None of them uses any.
        CookieHandler.setDefault(null)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        keepClearOfButtons()
        observeFold()
    }

    /**
     * The page ends above the system's buttons: drawn under them, a story's text and a list's
     * controls could be neither read nor touched. The strip takes the page's color (wearPage).
     * Capacitor's own listener, on the window, runs before this one.
     */
    private fun keepClearOfButtons() {
        val page = bridge?.webView?.parent as? View ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) window.isNavigationBarContrastEnforced = false
        // Until the page says its own, the color it loads over.
        bridge.config.backgroundColor?.let { page.setBackgroundColor(it.toColorInt()) }
        ViewCompat.setOnApplyWindowInsetsListener(page) { view, insets ->
            val types = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            val bars = insets.getInsets(types)
            val tappable = insets.getInsets(WindowInsetsCompat.Type.tappableElement())
            val strip = SystemButtons.strip(
                Edges(bars.left, bars.right, bars.bottom),
                Edges(tappable.left, tappable.right, tappable.bottom),
            )
            view.setPadding(strip.left, 0, strip.right, strip.bottom)
            // Set to what is left, never consumed: the web view would stop following later changes.
            val left = Insets.of(bars.left - strip.left, bars.top, bars.right - strip.right, bars.bottom - strip.bottom)
            WindowInsetsCompat.Builder(insets).setInsets(types, left).build()
        }
        ViewCompat.requestApplyInsets(page)
    }

    /**
     * The bars follow the page: light icons over a [dark] one, its color behind the buttons. An older
     * web view (before 140) has the strip on the window itself, where Capacitor pads for it.
     */
    fun wearPage(dark: Boolean, background: Int?) {
        isPageDark = dark
        pageColor = background ?: pageColor
        pageColor?.let {
            (bridge?.webView?.parent as? View)?.setBackgroundColor(it)
            window.decorView.setBackgroundColor(it)
        }
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // A turn or a fold: Capacitor queued the system's own look for the bars. The page's comes after.
        window.decorView.post { isPageDark?.let { wearPage(it, null) } }
    }

    override fun onStart() {
        super.onStart()
        // What a widget changed while the server was out of reach goes before anything chosen from now on.
        lifecycleScope.launch(Dispatchers.IO) {
            if (!Store.of(this@MainActivity).getQueue().isEmpty()) RefreshWorker.sendChanges(applicationContext)
        }
    }

    override fun onStop() {
        // keepAwake is cleared while the app is in the background.
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        super.onStop()
    }

    override fun onProvideAssistContent(outContent: AssistContent) {
        super.onProvideAssistContent(outContent)
        NewsFluxNative.reading?.let { outContent.webUri = it.toUri() }
    }

    private fun observeFold() {
        val tracker = WindowInfoTracker.getOrCreate(this)
        lifecycleScope.launch {
            tracker.windowLayoutInfo(this@MainActivity).collect { info ->
                val fold = info.displayFeatures.filterIsInstance<FoldingFeature>().firstOrNull()
                val webView = bridge?.webView
                val viewLoc = IntArray(2)
                webView?.getLocationInWindow(viewLoc)
                val density = resources.displayMetrics.density
                val posture = if (fold != null) {
                    val b = fold.bounds
                    Posture.PostureInfo(
                        posture = Posture.postureName(
                            if (fold.state == FoldingFeature.State.FLAT) Posture.STATE_FLAT
                            else if (fold.state == FoldingFeature.State.HALF_OPENED) Posture.STATE_HALF_OPENED
                            else 0,
                        ),
                        axis = Posture.axisName(
                            if (fold.orientation == FoldingFeature.Orientation.VERTICAL) Posture.ORIENTATION_VERTICAL
                            else if (fold.orientation == FoldingFeature.Orientation.HORIZONTAL) Posture.ORIENTATION_HORIZONTAL
                            else -1,
                        ),
                        bounds = Posture.toCssRect(
                            b.left, b.top, b.right, b.bottom,
                            viewLoc?.get(0) ?: 0, viewLoc?.get(1) ?: 0,
                            density,
                        ),
                    )
                } else {
                    Posture.PostureInfo("none", "", Posture.CssRect(0, 0, 0, 0))
                }
                FoldTracker.update(posture)
                val bounds = JSObject()
                    .put("left", posture.bounds.left)
                    .put("top", posture.bounds.top)
                    .put("right", posture.bounds.right)
                    .put("bottom", posture.bounds.bottom)
                BridgeEvents.foldPosture(posture.posture, posture.axis, bounds)
            }
        }
    }
}
