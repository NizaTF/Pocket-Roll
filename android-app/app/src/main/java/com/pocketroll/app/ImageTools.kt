package com.pocketroll.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Shader
import android.net.Uri
import androidx.documentfile.provider.DocumentFile
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

object ImageTools {

    fun decodeSampledBitmap(context: Context, uri: Uri, reqWidth: Int, reqHeight: Int): Bitmap? {
        return try {
            val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            context.contentResolver.openInputStream(uri)?.use { stream ->
                BitmapFactory.decodeStream(stream, null, opts)
            }
            if (opts.outWidth <= 0 || opts.outHeight <= 0) return null

            var inSampleSize = 1
            if (opts.outHeight > reqHeight || opts.outWidth > reqWidth) {
                val halfHeight = opts.outHeight / 2
                val halfWidth = opts.outWidth / 2
                while (halfHeight / inSampleSize >= reqHeight && halfWidth / inSampleSize >= reqWidth) {
                    inSampleSize *= 2
                }
            }

            val decodeOpts = BitmapFactory.Options().apply {
                this.inSampleSize = inSampleSize
                inPreferredConfig = Bitmap.Config.ARGB_8888
            }
            context.contentResolver.openInputStream(uri)?.use { stream ->
                BitmapFactory.decodeStream(stream, null, decodeOpts)
            }
        } catch (_: Exception) {
            null
        }
    }

