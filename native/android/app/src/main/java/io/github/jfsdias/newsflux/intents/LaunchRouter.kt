package io.github.jfsdias.newsflux.intents

import android.content.Context
import android.content.Intent
import io.github.jfsdias.newsflux.bridge.BridgeEvents
import io.github.jfsdias.newsflux.core.Routes
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.notify.Notifier

/**
 * Turns an external intent into a reader launch. All extras are untrusted:
 * ACTION_SEND takes the first http(s) address of the shared text and the
 * share's subject (EXTRA_SUBJECT) as its title, ACTION_PROCESS_TEXT searches
 * the selected text, VIEW links are parsed by fixed templates; anything
 * unknown opens Home.
 */
object LaunchRouter {

    fun handle(context: Context, intent: Intent?) {
        if (intent == null) return
        // Notification taps carry a validated route extra.
        if (intent.hasExtra(Notifier.EXTRA_ROUTE)) {
            val launch = Routes.sanitize(
                intent.getStringExtra(Notifier.EXTRA_ROUTE) ?: "/",
                intent.getStringExtra(Notifier.EXTRA_ACTION) ?: "",
            )
            deliver(context, launch)
            return
        }
        val launch = when (intent.action) {
            Intent.ACTION_SEND -> {
                if (intent.type?.startsWith("text/") != true) return
                val url = Routes.firstHttpUrl(intent.getStringExtra(Intent.EXTRA_TEXT))
                if (url != null) {
                    Routes.subscribe(url, intent.getStringExtra(Intent.EXTRA_SUBJECT) ?: "") ?: Routes.home
                } else {
                    Routes.home
                }
            }
            Intent.ACTION_PROCESS_TEXT -> {
                val text = intent.getStringExtra(Intent.EXTRA_PROCESS_TEXT) ?: return
                Routes.searching(text)
            }
            Intent.ACTION_VIEW -> Routes.fromLink(intent.dataString)
            else -> return
        }
        deliver(context, launch)
    }

    private fun deliver(context: Context, launch: Routes.Launch) {
        val store = Store.of(context)
        store.savePendingLaunch(launch.route, launch.action)
        // When the app is already running the event is delivered (retained);
        // the pending slot is then consumed so takeLaunch never repeats it.
        if (BridgeEvents.plugin != null) {
            val pending = store.takePendingLaunch()
            if (pending != null) {
                BridgeEvents.launch(pending.first, pending.second)
            }
        }
    }
}
