import React, {useState} from 'react';
import {Check, Copy, Download, Smartphone} from 'lucide-react';
import {PWAInstallButton} from './PWAInstallButton';

const KOTLIN_WALLPAPER_SERVICE = `package com.carrusel.fondos

import android.app.WallpaperManager
import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.documentfile.provider.DocumentFile
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import kotlin.random.Random

class CarouselWallpaperService : android.service.wallpaper.WallpaperService() {
    override fun onCreateEngine(): Engine = object : Engine() {
        private var lastTapMs = 0L

        override fun onCommand(
            action: String?, x: Int, y: Int, z: Int,
            extras: android.os.Bundle?, resultRequested: Boolean
        ): android.os.Bundle? {
            if (action == WallpaperManager.COMMAND_TAP) {
                val now = System.currentTimeMillis()
                if (now - lastTapMs < 320L) {
                    lastTapMs = 0L
                    // Cambia inmediatamente al siguiente fondo al pulsar dos veces
                    FolderSyncWorker.advanceNow(applicationContext)
                } else {
                    lastTapMs = now
                }
            }
            return super.onCommand(action, x, y, z, extras, resultRequested)
        }
    }
}

class FolderSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences("carrusel_prefs", Context.MODE_PRIVATE)
        val folderUriStr = prefs.getString("folder_uri", null) ?: return Result.success()
        val orderMode = prefs.getString("order_mode", "sequential") ?: "sequential"
        var index = prefs.getInt("current_index", 0)

        val folder = DocumentFile.fromTreeUri(applicationContext, Uri.parse(folderUriStr))
            ?: return Result.retry()

        // Sincronización automática: lee siempre los archivos actuales de la carpeta
        val images = folder.listFiles()
            .filter { it.isFile && (it.type?.startsWith("image/") == true) }
            .let { list ->
                when (orderMode) {
                    "recent" -> list.sortedByDescending { it.lastModified() }
                    "sequential" -> list.sortedBy { it.name?.lowercase() ?: "" }
                    else -> list
                }
            }

        if (images.isEmpty()) return Result.success()

        val selected = if (orderMode == "shuffle") {
            images[Random.nextInt(images.size)]
        } else {
            val safeIdx = index % images.size
            prefs.edit().putInt("current_index", (safeIdx + 1) % images.size).apply()
            images[safeIdx]
        }

        applicationContext.contentResolver.openInputStream(selected.uri)?.use { stream ->
            val bitmap = BitmapFactory.decodeStream(stream) ?: return Result.failure()
            val wallpaperManager = WallpaperManager.getInstance(applicationContext)
            wallpaperManager.setBitmap(bitmap, null, true, WallpaperManager.FLAG_SYSTEM or WallpaperManager.FLAG_LOCK)
        }

        return Result.success()
    }

    companion object {
        fun advanceNow(context: Context) {
            val req = androidx.work.OneTimeWorkRequestBuilder<FolderSyncWorker>().build()
            androidx.work.WorkManager.getInstance(context).enqueue(req)
        }
    }
}`;

const KOTLIN_MAIN_ACTIVITY = `package com.carrusel.fondos

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.documentfile.provider.DocumentFile
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

class MainActivity : ComponentActivity() {

    private val pickFolder = registerForActivityResult(
        ActivityResultContracts.OpenDocumentTree()
    ) { uri: Uri? ->
        uri ?: return@registerForActivityResult
        contentResolver.takePersistableUriPermission(
            uri,
            Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        )
        getSharedPreferences("carrusel_prefs", MODE_PRIVATE)
            .edit()
            .putString("folder_uri", uri.toString())
            .apply()

        val work = PeriodicWorkRequestBuilder<FolderSyncWorker>(15, TimeUnit.MINUTES).build()
        WorkManager.getInstance(this).enqueueUniquePeriodicWork(
            "carrusel_sync",
            ExistingPeriodicWorkPolicy.UPDATE,
            work
        )
    }

    // Borrar un fondo directamente de la carpeta SAF en Android
    fun deleteWallpaperFromFolder(fileUri: Uri): Boolean {
        val doc = DocumentFile.fromSingleUri(this, fileUri) ?: return false
        return doc.delete()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Llama a pickFolder.launch(null) desde tu botón "Añadir carpeta"
    }
}`;

