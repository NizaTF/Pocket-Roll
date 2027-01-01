package com.pocketroll.app

import android.app.WallpaperManager
import android.database.ContentObserver
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.DocumentsContract
import android.service.wallpaper.WallpaperService
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.SurfaceHolder
import kotlin.concurrent.thread

class PocketRollWallpaperService : WallpaperService() {

    override fun onCreateEngine(): Engine = PocketRollEngine()

    inner class PocketRollEngine : Engine() {
        private val handler = Handler(Looper.getMainLooper())
        private var visible = false
        private var width = 1080
        private var height = 1920

        private var photos: List<FolderPhoto> = emptyList()
        private var currentBitmap: Bitmap? = null
        private var currentCrop: CropConfig = CropConfig()
        private var previousBitmap: Bitmap? = null
        private var previousCrop: CropConfig = CropConfig()
        private var fadeStartMs: Long = 0L
        private val fadeDurationMs = 700L

        private var lastTapMs = 0L
        private var lastAdvanceMs = 0L
        private var observerRegistered = false

        private val gestureDetector = GestureDetector(
            this@PocketRollWallpaperService,
            object : GestureDetector.SimpleOnGestureListener() {
                override fun onDoubleTap(e: MotionEvent): Boolean {
                    advanceNextWallpaper()
                    return true
                }
            }
        )

        private val folderObserver = object : ContentObserver(handler) {
            override fun onChange(selfChange: Boolean) {
                refreshFolder(showCurrent = true)
            }
        }

        private val drawRunnable = object : Runnable {
            override fun run() {
                drawFrame()
            }
        }

        private val intervalCheckRunnable = object : Runnable {
            override fun run() {
                checkIntervalAndAdvance()
                if (visible) {
                    handler.postDelayed(this, 5000L)
                }
            }
        }

        override fun onCreate(surfaceHolder: SurfaceHolder) {
            super.onCreate(surfaceHolder)
            setTouchEventsEnabled(true)
            registerFolderObserver()
            refreshFolder(showCurrent = true)
        }

        override fun onDestroy() {
            handler.removeCallbacks(drawRunnable)
            handler.removeCallbacks(intervalCheckRunnable)
            if (observerRegistered) {
                contentResolver.unregisterContentObserver(folderObserver)
                observerRegistered = false
            }
            currentBitmap?.recycle()
            previousBitmap?.recycle()
            super.onDestroy()
        }

        override fun onSurfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
            super.onSurfaceChanged(holder, format, width, height)
            this.width = width.coerceAtLeast(1)
            this.height = height.coerceAtLeast(1)
            refreshFolder(showCurrent = true)
        }

        override fun onVisibilityChanged(visible: Boolean) {
            this.visible = visible
            if (visible) {
                registerFolderObserver()
                refreshFolder(showCurrent = true)
                checkIntervalAndAdvance()
                handler.removeCallbacks(intervalCheckRunnable)
                handler.postDelayed(intervalCheckRunnable, 5000L)
            } else {
                handler.removeCallbacks(drawRunnable)
                handler.removeCallbacks(intervalCheckRunnable)
            }
        }

        override fun onTouchEvent(event: MotionEvent) {
            gestureDetector.onTouchEvent(event)
            super.onTouchEvent(event)
        }

        override fun onCommand(
            action: String?,
            x: Int,
            y: Int,
            z: Int,
            extras: Bundle?,
            resultRequested: Boolean
        ): Bundle? {
            if (action == WallpaperManager.COMMAND_TAP) {
                val now = System.currentTimeMillis()
                if (now - lastTapMs < 350L) {
                    lastTapMs = 0L
                    advanceNextWallpaper()
                } else {
                    lastTapMs = now
                }
            }
            return super.onCommand(action, x, y, z, extras, resultRequested)
        }

        private fun registerFolderObserver() {
            val folderUri = PocketRollPrefs.getFolderUri(this@PocketRollWallpaperService) ?: return
            if (observerRegistered) return
            try {
                val docId = DocumentsContract.getTreeDocumentId(folderUri)
                val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(folderUri, docId)
                contentResolver.registerContentObserver(childrenUri, true, folderObserver)
                observerRegistered = true
            } catch (_: Exception) {
                // Fallback polling via onVisibilityChanged handles updates automatically
            }
        }

