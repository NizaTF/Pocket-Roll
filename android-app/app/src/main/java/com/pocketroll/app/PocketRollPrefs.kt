package com.pocketroll.app

import android.content.Context
import android.net.Uri
import androidx.documentfile.provider.DocumentFile
import org.json.JSONArray
import org.json.JSONObject
import kotlin.random.Random

data class CropConfig(
    val focusX: Float = 0.5f,
    val focusY: Float = 0.45f,
    val zoom: Float = 1f
)

data class FolderPhoto(
    val name: String,
    val uri: Uri,
    val lastModified: Long,
    val sizeBytes: Long
)

enum class OrderMode(val key: String, val label: String) {
    SEQUENTIAL("sequential", "En orden"),
    SHUFFLE("shuffle", "Aleatorio"),
    RECENT("recent", "Recientes"),
    MANUAL("manual", "Manual");

    companion object {
        fun fromKey(key: String?): OrderMode =
            entries.firstOrNull { it.key == key } ?: SEQUENTIAL
    }
}

object PocketRollPrefs {
    private const val PREFS_NAME = "pocket_roll_prefs"
    private const val KEY_FOLDER_URI = "folder_uri"
    private const val KEY_FOLDER_NAME = "folder_name"
    private const val KEY_ORDER_MODE = "order_mode"
    private const val KEY_INTERVAL_SEC = "interval_sec"
    private const val KEY_CURRENT_INDEX = "current_index"
    private const val KEY_LAST_SWITCH_MS = "last_switch_ms"
    private const val KEY_CROPS_JSON = "crops_json"
    private const val KEY_MANUAL_ORDER_JSON = "manual_order_json"

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun getFolderUri(context: Context): Uri? =
        prefs(context).getString(KEY_FOLDER_URI, null)?.let { Uri.parse(it) }

    fun setFolder(context: Context, uri: Uri, name: String) {
        prefs(context).edit()
            .putString(KEY_FOLDER_URI, uri.toString())
            .putString(KEY_FOLDER_NAME, name)
            .putInt(KEY_CURRENT_INDEX, 0)
            .putLong(KEY_LAST_SWITCH_MS, System.currentTimeMillis())
            .apply()
    }

    fun getFolderName(context: Context): String =
        prefs(context).getString(KEY_FOLDER_NAME, null) ?: "Sin carpeta"

    fun getOrderMode(context: Context): OrderMode =
        OrderMode.fromKey(prefs(context).getString(KEY_ORDER_MODE, null))

    fun setOrderMode(context: Context, mode: OrderMode) {
        prefs(context).edit().putString(KEY_ORDER_MODE, mode.key).apply()
    }

    fun getIntervalSec(context: Context): Int =
        prefs(context).getInt(KEY_INTERVAL_SEC, 0) // 0 = al pulsar 2 veces

    fun setIntervalSec(context: Context, sec: Int) {
        prefs(context).edit()
            .putInt(KEY_INTERVAL_SEC, sec)
            .putLong(KEY_LAST_SWITCH_MS, System.currentTimeMillis())
            .apply()
    }

    fun getCurrentIndex(context: Context): Int =
        prefs(context).getInt(KEY_CURRENT_INDEX, 0)

    fun setCurrentIndex(context: Context, idx: Int) {
        prefs(context).edit()
            .putInt(KEY_CURRENT_INDEX, idx)
            .putLong(KEY_LAST_SWITCH_MS, System.currentTimeMillis())
            .apply()
    }

    fun getLastSwitchMs(context: Context): Long =
        prefs(context).getLong(KEY_LAST_SWITCH_MS, 0L)

    fun getCrop(context: Context, fileName: String): CropConfig {
        val raw = prefs(context).getString(KEY_CROPS_JSON, null) ?: return CropConfig()
        return try {
            val root = JSONObject(raw)
            val obj = root.optJSONObject(fileName) ?: return CropConfig()
            CropConfig(
                focusX = obj.optDouble("focusX", 0.5).toFloat().coerceIn(0f, 1f),
                focusY = obj.optDouble("focusY", 0.45).toFloat().coerceIn(0f, 1f),
                zoom = obj.optDouble("zoom", 1.0).toFloat().coerceIn(1f, 3f)
            )
        } catch (_: Exception) {
            CropConfig()
        }
    }

    fun saveCrop(context: Context, fileName: String, crop: CropConfig) {
        val raw = prefs(context).getString(KEY_CROPS_JSON, null)
        val root = try {
            if (raw != null) JSONObject(raw) else JSONObject()
        } catch (_: Exception) {
            JSONObject()
        }
        val obj = JSONObject().apply {
            put("focusX", crop.focusX.toDouble())
            put("focusY", crop.focusY.toDouble())
            put("zoom", crop.zoom.toDouble())
        }
        root.put(fileName, obj)
        prefs(context).edit().putString(KEY_CROPS_JSON, root.toString()).apply()
    }

    fun getManualOrder(context: Context): List<String> {
        val raw = prefs(context).getString(KEY_MANUAL_ORDER_JSON, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            List(arr.length()) { i -> arr.optString(i) }.filter { it.isNotEmpty() }
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun saveManualOrder(context: Context, names: List<String>) {
        val arr = JSONArray()
        names.forEach { arr.put(it) }
        prefs(context).edit().putString(KEY_MANUAL_ORDER_JSON, arr.toString()).apply()
    }

    fun loadOrderedFolderImages(context: Context): List<FolderPhoto> {
        val uri = getFolderUri(context) ?: return emptyList()
        val tree = DocumentFile.fromTreeUri(context, uri) ?: return emptyList()
        if (!tree.exists() || !tree.isDirectory) return emptyList()

        val rawImages = tree.listFiles().mapNotNull { doc ->
            val name = doc.name ?: return@mapNotNull null
            val mime = doc.type ?: ""
            val isImage = mime.startsWith("image/") ||
                name.endsWith(".jpg", true) ||
                name.endsWith(".jpeg", true) ||
                name.endsWith(".png", true) ||
                name.endsWith(".webp", true)
            if (doc.isFile && isImage) {
                FolderPhoto(
                    name = name,
                    uri = doc.uri,
                    lastModified = doc.lastModified(),
                    sizeBytes = doc.length()
                )
            } else {
                null
            }
        }

        return when (getOrderMode(context)) {
            OrderMode.RECENT -> rawImages.sortedByDescending { it.lastModified }
            OrderMode.MANUAL -> {
                val manual = getManualOrder(context)
                rawImages.sortedWith(compareBy({
                    val pos = manual.indexOf(it.name)
                    if (pos >= 0) pos else Int.MAX_VALUE
                }, { it.name.lowercase() }))
            }
            OrderMode.SHUFFLE -> rawImages.sortedBy { it.name.lowercase() }
            OrderMode.SEQUENTIAL -> rawImages.sortedBy { it.name.lowercase() }
        }
    }

    fun nextPhotoIndex(context: Context, total: Int, current: Int): Int {
        if (total <= 1) return 0
        return if (getOrderMode(context) == OrderMode.SHUFFLE) {
            var next = Random.nextInt(total)
            if (next == current) next = (current + 1) % total
            next
        } else {
            (current + 1) % total
        }
    }
}
