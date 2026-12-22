package io.github.jfsdias.newsflux.notify

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters
import io.github.jfsdias.newsflux.core.Refresher
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.shortcuts.Shortcuts
import io.github.jfsdias.newsflux.widget.Widgets
import kotlinx.coroutines.withTimeout
import org.json.JSONObject

/**
 * Background refresh: network connected, about every 30 minutes, the system
 * decides. One run has a hard limit of 25 seconds.
 */
class RefreshWorker(context: Context, params: WorkerParameters) : Worker(context, params) {

    override fun doWork(): Result = try {
        kotlinx.coroutines.runBlocking {
        withTimeout(HARD_LIMIT_MS) {
            val context = applicationContext
            val refresher = Refresher(context)
            val outcome = refresher.refresh()
            when (outcome) {
                is Refresher.Outcome.Ok -> {
                    val store = Store.of(context)
                    val settings = store.getSettings()
                    val snapshot = store.getSnapshot()
                    if (settings.enabled && settings.newStories) {
                        Notifier(context).notifyNewStories(outcome.newStories, settings.feedIds.toSet())
                    }
                    // A story read elsewhere loses its notification on the next refresh.
                    if (snapshot != null) {
                        val readIds = (snapshot.essentials + snapshot.latest).filter { it.read }.map { it.id }
                        val notifier = Notifier(context)
                        readIds.forEach { notifier.cancelFor(it) }
                    }
                    Widgets.refreshAll(context)
                    Shortcuts.refresh(context)
                    DigestScheduler.scheduleAll(context)
                }
                is Refresher.Outcome.AuthStopped -> {
                    // Stops refreshing until the next setSession; no retry storm.
                    Result.success()
                }
                else -> Result.success() // keep old snapshot, system retries later
            }
        }
        Result.success()
        }
    } catch (_: Exception) {
        Result.success() // transient; WorkManager retries on its own schedule
    }

    companion object {
        const val HARD_LIMIT_MS = 25_000L
        const val UNIQUE = "newsflux_refresh"
        const val TAG = "newsflux"

        fun enqueuePeriodic(context: Context) {
            val req = androidx.work.PeriodicWorkRequestBuilder<RefreshWorker>(
                30, java.util.concurrent.TimeUnit.MINUTES,
            )
                .setConstraints(
                    androidx.work.Constraints.Builder()
                        .setRequiredNetworkType(androidx.work.NetworkType.CONNECTED)
                        .build(),
                )
                .addTag(TAG)
                .build()
            androidx.work.WorkManager.getInstance(context)
                .enqueueUniquePeriodicWork(UNIQUE, androidx.work.ExistingPeriodicWorkPolicy.UPDATE, req)
        }

        /** Sends what was read or saved outside the reader. */
        fun sendChanges(context: Context) {
            val request = androidx.work.OneTimeWorkRequestBuilder<ChangesWorker>()
                .setConstraints(
                    androidx.work.Constraints.Builder()
                        .setRequiredNetworkType(androidx.work.NetworkType.CONNECTED).build(),
                )
                .addTag(TAG)
            if (android.os.Build.VERSION.SDK_INT >= 31) {
                request.setExpedited(androidx.work.OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
            }
            androidx.work.WorkManager.getInstance(context)
                .enqueueUniqueWork("newsflux_changes", androidx.work.ExistingWorkPolicy.APPEND_OR_REPLACE, request.build())
        }

        fun enqueueNow(context: Context) {
            val req = androidx.work.OneTimeWorkRequestBuilder<RefreshWorker>()
                .setConstraints(
                    androidx.work.Constraints.Builder()
                        .setRequiredNetworkType(androidx.work.NetworkType.CONNECTED)
                        .build(),
                )
                .addTag(TAG)
                .build()
            androidx.work.WorkManager.getInstance(context).enqueueUniqueWork("newsflux_refresh_now", androidx.work.ExistingWorkPolicy.REPLACE, req)
        }
    }
}

class ChangesWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val store = Store.of(applicationContext)
        return if (Refresher(applicationContext).flushQueue() || store.getSessionBlob() == null || store.isAuthInvalid()) {
            Result.success()
        } else {
            Result.retry()
        }
    }
}
