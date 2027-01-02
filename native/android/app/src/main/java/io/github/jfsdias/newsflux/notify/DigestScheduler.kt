package io.github.jfsdias.newsflux.notify

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import io.github.jfsdias.newsflux.core.Refresher
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.core.TroubleRecord
import io.github.jfsdias.newsflux.widget.Widgets
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import java.time.Duration
import java.time.LocalDateTime
import java.time.LocalTime

/** Up to three digests a day, by inexact alarms: no special permission, and they fire in Doze. */
object DigestScheduler {

    /** Milliseconds until the next occurrence of any configured "HH:MM", or null. */
    fun nextDelayMs(times: List<String>, now: LocalDateTime = LocalDateTime.now()): Long? {
        var best: Long? = null
        for (t in times.take(3)) {
            val parts = t.split(":")
            if (parts.size != 2) continue
            val hour = parts[0].toIntOrNull() ?: continue
            val minute = parts[1].toIntOrNull() ?: continue
            if (hour !in 0..23 || minute !in 0..59) continue
            val target = now.toLocalDate().atTime(LocalTime.of(hour, minute))
            val candidate = if (target.isAfter(now)) target else target.plusDays(1)
            val ms = Duration.between(now, candidate).toMillis()
            if (ms > 0 && (best == null || ms < best)) best = ms
        }
        return best
    }

    /** How late the system may still bring a digest. */
    private const val LATE_MS = 90 * 60 * 1000L

    /** A digest that is due and has not come yet stays; moving on to the next time would skip it. */
    fun at(due: Long?, delay: Long, now: Long): Long = due?.takeIf { it in (now - LATE_MS)..now } ?: (now + delay)

    /** The next digest. The system may move it a few minutes, but not to the end of the night's sleep. */
    fun scheduleAll(context: Context) {
        val store = Store.of(context)
        val settings = store.getSettings()
        val delay = if (settings.enabled && settings.digest) nextDelayMs(settings.digestTimes) else null
        if (delay == null) return cancel(context)
        val at = at(store.getDigestDue(), delay, System.currentTimeMillis())
        store.setDigestDue(at)
        try {
            context.getSystemService(AlarmManager::class.java)
                .setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm(context))
        } catch (error: Exception) {
            TroubleRecord.failure(context, TroubleRecord.Area.worker, error)
            throw error
        }
    }

    /** Other times were chosen: what was waiting no longer counts. */
    fun reschedule(context: Context) {
        Store.of(context).setDigestDue(null)
        scheduleAll(context)
    }

    fun cancel(context: Context) {
        Store.of(context).setDigestDue(null)
        context.getSystemService(AlarmManager::class.java).cancel(alarm(context))
    }

    private fun alarm(context: Context): PendingIntent = PendingIntent.getBroadcast(
        context, 0, Intent(context, DigestReceiver::class.java),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
}

class DigestReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                Store.of(app).setDigestDue(null)
                // Newer stories when the network answers in time; the ones already here otherwise.
                val refresh = CoroutineScope(Dispatchers.IO).launch {
                    runCatching {
                        (Refresher(app).refresh("DIGEST") as? Refresher.Outcome.Ok)?.let { Notifier(app).announce(it) }
                    }
                }
                withTimeoutOrNull(8_000) { refresh.join() }
                Store.of(app).getSnapshot()?.takeIf { it.unread > 0 }?.let { Notifier(app).notifyDigest(it) }
                Widgets.update(app)
                DigestScheduler.scheduleAll(app)
            } finally {
                pending.finish()
            }
        }
    }
}
