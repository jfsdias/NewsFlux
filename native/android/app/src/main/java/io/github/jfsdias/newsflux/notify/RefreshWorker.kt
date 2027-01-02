package io.github.jfsdias.newsflux.notify

import android.content.Context
import android.net.ConnectivityManager
import androidx.work.Operation
import androidx.work.WorkInfo
import androidx.work.Worker
import androidx.work.WorkerParameters
import io.github.jfsdias.newsflux.core.Refresher
import io.github.jfsdias.newsflux.core.Store
import io.github.jfsdias.newsflux.core.Story
import io.github.jfsdias.newsflux.core.TroubleRecord
import io.github.jfsdias.newsflux.core.TroubleRecord.Area.worker
import io.github.jfsdias.newsflux.widget.Widgets
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withTimeout

/**
 * Background refresh: network connected, about every 30 minutes, the system
 * decides. The requests of one run share 25 seconds (Refresher), so does the rest here. The pictures
 * of the kept stories come after it, with a time of their own.
 */
class RefreshWorker(context: Context, params: WorkerParameters) : Worker(context, params) {

    override fun doWork(): Result {
        var inRun = false
        return try {
            var fresh: Refresher.Outcome.Ok? = null
            kotlinx.coroutines.runBlocking {
                withTimeout(HARD_LIMIT_MS) {
                    val context = applicationContext
                    val refresher = Refresher(context)
                    val origin = if (inputData.getBoolean("immediate", false)) "IMMEDIATE" else "PERIODIC"
                    inRun = true
                    val outcome = refresher.refresh(origin)
                    inRun = false
                    if (outcome is Refresher.Outcome.Ok) {
                        Notifier(context).announce(outcome)
                        Widgets.refreshAll(context)
                        DigestScheduler.scheduleAll(context)
                        fresh = outcome
                    }
                }
            }
            fresh?.let { keepPictures(it.entries) }
            Result.success()
        } catch (_: CancellationException) {
            if (!isStopped) TroubleRecord.note(applicationContext, worker, "CANCELLED")
            Result.success()
        } catch (error: Exception) {
            if (!inRun) TroubleRecord.failure(applicationContext, worker, error)
            Result.success() // transient; WorkManager retries on its own schedule
        }
    }

    override fun onStopped() = noteSystemStop(applicationContext, stopReason)

    /** One picture per story, and only over a connection that does not cost by the megabyte. */
    private fun keepPictures(stories: List<Story>) {
        val store = Store.of(applicationContext)
        val network = applicationContext.getSystemService(ConnectivityManager::class.java)
        val deadline = System.nanoTime() + PICTURES_LIMIT_MS * 1_000_000
        if (!store.isKeepArticles()) return
        store.offlinePictures()?.keep(stories.map { it.image }, allowed = store::isKeepArticles) {
            !isStopped && System.nanoTime() < deadline && !network.isActiveNetworkMetered
        }
    }

    companion object {
        const val HARD_LIMIT_MS = 25_000L
        private const val PICTURES_LIMIT_MS = 120_000L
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
            trackSchedule(context) {
                androidx.work.WorkManager.getInstance(context)
                    .enqueueUniquePeriodicWork(UNIQUE, androidx.work.ExistingPeriodicWorkPolicy.UPDATE, req)
            }
        }

        /**
         * Sends what was read or saved outside the reader. A new choice, or opening the app, does not wait
         * for the pause after an earlier failure, which can be of hours.
         */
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
            trackSchedule(context) {
                androidx.work.WorkManager.getInstance(context)
                    .enqueueUniqueWork("newsflux_changes", androidx.work.ExistingWorkPolicy.REPLACE, request.build())
            }
        }

        fun enqueueNow(context: Context) {
            val req = androidx.work.OneTimeWorkRequestBuilder<RefreshWorker>()
                .setConstraints(
                    androidx.work.Constraints.Builder()
                        .setRequiredNetworkType(androidx.work.NetworkType.CONNECTED)
                        .build(),
                )
                .addTag(TAG)
                .setInputData(androidx.work.workDataOf("immediate" to true))
                .build()
            trackSchedule(context) {
                androidx.work.WorkManager.getInstance(context)
                    .enqueueUniqueWork("newsflux_refresh_now", androidx.work.ExistingWorkPolicy.REPLACE, req)
            }
        }

        private fun trackSchedule(context: Context, enqueue: () -> Operation) {
            val result = try {
                enqueue().result
            } catch (error: Exception) {
                TroubleRecord.failure(context, worker, error)
                throw error
            }
            result.addListener({
                try {
                    result.get()
                } catch (error: Exception) {
                    TroubleRecord.failure(context, worker, error.cause ?: error)
                }
            }, Runnable::run)
        }
    }
}

class ChangesWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun onStopped() = noteSystemStop(applicationContext, stopReason)

    override fun doWork(): Result {
        val store = Store.of(applicationContext)
        return if (Refresher(applicationContext).flushQueue() || store.getSessionBlob() == null || store.isAuthInvalid()) {
            Result.success()
        } else {
            Result.retry()
        }
    }
}

private fun noteSystemStop(context: Context, reason: Int) {
    // A logout or a newer request can cancel work explicitly.
    when (reason) {
        WorkInfo.STOP_REASON_CANCELLED_BY_APP, WorkInfo.STOP_REASON_UNKNOWN, WorkInfo.STOP_REASON_NOT_STOPPED -> Unit
        else -> { TroubleRecord.note(context, worker, "CANCELLED") }
    }
}
