package io.github.jfsdias.newsflux

import android.app.assist.AssistContent
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.core.net.toUri
import androidx.core.view.WindowCompat
import androidx.lifecycle.lifecycleScope
import androidx.window.layout.WindowInfoTracker
import androidx.window.layout.FoldingFeature
import com.getcapacitor.BridgeActivity
import io.github.jfsdias.newsflux.bridge.BridgeEvents
import io.github.jfsdias.newsflux.bridge.NewsFluxNative
import io.github.jfsdias.newsflux.core.Posture
import io.github.jfsdias.newsflux.fold.FoldTracker
import io.github.jfsdias.newsflux.intents.LaunchRouter
import kotlinx.coroutines.launch
import com.getcapacitor.JSObject

/**
 * The reader activity. The plugin is registered before super.onCreate. The
 * activity is not recreated on fold/rotation/resize (configChanges), so the
 * WebView keeps its state; fold changes are reported through foldPosture.
 */
class MainActivity : BridgeActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(NewsFluxNative::class.java)
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        // A restored activity, or one opened from the recent apps, keeps its page.
        val again = savedInstanceState != null || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
        if (!again) LaunchRouter.handle(this, intent)
        observeFold()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        LaunchRouter.handle(this, intent)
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
