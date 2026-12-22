package io.github.jfsdias.newsflux.notify

import android.content.Context
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import io.github.jfsdias.newsflux.core.Refresher
import io.github.jfsdias.newsflux.core.Store
import java.time.Duration
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.util.concurrent.TimeUnit

/**
 * Digest scheduling without exact-alarm permission: one-shot WorkManager work
 * with an initial delay to the next digest time. The delay is recomputed after
 * each run and on time/zone change (TimeReceiver) and boot.
 */
object DigestScheduler {

    const val UNIQUE = "newsflux_digest"
    private const val TAG = "newsflux"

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

    fun scheduleAll(context: Context) {
        val settings = Store.of(context).getSettings()
        val wm = WorkManager.getInstance(context)
        if (!settings.enabled || !settings.digest || settings.digestTimes.isEmpty()) {
            wm.cancelUniqueWork(UNIQUE)
            return
        }
        val delay = nextDelayMs(settings.digestTimes) ?: run {
            wm.cancelUniqueWork(UNIQUE)
            return
        }
        val req = OneTimeWorkRequestBuilder<DigestWorker>()
            .setInitialDelay(delay, TimeUnit.MILLISECONDS)
            .addTag(TAG)
            .build()
        wm.enqueueUniqueWork(UNIQUE, ExistingWorkPolicy.REPLACE, req)
    }

    fun cancel(context: Context) {
        WorkManager.getInstance(context).cancelUniqueWork(UNIQUE)
    }
}

class DigestWorker(context: Context, params: androidx.work.WorkerParameters) :
    androidx.work.Worker(context, params) {

    override fun doWork(): androidx.work.ListenableWorker.Result {
        val context = applicationContext
        val store = Store.of(context)
        val settings = store.getSettings()
        if (settings.enabled && settings.digest) {
            // Refresh first when the system allows, then use the newest snapshot.
            Refresher(context).refresh()
            val snapshot = store.getSnapshot()
            if (snapshot != null) Notifier(context).notifyDigest(snapshot)
        }
        // Recompute the delay after each run.
        DigestScheduler.scheduleAll(context)
        return androidx.work.ListenableWorker.Result.success()
    }
}