export const AndroidExportPanel: React.FC = () => {
  const [copiedId, setCopiedId] = useState<'worker' | 'activity' | null>(null);

  const handleCopy = async (id: 'worker' | 'activity', code: string) => {
    await navigator.clipboard.writeText(code);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDownloadKotlin = () => {
    const bundle = `// Archivo 1: FolderSyncWorker.kt\n${KOTLIN_WALLPAPER_SERVICE}\n\n// Archivo 2: MainActivity.kt\n${KOTLIN_MAIN_ACTIVITY}\n`;
    const blob = new Blob([bundle], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'CarruselFondosAndroid.kt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Real Android APK (changes real home & lock screen wallpaper) */}
      <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/25 p-6">
        <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
          APK Nativo Pocket Roll (cambia el fondo real de tu móvil)
        </h2>
        <p className="mt-1.5 text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed">
          Por seguridad de Android, ninguna página web ni PWA puede cambiar el fondo del sistema desde el navegador.
          Por eso el proyecto incluye la app nativa completa en <code className="font-mono-tabular text-xs">android-app/</code> y un flujo automático en GitHub que compila el archivo <strong>PocketRoll.apk</strong> listo para instalar en tu teléfono.
        </p>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-blue-200/70 dark:border-blue-900/50">
          <div>
            <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
              1. Sube el repo a GitHub
            </div>
            <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
              GitHub Actions compilará automáticamente el proyecto Android sin necesidad de tener PC.
            </p>
          </div>
          <div>
            <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
              2. Descarga PocketRoll.apk
            </div>
            <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
              En tu repositorio ve a Actions → Build Android APK → descarga PocketRoll-Android-APK e instálalo.
            </p>
          </div>
          <div>
            <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
              3. Activa tu fondo real
            </div>
            <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
              Elige tu carpeta, ajusta el encuadre y pulsa Activar carrusel como fondo real (doble toque incluido).
            </p>
          </div>
        </div>
      </div>

      {/* Install as Android App (PWA) */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161A20] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
              Versión web instalable (PWA)
            </h2>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
              Úsala también sin conexión como herramienta para preparar encuadres, mejorar calidad a HD y extender fotos horizontales.
            </p>
          </div>
          <div className="shrink-0">
            <PWAInstallButton />
          </div>
        </div>
      </div>

      {/* Native Android Kotlin Source Code */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161A20] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 h-9 w-9 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                Código nativo Android (Kotlin) para cambio automático del sistema
              </h3>
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                Android solo permite cambiar el fondo de bloqueo/inicio en segundo plano mediante una app APK nativa.
                Aquí tienes el código fuente completo con Storage Access Framework y WorkManager.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadKotlin}
            className="min-h-[42px] px-4 rounded-xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-xs font-medium flex items-center gap-2 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>Descargar .kt</span>
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-mono-tabular font-medium text-neutral-700 dark:text-neutral-300">
                FolderSyncWorker.kt
              </span>
              <button
                type="button"
                onClick={() => handleCopy('worker', KOTLIN_WALLPAPER_SERVICE)}
                className="min-h-[34px] px-2.5 rounded-lg text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1.5"
              >
                {copiedId === 'worker' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'worker' ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>
            <pre className="p-4 rounded-xl bg-neutral-950 text-neutral-200 text-xs font-mono-tabular overflow-x-auto max-h-64">
              <code>{KOTLIN_WALLPAPER_SERVICE}</code>
            </pre>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-mono-tabular font-medium text-neutral-700 dark:text-neutral-300">
                MainActivity.kt
              </span>
              <button
                type="button"
                onClick={() => handleCopy('activity', KOTLIN_MAIN_ACTIVITY)}
                className="min-h-[34px] px-2.5 rounded-lg text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1.5"
              >
                {copiedId === 'activity' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'activity' ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>
            <pre className="p-4 rounded-xl bg-neutral-950 text-neutral-200 text-xs font-mono-tabular overflow-x-auto max-h-56">
              <code>{KOTLIN_MAIN_ACTIVITY}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