    fun drawCroppedBitmap(
        canvas: Canvas,
        source: Bitmap,
        targetW: Int,
        targetH: Int,
        crop: CropConfig,
        alpha: Int = 255
    ) {
        if (alpha <= 0) return
        val baseScale = max(
            targetW.toFloat() / source.width.toFloat(),
            targetH.toFloat() / source.height.toFloat()
        )
        val scale = baseScale * crop.zoom.coerceIn(1f, 3f)
        val drawW = source.width * scale
        val drawH = source.height * scale
        val maxPanX = max(0f, drawW - targetW)
        val maxPanY = max(0f, drawH - targetH)

        val dx = -maxPanX * crop.focusX.coerceIn(0f, 1f)
        val dy = -maxPanY * crop.focusY.coerceIn(0f, 1f)

        val dstRect = Rect(
            dx.roundToInt(),
            dy.roundToInt(),
            (dx + drawW).roundToInt(),
            (dy + drawH).roundToInt()
        )
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
            this.alpha = alpha
        }
        canvas.drawBitmap(source, null, dstRect, paint)
    }

    fun renderCroppedBitmap(source: Bitmap, targetW: Int, targetH: Int, crop: CropConfig): Bitmap {
        val out = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        canvas.drawColor(Color.BLACK)
        drawCroppedBitmap(canvas, source, targetW, targetH, crop, 255)
        return out
    }

    /**
     * 100% gratis on-device: upscaling 2x + realce de nitidez y contraste natural.
     */
    fun enhanceBitmapQuality(source: Bitmap): Bitmap {
        val maxSide = 2560
        val scale = min(2f, maxSide.toFloat() / max(source.width, source.height).toFloat()).coerceAtLeast(1f)
        val targetW = (source.width * scale).roundToInt()
        val targetH = (source.height * scale).roundToInt()

        val scaled = Bitmap.createScaledBitmap(source, targetW, targetH, true)
        val out = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)

        // Slight clarity & vibrance boost via ColorMatrix
        val canvas = Canvas(out)
        val cm = ColorMatrix().apply {
            setSaturation(1.12f)
            val contrast = 1.08f
            val translate = (-0.5f * contrast + 0.5f) * 255f
            val cMatrix = ColorMatrix(
                floatArrayOf(
                    contrast, 0f, 0f, 0f, translate,
                    0f, contrast, 0f, 0f, translate,
                    0f, 0f, contrast, 0f, translate,
                    0f, 0f, 0f, 1f, 0f
                )
            )
            postConcat(cMatrix)
        }
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
            colorFilter = ColorMatrixColorFilter(cm)
        }
        canvas.drawBitmap(scaled, 0f, 0f, paint)

        // Fast unsharp-mask pass on pixels
        val pixels = IntArray(targetW * targetH)
        out.getPixels(pixels, 0, targetW, 0, 0, targetW, targetH)
        val copy = pixels.clone()
        for (y in 1 until targetH - 1) {
            val rowOffset = y * targetW
            for (x in 1 until targetW - 1) {
                val i = rowOffset + x
                val c = copy[i]
                val u = copy[i - targetW]
                val d = copy[i + targetW]
                val l = copy[i - 1]
                val r = copy[i + 1]

                val cr = Color.red(c)
                val cg = Color.green(c)
                val cb = Color.blue(c)

                val avgR = (Color.red(u) + Color.red(d) + Color.red(l) + Color.red(r)) / 4
                val avgG = (Color.green(u) + Color.green(d) + Color.green(l) + Color.green(r)) / 4
                val avgB = (Color.blue(u) + Color.blue(d) + Color.blue(l) + Color.blue(r)) / 4

                val nr = (cr + ((cr - avgR) * 0.45f)).roundToInt().coerceIn(0, 255)
                val ng = (cg + ((cg - avgG) * 0.45f)).roundToInt().coerceIn(0, 255)
                val nb = (cb + ((cb - avgB) * 0.45f)).roundToInt().coerceIn(0, 255)
                pixels[i] = Color.rgb(nr, ng, nb)
            }
        }
        out.setPixels(pixels, 0, targetW, 0, 0, targetW, targetH)
        if (scaled != source) scaled.recycle()
        return out
    }

    /**
     * 100% gratis on-device: extiende fotos horizontales o cuadradas para llenar la pantalla sin recortar.
     */
    fun extendBitmapToScreen(source: Bitmap, targetW: Int = 1080, targetH: Int = 2400): Bitmap {
        val out = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)

        // Sample average top and bottom colors for harmonic seamless gradient
        val topColor = sampleBandColor(source, top = true)
        val bottomColor = sampleBandColor(source, top = false)
        val bgPaint = Paint().apply {
            shader = LinearGradient(
                0f, 0f, 0f, targetH.toFloat(),
                topColor, bottomColor, Shader.TileMode.CLAMP
            )
        }
        canvas.drawRect(0f, 0f, targetW.toFloat(), targetH.toFloat(), bgPaint)

        // Soft mirrored blurred backdrop extension
        val smallBlur = Bitmap.createScaledBitmap(source, 48, max(24, (48f * source.height / source.width).roundToInt()), true)
        val coverPaint = Paint(Paint.FILTER_BITMAP_FLAG).apply { alpha = 165 }
        val coverScale = max(targetW.toFloat() / smallBlur.width, targetH.toFloat() / smallBlur.height)
        val bw = (smallBlur.width * coverScale).roundToInt()
        val bh = (smallBlur.height * coverScale).roundToInt()
        val bx = (targetW - bw) / 2
        val by = (targetH - bh) / 2
        canvas.drawBitmap(smallBlur, null, Rect(bx, by, bx + bw, by + bh), coverPaint)
        smallBlur.recycle()

        // Draw centered sharp photo with smooth top/bottom fade
        val imgRatio = source.width.toFloat() / source.height.toFloat()
        var drawW = targetW
        var drawH = (targetW / imgRatio).roundToInt()
        if (drawH > targetH) {
            drawH = targetH
            drawW = (targetH * imgRatio).roundToInt()
        }
        val ox = (targetW - drawW) / 2
        val oy = (targetH - drawH) / 2
        val fgPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        canvas.drawBitmap(source, null, Rect(ox, oy, ox + drawW, oy + drawH), fgPaint)

        // Feather seams softly into the extended backdrop
        if (oy > 8) {
            val feather = min(64, max(24, drawH / 12))
            val topFade = Paint().apply {
                shader = LinearGradient(
                    0f, oy.toFloat(), 0f, (oy + feather).toFloat(),
                    topColor, Color.TRANSPARENT, Shader.TileMode.CLAMP
                )
            }
            canvas.drawRect(0f, oy.toFloat(), targetW.toFloat(), (oy + feather).toFloat(), topFade)

            val botFade = Paint().apply {
                shader = LinearGradient(
                    0f, (oy + drawH - feather).toFloat(), 0f, (oy + drawH).toFloat(),
                    Color.TRANSPARENT, bottomColor, Shader.TileMode.CLAMP
                )
            }
            canvas.drawRect(0f, (oy + drawH - feather).toFloat(), targetW.toFloat(), (oy + drawH).toFloat(), botFade)
        }
        return out
    }

    private fun sampleBandColor(bitmap: Bitmap, top: Boolean): Int {
        val y = if (top) min(bitmap.height - 1, max(0, bitmap.height / 20)) else max(0, bitmap.height - 1 - bitmap.height / 20)
        var rSum = 0L
        var gSum = 0L
        var bSum = 0L
        var count = 0
        val step = max(1, bitmap.width / 24)
        for (x in 0 until bitmap.width step step) {
            val px = bitmap.getPixel(x, y)
            rSum += Color.red(px)
            gSum += Color.green(px)
            bSum += Color.blue(px)
            count++
        }
        if (count == 0) return Color.DKGRAY
        return Color.rgb((rSum / count).toInt(), (gSum / count).toInt(), (bSum / count).toInt())
    }

    fun saveBitmapToFolder(context: Context, folderUri: Uri, fileName: String, bitmap: Bitmap): Uri? {
        val tree = DocumentFile.fromTreeUri(context, folderUri) ?: return null
        val created = tree.createFile("image/jpeg", fileName) ?: return null
        val outBytes = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.JPEG, 94, outBytes)
        context.contentResolver.openOutputStream(created.uri)?.use { stream ->
            stream.write(outBytes.toByteArray())
            stream.flush()
        } ?: return null
        return created.uri
    }
}
