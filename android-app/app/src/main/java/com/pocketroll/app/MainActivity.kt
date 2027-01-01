package com.pocketroll.app

import android.app.WallpaperManager
import android.content.ComponentName
import android.content.Intent
import android.content.res.Resources
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowDownward
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material.icons.filled.AutoFixHigh
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.OpenInFull
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.filled.Wallpaper
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.documentfile.provider.DocumentFile
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(
                colorScheme = lightColorScheme(
                    primary = Color(0xFF2563EB),
                    background = Color(0xFFF6F7F9),
                    surface = Color(0xFFFFFFFF)
                )
            ) {
                PocketRollApp(activity = this)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PocketRollApp(activity: ComponentActivity) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var folderName by remember { mutableStateOf(PocketRollPrefs.getFolderName(context)) }
    var photos by remember { mutableStateOf<List<FolderPhoto>>(emptyList()) }
    var orderMode by remember { mutableStateOf(PocketRollPrefs.getOrderMode(context)) }
    var intervalSec by remember { mutableIntStateOf(PocketRollPrefs.getIntervalSec(context)) }
    var editingPhoto by remember { mutableStateOf<FolderPhoto?>(null) }
    var photoToDelete by remember { mutableStateOf<FolderPhoto?>(null) }
    var refreshTick by remember { mutableIntStateOf(0) }

    fun reloadFolder() {
        scope.launch(Dispatchers.IO) {
            val loaded = PocketRollPrefs.loadOrderedFolderImages(context)
            withContext(Dispatchers.Main) {
                photos = loaded
                folderName = PocketRollPrefs.getFolderName(context)
            }
        }
    }

    // Auto-sync whenever user returns to app after adding/removing photos
    DisposableEffect(activity) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                reloadFolder()
            }
        }
        activity.lifecycle.addObserver(observer)
        onDispose { activity.lifecycle.removeObserver(observer) }
    }

    LaunchedEffect(refreshTick, orderMode) {
        reloadFolder()
    }

    val pickFolderLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocumentTree()
    ) { uri: Uri? ->
        if (uri != null) {
            val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            try {
                context.contentResolver.takePersistableUriPermission(uri, flags)
            } catch (_: Exception) {
                try {
                    context.contentResolver.takePersistableUriPermission(
                        uri,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION
                    )
                } catch (_: Exception) {
                }
            }
            val docName = DocumentFile.fromTreeUri(context, uri)?.name ?: "Mi carpeta"
            PocketRollPrefs.setFolder(context, uri, docName)
            folderName = docName
            refreshTick++
            Toast.makeText(context, "Carpeta \"$docName\" conectada", Toast.LENGTH_SHORT).show()
        }
    }

    fun activateLiveWallpaper() {
        if (photos.isEmpty()) {
            Toast.makeText(context, "Primero añade una carpeta con fotos", Toast.LENGTH_SHORT).show()
            return
        }
        val intent = Intent(WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER).apply {
            putExtra(
                WallpaperManager.EXTRA_LIVE_WALLPAPER_COMPONENT,
                ComponentName(context, PocketRollWallpaperService::class.java)
            )
        }
        try {
            context.startActivity(intent)
        } catch (_: Exception) {
            try {
                context.startActivity(Intent(WallpaperManager.ACTION_LIVE_WALLPAPER_CHOOSER))
            } catch (_: Exception) {
                Toast.makeText(
                    context,
                    "No se pudo abrir el selector de fondos animados",
                    Toast.LENGTH_LONG
                ).show()
            }
        }
    }

    fun applySinglePhotoNow(photo: FolderPhoto, index: Int) {
        scope.launch(Dispatchers.IO) {
            val metrics = Resources.getSystem().displayMetrics
            val w = metrics.widthPixels.coerceAtLeast(1080)
            val h = metrics.heightPixels.coerceAtLeast(1920)
            val bmp = ImageTools.decodeSampledBitmap(context, photo.uri, w, h)
            if (bmp != null) {
                val crop = PocketRollPrefs.getCrop(context, photo.name)
                val cropped = ImageTools.renderCroppedBitmap(bmp, w, h, crop)
                WallpaperManager.getInstance(context).setBitmap(
                    cropped,
                    null,
                    true,
                    WallpaperManager.FLAG_SYSTEM or WallpaperManager.FLAG_LOCK
                )
                PocketRollPrefs.setCurrentIndex(context, index)
                if (bmp != cropped) bmp.recycle()
                cropped.recycle()
                withContext(Dispatchers.Main) {
                    Toast.makeText(context, "Fondo aplicado en tu móvil", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(
                            text = "Pocket Roll",
                            fontWeight = FontWeight.Bold,
                            fontSize = 20.sp
                        )
                        Text(
                            text = "$folderName · ${photos.size} fotos",
                            fontSize = 12.sp,
                            color = Color(0xFF6B7280),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                },
                actions = {
                    IconButton(onClick = { refreshTick++ }) {
                        Icon(Icons.Default.Refresh, contentDescription = "Sincronizar")
                    }
                    Button(
                        onClick = { pickFolderLauncher.launch(null) },
                        shape = RoundedCornerShape(12.dp),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                        modifier = Modifier.padding(end = 8.dp)
                    ) {
                        Icon(Icons.Default.FolderOpen, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Carpeta", fontSize = 12.sp)
                    }
                }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 16.dp)
        ) {
            Spacer(Modifier.height(8.dp))

            // Primary CTA: Activate real Android Live Wallpaper Carousel
            Button(
                onClick = { activateLiveWallpaper() },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2563EB))
            ) {
                Icon(Icons.Default.Wallpaper, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text("Activar carrusel como fondo real", fontWeight = FontWeight.SemiBold)
            }

            Spacer(Modifier.height(12.dp))

            // Order mode row
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OrderMode.entries.forEach { mode ->
                    FilterChip(
                        selected = orderMode == mode,
                        onClick = {
                            orderMode = mode
                            PocketRollPrefs.setOrderMode(context, mode)
                        },
                        label = { Text(mode.label, fontSize = 12.sp) }
                    )
                }
            }

            // Interval selector row
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                val options = listOf(
                    0 to "Al pulsar 2 veces",
                    30 to "30 seg",
                    900 to "15 min",
                    3600 to "1 hora",
                    86400 to "24 horas"
                )
                options.forEach { (sec, label) ->
                    FilterChip(
                        selected = intervalSec == sec,
                        onClick = {
                            intervalSec = sec
                            PocketRollPrefs.setIntervalSec(context, sec)
                            FolderSyncWorker.scheduleOrCancel(context, sec)
                        },
                        label = { Text(label, fontSize = 12.sp) }
                    )
                }
            }

            Spacer(Modifier.height(8.dp))

            if (photos.isEmpty()) {
                Box(
                    modifier = Modifier.fillMaxSize(),
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            text = "Elige una carpeta con tus fotos",
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 16.sp
                        )
                        Spacer(Modifier.height(6.dp))
                        Text(
                            text = "Al añadir o borrar fotos en la carpeta se actualizarán automáticamente.",
                            fontSize = 13.sp,
                            color = Color(0xFF6B7280)
                        )
                        Spacer(Modifier.height(16.dp))
                        Button(onClick = { pickFolderLauncher.launch(null) }) {
                            Text("Añadir carpeta")
                        }
                    }
                }
            } else {
                LazyVerticalGrid(
                    columns = GridCells.Fixed(2),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    contentPadding = PaddingValues(bottom = 24.dp),
                    modifier = Modifier.fillMaxSize()
                ) {
                    itemsIndexed(photos, key = { _, p -> p.uri.toString() }) { index, photo ->
                        PhotoCard(
                            photo = photo,
                            index = index,
                            total = photos.size,
                            showManualOrder = orderMode == OrderMode.MANUAL,
                            onApplyNow = { applySinglePhotoNow(photo, index) },
                            onEdit = { editingPhoto = photo },
                            onMove = { dir ->
                                val names = photos.map { it.name }.toMutableList()
                                val target = index + dir
                                if (target in names.indices) {
                                    val tmp = names[index]
                                    names[index] = names[target]
                                    names[target] = tmp
                                    PocketRollPrefs.saveManualOrder(context, names)
                                    reloadFolder()
                                }
                            },
                            onDelete = { photoToDelete = photo }
                        )
                    }
                }
            }
        }
    }

    // Confirm real deletion from folder
    photoToDelete?.let { target ->
        AlertDialog(
            onDismissRequest = { photoToDelete = null },
            title = { Text("¿Borrar de la carpeta?") },
            text = { Text("Se eliminará \"${target.name}\" de tu carpeta del móvil.") },
            confirmButton = {
                TextButton(
                    onClick = {
                        photoToDelete = null
                        scope.launch(Dispatchers.IO) {
                            val deleted = DocumentFile.fromSingleUri(context, target.uri)?.delete() == true
                            withContext(Dispatchers.Main) {
                                Toast.makeText(
                                    context,
                                    if (deleted) "Eliminado de la carpeta" else "No se pudo borrar el archivo",
                                    Toast.LENGTH_SHORT
                                ).show()
                                reloadFolder()
                            }
                        }
                    }
                ) {
                    Text("Borrar", color = Color(0xFFDC2626))
                }
            },
            dismissButton = {
                TextButton(onClick = { photoToDelete = null }) {
                    Text("Cancelar")
                }
            }
        )
    }

    // Crop, Free Enhance & Free Extend Studio Dialog
    editingPhoto?.let { photo ->
        PhotoStudioDialog(
            photo = photo,
            onDismiss = { editingPhoto = null },
            onSavedToFolder = {
                editingPhoto = null
                reloadFolder()
            }
        )
    }
}

