package com.pocketroll.app

import android.app.WallpaperManager
import android.content.Context
import android.content.res.Resources
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

class FolderSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val list = PocketRollPrefs.loadOrderedFolderImages(applicationContext)
        if (list.isEmpty()) return Result.success()

        val curr = PocketRollPrefs.getCurrentIndex(applicationContext).coerceIn(0, list.lastIndex)
        val nextIdx = PocketRollPrefs.nextPhotoIndex(applicationContext, list.size, curr)
        PocketRollPrefs.setCurrentIndex(applicationContext, nextIdx)

        val selected = list[nextIdx]
        val metrics = Resources.getSystem().displayMetrics
        val targetW = metrics.widthPixels.coerceAtLeast(1080)
        val targetH = metrics.heightPixels.coerceAtLeast(1920)

        val decoded = ImageTools.decodeSampledBitmap(applicationContext, selected.uri, targetW, targetH)
            ?: return Result.failure()
        val crop = PocketRollPrefs.getCrop(applicationContext, selected.name)
        val finalBitmap = ImageTools.renderCroppedBitmap(decoded, targetW, targetH, crop)

        val wm = WallpaperManager.getInstance(applicationContext)
        wm.setBitmap(
            finalBitmap,
            null,
            true,
            WallpaperManager.FLAG_SYSTEM or WallpaperManager.FLAG_LOCK
        )
        if (decoded != finalBitmap) decoded.recycle()
        finalBitmap.recycle()
        return Result.success()
    }

    companion object {
        private const val WORK_NAME = "pocket_roll_periodic_sync"

        fun scheduleOrCancel(context: Context, intervalSec: Int) {
            val wm = WorkManager.getInstance(context)
            if (intervalSec < 900) {
                wm.cancelUniqueWork(WORK_NAME)
                return
            }
            val minutes = (intervalSec / 60L).coerceAtLeast(15L)
            val request = PeriodicWorkRequestBuilder<FolderSyncWorker>(minutes, TimeUnit.MINUTES).build()
            wm.enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.UPDATE,
                request
            )
        }
    }
}
