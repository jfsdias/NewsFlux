package io.github.jfsdias.newsflux.notify

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Reschedules periodic refresh and digests after boot. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED ||
            intent.action == Intent.ACTION_LOCKED_BOOT_COMPLETED
        ) {
            RefreshWorker.enqueuePeriodic(context.applicationContext)
            DigestScheduler.scheduleAll(context.applicationContext)
        }
    }
}

/** Recomputes digest delays when the time or zone changes. */
class TimeReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED,
            Intent.ACTION_DATE_CHANGED -> DigestScheduler.scheduleAll(context.applicationContext)
        }
    }
}