@Composable
private fun PhotoCard(
    photo: FolderPhoto,
    index: Int,
    total: Int,
    showManualOrder: Boolean,
    onApplyNow: () -> Unit,
    onEdit: () -> Unit,
    onMove: (Int) -> Unit,
    onDelete: () -> Unit
) {
    val context = LocalContext.current
    var thumb by remember(photo.uri) { mutableStateOf<Bitmap?>(null) }

    LaunchedEffect(photo.uri) {
        withContext(Dispatchers.IO) {
            thumb = ImageTools.decodeSampledBitmap(context, photo.uri, 360, 640)
        }
    }

    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = Color.White),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Column {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(9f / 14f)
                    .background(Color(0xFF111827))
                    .clickable { onApplyNow() }
            ) {
                thumb?.let { bmp ->
                    Image(
                        bitmap = bmp.asImageBitmap(),
                        contentDescription = photo.name,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
                Text(
                    text = "#${index + 1}",
                    color = Color.White,
                    fontSize = 11.sp,
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .padding(8.dp)
                        .background(Color.Black.copy(alpha = 0.55f), RoundedCornerShape(6.dp))
                        .padding(horizontal = 6.dp, vertical = 2.dp)
                )
            }

            Column(modifier = Modifier.padding(10.dp)) {
                Text(
                    text = photo.name,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Spacer(Modifier.height(6.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(onClick = onEdit, modifier = Modifier.size(36.dp)) {
                        Icon(Icons.Default.Tune, contentDescription = "Encuadrar o mejorar", modifier = Modifier.size(18.dp))
                    }
                    if (showManualOrder) {
                        IconButton(
                            onClick = { onMove(-1) },
                            enabled = index > 0,
                            modifier = Modifier.size(32.dp)
                        ) {
                            Icon(Icons.Default.ArrowUpward, contentDescription = "Subir", modifier = Modifier.size(16.dp))
                        }
                        IconButton(
                            onClick = { onMove(1) },
                            enabled = index < total - 1,
                            modifier = Modifier.size(32.dp)
                        ) {
                            Icon(Icons.Default.ArrowDownward, contentDescription = "Bajar", modifier = Modifier.size(16.dp))
                        }
                    }
                    IconButton(onClick = onDelete, modifier = Modifier.size(36.dp)) {
                        Icon(
                            Icons.Default.Delete,
                            contentDescription = "Borrar de carpeta",
                            tint = Color(0xFFDC2626),
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun PhotoStudioDialog(
    photo: FolderPhoto,
    onDismiss: () -> Unit,
    onSavedToFolder: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val savedCrop = remember(photo.name) { PocketRollPrefs.getCrop(context, photo.name) }

    var focusX by remember { mutableFloatStateOf(savedCrop.focusX) }
    var focusY by remember { mutableFloatStateOf(savedCrop.focusY) }
    var zoom by remember { mutableFloatStateOf(savedCrop.zoom) }
    var sourceBmp by remember { mutableStateOf<Bitmap?>(null) }
    var previewBmp by remember { mutableStateOf<Bitmap?>(null) }
    var processing by remember { mutableStateOf(false) }

    LaunchedEffect(photo.uri) {
        withContext(Dispatchers.IO) {
            sourceBmp = ImageTools.decodeSampledBitmap(context, photo.uri, 1080, 1920)
        }
    }

    LaunchedEffect(sourceBmp, focusX, focusY, zoom) {
        val src = sourceBmp ?: return@LaunchedEffect
        withContext(Dispatchers.Default) {
            previewBmp = ImageTools.renderCroppedBitmap(
                src,
                360,
                640,
                CropConfig(focusX, focusY, zoom)
            )
        }
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(22.dp),
            color = Color.White,
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier.padding(18.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Text(
                    text = photo.name,
                    fontWeight = FontWeight.Bold,
                    fontSize = 15.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Spacer(Modifier.height(12.dp))

                Box(
                    modifier = Modifier
                        .width(180.dp)
                        .aspectRatio(9f / 16f)
                        .clip(RoundedCornerShape(22.dp))
                        .border(3.dp, Color(0xFF111827), RoundedCornerShape(22.dp))
                        .background(Color.Black)
                        .pointerInput(Unit) {
                            detectDragGestures { change, dragAmount ->
                                change.consume()
                                focusX = (focusX - dragAmount.x / 350f).coerceIn(0f, 1f)
                                focusY = (focusY - dragAmount.y / 500f).coerceIn(0f, 1f)
                            }
                        }
                ) {
                    previewBmp?.let { bmp ->
                        Image(
                            bitmap = bmp.asImageBitmap(),
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                }

                Spacer(Modifier.height(10.dp))
                Text(
                    text = "Arrastra la foto para elegir qué parte se verá · Zoom ${"%.1f".format(zoom)}×",
                    fontSize = 11.sp,
                    color = Color(0xFF6B7280)
                )
                Slider(
                    value = zoom,
                    onValueChange = { zoom = it },
                    valueRange = 1f..2.5f
                )

                // 100% Free Enhance & Extend actions
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedButton(
                        enabled = !processing && sourceBmp != null,
                        onClick = {
                            val folderUri = PocketRollPrefs.getFolderUri(context) ?: return@OutlinedButton
                            processing = true
                            scope.launch(Dispatchers.IO) {
                                val full = ImageTools.decodeSampledBitmap(context, photo.uri, 1600, 1600)
                                if (full != null) {
                                    val enhanced = ImageTools.enhanceBitmapQuality(full)
                                    val base = photo.name.substringBeforeLast('.')
                                    ImageTools.saveBitmapToFolder(context, folderUri, "${base}_HD.jpg", enhanced)
                                    if (full != enhanced) full.recycle()
                                    enhanced.recycle()
                                }
                                withContext(Dispatchers.Main) {
                                    processing = false
                                    Toast.makeText(context, "Guardada versión HD en carpeta", Toast.LENGTH_SHORT).show()
                                    onSavedToFolder()
                                }
                            }
                        },
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 10.dp)
                    ) {
                        Icon(Icons.Default.AutoFixHigh, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Mejorar HD", fontSize = 12.sp)
                    }

                    OutlinedButton(
                        enabled = !processing && sourceBmp != null,
                        onClick = {
                            val folderUri = PocketRollPrefs.getFolderUri(context) ?: return@OutlinedButton
                            processing = true
                            scope.launch(Dispatchers.IO) {
                                val full = ImageTools.decodeSampledBitmap(context, photo.uri, 1440, 1440)
                                if (full != null) {
                                    val extended = ImageTools.extendBitmapToScreen(full)
                                    val base = photo.name.substringBeforeLast('.')
                                    ImageTools.saveBitmapToFolder(context, folderUri, "${base}_extendido.jpg", extended)
                                    full.recycle()
                                    extended.recycle()
                                }
                                withContext(Dispatchers.Main) {
                                    processing = false
                                    Toast.makeText(context, "Guardada extendida en carpeta", Toast.LENGTH_SHORT).show()
                                    onSavedToFolder()
                                }
                            }
                        },
                        modifier = Modifier.weight(1f),
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 10.dp)
                    ) {
                        Icon(Icons.Default.OpenInFull, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Extender", fontSize = 12.sp)
                    }
                }

                Spacer(Modifier.height(10.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    TextButton(
                        onClick = onDismiss,
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Cancelar")
                    }
                    Button(
                        enabled = !processing,
                        onClick = {
                            PocketRollPrefs.saveCrop(context, photo.name, CropConfig(focusX, focusY, zoom))
                            Toast.makeText(context, "Encuadre guardado", Toast.LENGTH_SHORT).show()
                            onSavedToFolder()
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Guardar encuadre")
                    }
                }
            }
        }
    }
}