        private fun checkIntervalAndAdvance() {
            val intervalSec = PocketRollPrefs.getIntervalSec(this@PocketRollWallpaperService)
            if (intervalSec <= 0) return
            val lastSwitch = PocketRollPrefs.getLastSwitchMs(this@PocketRollWallpaperService)
            val elapsed = System.currentTimeMillis() - lastSwitch
            if (elapsed >= intervalSec * 1000L) {
                advanceNextWallpaper()
            }
        }

        private fun advanceNextWallpaper() {
            val now = System.currentTimeMillis()
            if (now - lastAdvanceMs < 400L) return
            lastAdvanceMs = now

            thread {
                val list = PocketRollPrefs.loadOrderedFolderImages(this@PocketRollWallpaperService)
                if (list.isEmpty()) return@thread
                val curr = PocketRollPrefs.getCurrentIndex(this@PocketRollWallpaperService)
                    .coerceIn(0, list.lastIndex)
                val nextIdx = PocketRollPrefs.nextPhotoIndex(this@PocketRollWallpaperService, list.size, curr)
                PocketRollPrefs.setCurrentIndex(this@PocketRollWallpaperService, nextIdx)
                val target = list[nextIdx]
                val bmp = ImageTools.decodeSampledBitmap(
                    this@PocketRollWallpaperService,
                    target.uri,
                    width,
                    height
                ) ?: return@thread
                val crop = PocketRollPrefs.getCrop(this@PocketRollWallpaperService, target.name)

                handler.post {
                    photos = list
                    previousBitmap?.recycle()
                    previousBitmap = currentBitmap
                    previousCrop = currentCrop
                    currentBitmap = bmp
                    currentCrop = crop
                    fadeStartMs = System.currentTimeMillis()
                    drawFrame()
                }
            }
        }

        private fun refreshFolder(showCurrent: Boolean) {
            thread {
                val list = PocketRollPrefs.loadOrderedFolderImages(this@PocketRollWallpaperService)
                if (list.isEmpty()) {
                    handler.post {
                        photos = emptyList()
                        drawFrame()
                    }
                    return@thread
                }
                val idx = PocketRollPrefs.getCurrentIndex(this@PocketRollWallpaperService)
                    .coerceIn(0, list.lastIndex)
                val target = list[idx]
                val crop = PocketRollPrefs.getCrop(this@PocketRollWallpaperService, target.name)
                val bmp = if (showCurrent) {
                    ImageTools.decodeSampledBitmap(
                        this@PocketRollWallpaperService,
                        target.uri,
                        width,
                        height
                    )
                } else null

                handler.post {
                    photos = list
                    if (bmp != null) {
                        previousBitmap?.recycle()
                        previousBitmap = currentBitmap
                        previousCrop = currentCrop
                        currentBitmap = bmp
                        currentCrop = crop
                        fadeStartMs = if (previousBitmap != null) System.currentTimeMillis() else 0L
                    }
                    drawFrame()
                }
            }
        }

        private fun drawFrame() {
            val holder = surfaceHolder
            var canvas: Canvas? = null
            var animating = false
            try {
                canvas = holder.lockCanvas()
                if (canvas != null) {
                    canvas.drawColor(Color.parseColor("#111827"))
                    val curr = currentBitmap
                    val prev = previousBitmap
                    if (curr != null) {
                        if (prev != null && fadeStartMs > 0L) {
                            val elapsed = (System.currentTimeMillis() - fadeStartMs).coerceAtLeast(0L)
                            val progress = (elapsed.toFloat() / fadeDurationMs.toFloat()).coerceIn(0f, 1f)
                            val currAlpha = (progress * 255).toInt()
                            ImageTools.drawCroppedBitmap(canvas, prev, width, height, previousCrop, 255)
                            ImageTools.drawCroppedBitmap(canvas, curr, width, height, currentCrop, currAlpha)
                            if (progress < 1f) {
                                animating = true
                            } else {
                                previousBitmap?.recycle()
                                previousBitmap = null
                                fadeStartMs = 0L
                            }
                        } else {
                            ImageTools.drawCroppedBitmap(canvas, curr, width, height, currentCrop, 255)
                        }
                    }
                }
            } finally {
                if (canvas != null) {
                    holder.unlockCanvasAndPost(canvas)
                }
            }
            if (animating && visible) {
                handler.removeCallbacks(drawRunnable)
                handler.postDelayed(drawRunnable, 16L)
            }
        }
    }
}
