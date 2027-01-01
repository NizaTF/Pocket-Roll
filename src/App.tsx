import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowDown,
  ArrowUp,
  FolderOpen,
  FolderSync,
  ImagePlus,
  Images,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Trash2,
} from 'lucide-react';
import type {
  AppSettings,
  CropConfig,
  FolderMode,
  OrderMode,
  WallpaperItem,
} from './types/wallpaper';
import {DEFAULT_SETTINGS} from './types/wallpaper';
import {
  clearLocalFolderFiles,
  deleteLocalFolderFile,
  getDefaultCropForDimensions,
  getImageDimensions,
  getLocalFolderFiles,
  isImageFileName,
  loadCropsMap,
  loadFolderHandle,
  loadHiddenSamples,
  loadManualOrder,
  loadSettings,
  SAMPLE_WALLPAPERS,
  saveCropForFile,
  saveFolderHandle,
  saveHiddenSamples,
  saveLocalFolderFiles,
  saveManualOrder,
  saveSettings,
} from './lib/folderStorage';
import {PhonePreview, getWallpaperImageStyle} from './components/PhonePreview';
import {CropAndEnhanceModal} from './components/CropAndEnhanceModal';
import {AndroidExportPanel} from './components/AndroidExportPanel';
import {PWAInstallButton} from './components/PWAInstallButton';
import pocketRollLogo from './assets/images/pocket_roll_logo_1798810253709.jpg';

type MobileTab = 'gallery' | 'preview' | 'android';

interface DirectoryHandleWithPermissions extends FileSystemDirectoryHandle {
  queryPermission?: (desc: {mode: 'read' | 'readwrite'}) => Promise<PermissionState>;
  requestPermission?: (desc: {mode: 'read' | 'readwrite'}) => Promise<PermissionState>;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '—';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [folderMode, setFolderMode] = useState<FolderMode>('sample');
  const [dirHandle, setDirHandle] = useState<DirectoryHandleWithPermissions | null>(null);
  const [pendingReconnectHandle, setPendingReconnectHandle] =
    useState<DirectoryHandleWithPermissions | null>(null);

  const [items, setItems] = useState<WallpaperItem[]>([]);
  const [manualOrder, setManualOrder] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<MobileTab>('gallery');
  const [editingItem, setEditingItem] = useState<WallpaperItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Carousel state
  const [currentIndex, setCurrentIndex] = useState(0);
  const [secondsRemaining, setSecondsRemaining] = useState(DEFAULT_SETTINGS.intervalSec);
  const [shuffleSeed, setShuffleSeed] = useState(1);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const objectUrlsRef = useRef<string[]>([]);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const addFilesInputRef = useRef<HTMLInputElement | null>(null);
  const lastSignatureRef = useRef<string>('');

  const revokeAllUrls = useCallback(() => {
    for (const url of objectUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    objectUrlsRef.current = [];
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.darkMode]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = {...prev, ...patch};
      void saveSettings(next);
      return next;
    });
  }, []);

  // Load sample collection
  const loadSampleCollection = useCallback(
    async (ratio: AppSettings['screenRatio']) => {
      revokeAllUrls();
      const [cropsMap, hidden, savedOrder] = await Promise.all([
        loadCropsMap(),
        loadHiddenSamples(),
        loadManualOrder(),
      ]);
      const visible = SAMPLE_WALLPAPERS.filter((s) => !hidden.includes(s.name));
      const loaded: WallpaperItem[] = await Promise.all(
        visible.map(async (sample, idx) => {
          const dims = await getImageDimensions(sample.url);
          const crop =
            cropsMap[sample.name] || getDefaultCropForDimensions(dims.width, dims.height, ratio);
          const orderPos = savedOrder.indexOf(sample.name);
          return {
            id: `sample-${sample.name}`,
            name: sample.name,
            url: sample.url,
            width: dims.width,
            height: dims.height,
            sizeBytes: 0,
            lastModified: Date.now() - idx * 60000,
            mimeType: 'image/jpeg',
            isSample: true,
            crop,
            manualOrder: orderPos >= 0 ? orderPos : idx,
          };
        }),
      );
      lastSignatureRef.current = loaded.map((i) => i.name).join('|');
      setItems(loaded);
      setFolderMode('sample');
      setLoading(false);
    },
    [revokeAllUrls],
  );

  // Load IndexedDB local folder collection
  const loadLocalFolderCollection = useCallback(
    async (ratio: AppSettings['screenRatio'], forceUpdate = false) => {
      const [files, cropsMap, savedOrder] = await Promise.all([
        getLocalFolderFiles(),
        loadCropsMap(),
        loadManualOrder(),
      ]);
      if (files.length === 0) {
        return false;
      }

      const signature = files.map((f) => `${f.name}:${f.lastModified}:${f.blob.size}`).join('|');
      if (!forceUpdate && signature === lastSignatureRef.current) {
        return true;
      }

      revokeAllUrls();
      const nextUrls: string[] = [];
      const loaded: WallpaperItem[] = await Promise.all(
        files.map(async (f, idx) => {
          const url = URL.createObjectURL(f.blob);
          nextUrls.push(url);
          const dims = await getImageDimensions(url);
          const crop = cropsMap[f.name] || getDefaultCropForDimensions(dims.width, dims.height, ratio);
          const orderPos = savedOrder.indexOf(f.name);
          return {
            id: `local-${f.name}`,
            name: f.name,
            url,
            width: dims.width,
            height: dims.height,
            sizeBytes: f.blob.size,
            lastModified: f.lastModified,
            mimeType: f.mimeType,
            crop,
            manualOrder: orderPos >= 0 ? orderPos : idx,
          };
        }),
      );

      objectUrlsRef.current = nextUrls;
      lastSignatureRef.current = signature;
      setItems(loaded);
      setFolderMode('local-folder');
      setLoading(false);
      return true;
    },
    [revokeAllUrls],
  );

  // Sync from real FileSystemDirectoryHandle
  const syncDirectoryHandle = useCallback(
    async (
      handle: DirectoryHandleWithPermissions,
      ratio: AppSettings['screenRatio'],
      force = false,
    ) => {
      try {
        const fileEntries: File[] = [];
        for await (const [name, entry] of handle.entries()) {
          if (entry.kind === 'file' && isImageFileName(name)) {
            const fileHandle = entry as FileSystemFileHandle;
            const file = await fileHandle.getFile();
            fileEntries.push(file);
          }
        }

        const signature = fileEntries
          .map((f) => `${f.name}:${f.lastModified}:${f.size}`)
          .sort()
          .join('|');

        if (!force && signature === lastSignatureRef.current) {
          return;
        }

        const [cropsMap, savedOrder] = await Promise.all([loadCropsMap(), loadManualOrder()]);
        revokeAllUrls();
        const nextUrls: string[] = [];

        const loaded: WallpaperItem[] = await Promise.all(
          fileEntries.map(async (file, idx) => {
            const url = URL.createObjectURL(file);
            nextUrls.push(url);
            const dims = await getImageDimensions(url);
            const crop =
              cropsMap[file.name] || getDefaultCropForDimensions(dims.width, dims.height, ratio);
            const orderPos = savedOrder.indexOf(file.name);
            return {
              id: `fs-${file.name}`,
              name: file.name,
              url,
              width: dims.width,
              height: dims.height,
              sizeBytes: file.size,
              lastModified: file.lastModified,
              mimeType: file.type || 'image/jpeg',
              crop,
              manualOrder: orderPos >= 0 ? orderPos : idx,
            };
          }),
        );

        objectUrlsRef.current = nextUrls;
        lastSignatureRef.current = signature;
        setItems(loaded);
        setFolderMode('fs-handle');
        setLoading(false);
      } catch (err) {
        console.warn('Error syncing directory:', err);
      }
    },
    [revokeAllUrls],
  );

  // Initial boot
  useEffect(() => {
    let mounted = true;
    (async () => {
      const [loadedSettings, savedHandle, savedOrder] = await Promise.all([
        loadSettings(),
        loadFolderHandle(),
        loadManualOrder(),
      ]);
      if (!mounted) return;
      setSettings(loadedSettings);
      setSecondsRemaining(loadedSettings.intervalSec);
      setManualOrder(savedOrder);

      if (savedHandle) {
        const permHandle = savedHandle as DirectoryHandleWithPermissions;
        try {
          const state = permHandle.queryPermission
            ? await permHandle.queryPermission({mode: 'readwrite'})
            : 'prompt';
          if (state === 'granted') {
            setDirHandle(permHandle);
            await syncDirectoryHandle(permHandle, loadedSettings.screenRatio, true);
            return;
          } else {
            setPendingReconnectHandle(permHandle);
          }
        } catch {
          // Handle may be invalid in current origin
        }
      }

      const hasLocal = await loadLocalFolderCollection(loadedSettings.screenRatio, true);
      if (!hasLocal && mounted) {
        await loadSampleCollection(loadedSettings.screenRatio);
      }
    })();

    return () => {
      mounted = false;
      revokeAllUrls();
    };
  }, [loadLocalFolderCollection, loadSampleCollection, revokeAllUrls, syncDirectoryHandle]);

  // Auto-sync watcher when folder is connected (polls every 3s + on focus)
  useEffect(() => {
    if (folderMode !== 'fs-handle' || !dirHandle) return;

    const runSync = () => {
      void syncDirectoryHandle(dirHandle, settings.screenRatio, false);
    };

    const intervalId = window.setInterval(runSync, 3000);
    window.addEventListener('focus', runSync);
    document.addEventListener('visibilitychange', runSync);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', runSync);
      document.removeEventListener('visibilitychange', runSync);
    };
  }, [dirHandle, folderMode, settings.screenRatio, syncDirectoryHandle]);

  // Ordered items for display and carousel playback
  const orderedItems = useMemo(() => {
    const copy = [...items];
    switch (settings.orderMode) {
      case 'recent':
        return copy.sort((a, b) => b.lastModified - a.lastModified);
      case 'manual':
        return copy.sort((a, b) => {
          const ia = manualOrder.indexOf(a.name);
          const ib = manualOrder.indexOf(b.name);
          if (ia >= 0 && ib >= 0) return ia - ib;
          if (ia >= 0) return -1;
          if (ib >= 0) return 1;
          return a.manualOrder - b.manualOrder;
        });
      case 'shuffle': {
        // Deterministic Fisher-Yates per shuffleSeed
        let seed = shuffleSeed;
        for (let i = copy.length - 1; i > 0; i--) {
          seed = (seed * 9301 + 49297) % 233280;
          const j = Math.floor((seed / 233280) * (i + 1));
          const tmp = copy[i];
          copy[i] = copy[j];
          copy[j] = tmp;
        }
        return copy;
      }
      case 'sequential':
      default:
        return copy.sort((a, b) => a.name.localeCompare(b.name, 'es', {numeric: true}));
    }
  }, [items, manualOrder, settings.orderMode, shuffleSeed]);

  // Clamp currentIndex safely
  useEffect(() => {
    if (orderedItems.length === 0) {
      setCurrentIndex(0);
    } else if (currentIndex >= orderedItems.length) {
      setCurrentIndex(0);
    }
  }, [currentIndex, orderedItems.length]);

  // Carousel countdown timer (skip auto timer when intervalSec === 0 "double-tap" mode)
  useEffect(() => {
    setSecondsRemaining(settings.intervalSec);
  }, [settings.intervalSec]);

  useEffect(() => {
    if (!settings.autoPlay || settings.intervalSec === 0 || orderedItems.length < 2) return;
    const id = window.setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          setCurrentIndex((idx) => (idx + 1) % orderedItems.length);
          return settings.intervalSec;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [orderedItems.length, settings.autoPlay, settings.intervalSec]);

  const globalTapRef = useRef<number>(0);
  const globalTriggerRef = useRef<number>(0);

  const advanceWallpaperOnDoubleTap = useCallback(() => {
    if (orderedItems.length < 2) return;
    const nowMs = Date.now();
    if (nowMs - globalTriggerRef.current < 350) return;
    globalTriggerRef.current = nowMs;
    setCurrentIndex((idx) => (idx + 1) % orderedItems.length);
    setSecondsRemaining(settings.intervalSec);
  }, [orderedItems.length, settings.intervalSec]);

  const handleGlobalDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input, select, a, [role="dialog"]')) return;
    advanceWallpaperOnDoubleTap();
  };

  const handleGlobalTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input, select, a, [role="dialog"]')) return;
    const nowMs = Date.now();
    if (nowMs - globalTapRef.current < 320) {
      globalTapRef.current = 0;
      advanceWallpaperOnDoubleTap();
    } else {
      globalTapRef.current = nowMs;
    }
  };

  const currentWallpaper = orderedItems[currentIndex] || null;

  const showToast = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((curr) => (curr === msg ? null : curr));
    }, 3500);
  };

  // Pick a real device folder (File System Access API with seamless webkitdirectory fallback)
  const handlePickFolder = async () => {
    const win = window as unknown as {
      showDirectoryPicker?: (opts?: {mode?: 'read' | 'readwrite'}) => Promise<DirectoryHandleWithPermissions>;
    };

    if (typeof win.showDirectoryPicker === 'function') {
      try {
        const handle = await win.showDirectoryPicker({mode: 'readwrite'});
        await saveFolderHandle(handle);
        setDirHandle(handle);
        setPendingReconnectHandle(null);
        updateSettings({folderName: handle.name});
        setLoading(true);
        await syncDirectoryHandle(handle, settings.screenRatio, true);
        showToast(`Carpeta "${handle.name}" conectada con sincronización automática.`);
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        // SecurityError in iframe or unsupported -> fall back to webkitdirectory input
      }
    }
    folderInputRef.current?.click();
  };

  const handleReconnectPendingFolder = async () => {
    if (!pendingReconnectHandle) return;
    try {
      const state = pendingReconnectHandle.requestPermission
        ? await pendingReconnectHandle.requestPermission({mode: 'readwrite'})
        : 'granted';
      if (state === 'granted') {
        setDirHandle(pendingReconnectHandle);
        setPendingReconnectHandle(null);
        updateSettings({folderName: pendingReconnectHandle.name});
        await syncDirectoryHandle(pendingReconnectHandle, settings.screenRatio, true);
        showToast(`Carpeta "${pendingReconnectHandle.name}" reconectada.`);
      }
    } catch {
      setPendingReconnectHandle(null);
    }
  };

  // Fallback folder input handler
  const handleFallbackFolderInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []).filter((f) => isImageFileName(f.name));
    e.target.value = '';
    if (fileList.length === 0) {
      showToast('No se encontraron imágenes en esa carpeta.');
      return;
    }

    const firstRel = (fileList[0] as File & {webkitRelativePath?: string}).webkitRelativePath || '';
    const derivedName = firstRel.includes('/') ? firstRel.split('/')[0] : 'Mi carpeta';

    setLoading(true);
    await saveFolderHandle(null);
    setDirHandle(null);
    setPendingReconnectHandle(null);
    await saveLocalFolderFiles(
      fileList.map((f) => ({
        name: f.name,
        blob: f,
        lastModified: f.lastModified,
        mimeType: f.type || 'image/jpeg',
      })),
      true,
    );
    updateSettings({folderName: derivedName});
    await loadLocalFolderCollection(settings.screenRatio, true);
    showToast(`${fileList.length} fondos cargados desde "${derivedName}".`);
  };

  // Add extra photos into the current folder (auto-syncs!)
  const handleAddMorePhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((f) => isImageFileName(f.name));
    e.target.value = '';
    if (files.length === 0) return;

    if (folderMode === 'fs-handle' && dirHandle) {
      for (const file of files) {
        const fh = await dirHandle.getFileHandle(file.name, {create: true});
        const writable = await fh.createWritable();
        await writable.write(file);
        await writable.close();
      }
      await syncDirectoryHandle(dirHandle, settings.screenRatio, true);
      showToast(`${files.length} foto(s) añadidas a "${dirHandle.name}".`);
      return;
    }

    // If still in sample mode, switch seamlessly to local-folder
    await saveLocalFolderFiles(
      files.map((f) => ({
        name: f.name,
        blob: f,
        lastModified: f.lastModified,
        mimeType: f.type || 'image/jpeg',
      })),
      folderMode === 'sample',
    );
    if (folderMode === 'sample') {
      updateSettings({folderName: 'Mis fondos'});
    }
    await loadLocalFolderCollection(settings.screenRatio, true);
    showToast(`${files.length} foto(s) añadidas a la carpeta.`);
  };

  // Manual sync button
  const handleManualSync = async () => {
    setSyncing(true);
    try {
      if (folderMode === 'fs-handle' && dirHandle) {
        await syncDirectoryHandle(dirHandle, settings.screenRatio, true);
      } else if (folderMode === 'local-folder') {
        await loadLocalFolderCollection(settings.screenRatio, true);
      } else {
        await loadSampleCollection(settings.screenRatio);
      }
      showToast('Carpeta actualizada.');
    } finally {
      setSyncing(false);
    }
  };

  // Delete wallpaper from folder!
  const handleDeleteFromFolder = async (item: WallpaperItem) => {
    setConfirmDeleteId(null);

    if (folderMode === 'fs-handle' && dirHandle) {
      try {
        await dirHandle.removeEntry(item.name);
        await syncDirectoryHandle(dirHandle, settings.screenRatio, true);
        showToast(`"${item.name}" eliminado de tu carpeta.`);
      } catch (err) {
        showToast(
          err instanceof Error
            ? `No se pudo borrar: ${err.message}`
            : 'Se requiere permiso de escritura en la carpeta.',
        );
      }
      return;
    }

    if (folderMode === 'local-folder') {
      await deleteLocalFolderFile(item.name);
      const remaining = await getLocalFolderFiles();
      if (remaining.length === 0) {
        await clearLocalFolderFiles();
        updateSettings({folderName: 'Colección de ejemplo'});
        await loadSampleCollection(settings.screenRatio);
      } else {
        await loadLocalFolderCollection(settings.screenRatio, true);
      }
      showToast(`"${item.name}" eliminado de la carpeta.`);
      return;
    }

    // Sample mode
    const hidden = await loadHiddenSamples();
    if (!hidden.includes(item.name)) {
      await saveHiddenSamples([...hidden, item.name]);
    }
    await loadSampleCollection(settings.screenRatio);
    showToast(`"${item.name}" quitado de la colección.`);
  };

  const handleRestoreSamples = async () => {
    await saveHiddenSamples([]);
    await clearLocalFolderFiles();
    await saveFolderHandle(null);
    setDirHandle(null);
    updateSettings({folderName: 'Colección de ejemplo'});
    await loadSampleCollection(settings.screenRatio);
    showToast('Ejemplos restaurados.');
  };

  // Save custom crop for an image
  const handleSaveCrop = async (itemId: string, fileName: string, crop: CropConfig) => {
    await saveCropForFile(fileName, crop);
    setItems((prev) => prev.map((it) => (it.id === itemId ? {...it, crop} : it)));
    updateSettings({screenRatio: crop.ratio});
    showToast(`Encuadre guardado para ${fileName}.`);
  };

  // Save enhanced or extended image directly into the folder
  const handleSaveNewImageToFolder = async (
    suggestedName: string,
    blob: Blob,
    targetCrop?: CropConfig,
  ) => {
    if (targetCrop) {
      await saveCropForFile(suggestedName, targetCrop);
    }

    if (folderMode === 'fs-handle' && dirHandle) {
      const fh = await dirHandle.getFileHandle(suggestedName, {create: true});
      const writable = await fh.createWritable();
      await writable.write(blob);
      await writable.close();
      await syncDirectoryHandle(dirHandle, settings.screenRatio, true);
      return;
    }

    await saveLocalFolderFiles(
      [
        {
          name: suggestedName,
          blob,
          lastModified: Date.now(),
          mimeType: 'image/jpeg',
        },
      ],
      folderMode === 'sample',
    );
    if (folderMode === 'sample') {
      updateSettings({folderName: 'Mis fondos'});
    }
    await loadLocalFolderCollection(settings.screenRatio, true);
  };

  // Manual reorder arrows
  const moveManualOrder = async (itemName: string, direction: -1 | 1) => {
    const names = orderedItems.map((i) => i.name);
    const idx = names.indexOf(itemName);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= names.length) return;
    const next = [...names];
    const tmp = next[idx];
    next[idx] = next[targetIdx];
    next[targetIdx] = tmp;
    setManualOrder(next);
    await saveManualOrder(next);
    if (settings.orderMode !== 'manual') {
      updateSettings({orderMode: 'manual'});
    }
  };

  const handleOrderModeChange = (mode: OrderMode) => {
    if (mode === 'shuffle') {
      setShuffleSeed((s) => s + 1);
    }
    updateSettings({orderMode: mode});
    setCurrentIndex(0);
    setSecondsRemaining(settings.intervalSec);
  };

  return (
    <div
      onDoubleClick={handleGlobalDoubleClick}
      onTouchEnd={handleGlobalTouchEnd}
      className="min-h-screen flex flex-col bg-[#F6F7F9] text-neutral-900 dark:bg-[#0D0F12] dark:text-neutral-100"
    >
      {/* Hidden native inputs for fallback folder & multi-photo import */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        accept="image/*"
        onChange={handleFallbackFolderInput}
        className="hidden"
        {...({webkitdirectory: '', directory: ''} as Record<string, string>)}
      />
      <input
        ref={addFilesInputRef}
        type="file"
        multiple
        accept="image/*"
        onChange={handleAddMorePhotos}
        className="hidden"
      />

      {/* Top Bar: 3-Zone Contract */}
      <header className="sticky top-0 z-30 h-[56px] bg-white/90 dark:bg-[#161A20]/90 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 px-4 md:px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Brand Lockup */}
        <div className="flex items-center gap-2.5 shrink-0">
          <img
            src={pocketRollLogo}
            alt="Pocket Roll"
            className="h-8 w-8 rounded-lg object-cover shrink-0"
          />
          <span className="text-lg font-bold tracking-tight font-display text-neutral-900 dark:text-white whitespace-nowrap shrink-0">
            Pocket Roll
          </span>
        </div>

        {/* Zone 2: Desktop Single-Line Navigation Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('gallery')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeTab === 'gallery'
                ? 'text-blue-600 dark:text-blue-400 border-b-2 border-blue-600 dark:border-blue-400'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
            }`}
          >
            Galería
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('preview')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeTab === 'preview'
                ? 'text-blue-600 dark:text-blue-400 border-b-2 border-blue-600 dark:border-blue-400'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
            }`}
          >
            Vista móvil
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('android')}
            className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors ${
              activeTab === 'android'
                ? 'text-blue-600 dark:text-blue-400 border-b-2 border-blue-600 dark:border-blue-400'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
            }`}
          >
            Android
          </button>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={handlePickFolder}
            className="min-h-[40px] px-4 rounded-xl bg-blue-600 text-white text-xs sm:text-sm font-medium hover:bg-blue-700 flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <FolderOpen className="w-4 h-4" />
            <span>Añadir carpeta</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 md:px-6 pt-5 pb-24 md:pb-10">
        {!isOnline && (
          <div className="mb-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161A20] px-4 py-2.5 text-xs font-medium text-neutral-700 dark:text-neutral-300">
            Modo sin conexión activo · Todos tus fondos, encuadres y mejoras funcionan localmente.
          </div>
        )}

        {/* Pending Reconnect Folder Banner */}
        {pendingReconnectHandle && (
          <div className="mb-5 rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-sm text-blue-950 dark:text-blue-100">
              Tu carpeta anterior <span className="font-semibold">{pendingReconnectHandle.name}</span> está lista para reconectarse.
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleReconnectPendingFolder}
                className="min-h-[40px] px-4 rounded-xl bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 whitespace-nowrap"
              >
                Reconectar ahora
              </button>
              <button
                type="button"
                onClick={() => setPendingReconnectHandle(null)}
                className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-neutral-600 dark:text-neutral-300"
              >
                Omitir
              </button>
            </div>
          </div>
        )}

        {/* Toast Feedback */}
        {feedback && (
          <div
            role="status"
            className="mb-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161A20] px-4 py-2.5 text-xs font-medium text-neutral-800 dark:text-neutral-200 shadow-sm"
          >
            {feedback}
          </div>
        )}

        {activeTab === 'android' ? (
          <AndroidExportPanel />
        ) : activeTab === 'preview' ? (
          <div className="max-w-md mx-auto py-2 space-y-4">
            <div className="md:hidden flex items-center justify-between gap-3 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161A20] px-4 py-3">
              <span className="text-xs text-neutral-600 dark:text-neutral-300">
                Toca 2 veces la pantalla para cambiar
              </span>
              <PWAInstallButton compact />
            </div>
            <PhonePreview
              wallpaper={currentWallpaper}
              totalCount={orderedItems.length}
              currentIndex={currentIndex}
              settings={settings}
              secondsRemaining={secondsRemaining}
              onPrev={() => {
                setCurrentIndex((i) => (i - 1 + orderedItems.length) % Math.max(1, orderedItems.length));
                setSecondsRemaining(settings.intervalSec);
              }}
              onNext={() => {
                setCurrentIndex((i) => (i + 1) % Math.max(1, orderedItems.length));
                setSecondsRemaining(settings.intervalSec);
              }}
              onTogglePlay={() => updateSettings({autoPlay: !settings.autoPlay})}
              onToggleClock={() => updateSettings({showLockClock: !settings.showLockClock})}
              onEditCurrent={() => currentWallpaper && setEditingItem(currentWallpaper)}
            />
          </div>
        ) : (
          /* Desktop 2-Column Workspace / Mobile Gallery Flow */
          <div className="flex flex-col lg:flex-row gap-8 items-start">
            {/* Left Main Workspace */}
            <div className="flex-1 w-full min-w-0 space-y-5">
              {/* Folder & Controls Header */}
              <section className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161A20] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h1 className="text-xl sm:text-2xl font-semibold font-display text-neutral-900 dark:text-white truncate">
                      {settings.folderName}
                    </h1>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                      <span className="font-mono-tabular">{orderedItems.length} fondos</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {folderMode === 'fs-handle'
                          ? 'Sincronización automática activa'
                          : folderMode === 'local-folder'
                            ? 'Carpeta guardada en el dispositivo'
                            : 'Colección de prueba'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="md:hidden">
                      <PWAInstallButton compact />
                    </div>

                    <button
                      type="button"
                      onClick={() => addFilesInputRef.current?.click()}
                      className="min-h-[40px] px-3 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <ImagePlus className="w-4 h-4" />
                      <span>Añadir fotos</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleManualSync}
                      aria-label="Sincronizar carpeta"
                      className="min-h-[40px] min-w-[40px] rounded-xl border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 flex items-center justify-center"
                    >
                      <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                    </button>

                    <button
                      type="button"
                      onClick={() => updateSettings({darkMode: !settings.darkMode})}
                      aria-label={settings.darkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
                      className="min-h-[40px] min-w-[40px] rounded-xl border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 flex items-center justify-center"
                    >
                      {settings.darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Order & Interval Bar */}
                <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  {/* Order Mode Segmented Control */}
                  <div className="flex items-center gap-1 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-900 overflow-x-auto">
                    {(
                      [
                        {id: 'sequential', label: 'En orden'},
                        {id: 'shuffle', label: 'Aleatorio'},
                        {id: 'recent', label: 'Recientes'},
                        {id: 'manual', label: 'Manual'},
                      ] as {id: OrderMode; label: string}[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleOrderModeChange(opt.id)}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          settings.orderMode === opt.id
                            ? 'bg-white dark:bg-[#1E232B] text-neutral-900 dark:text-white shadow-sm'
                            : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {/* Interval Selector */}
                  <div className="flex items-center gap-2 shrink-0">
                    <label
                      htmlFor="interval-select"
                      className="text-xs text-neutral-500 dark:text-neutral-400 whitespace-nowrap"
                    >
                      Cambiar cada:
                    </label>
                    <select
                      id="interval-select"
                      value={settings.intervalSec}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        updateSettings({intervalSec: val, autoPlay: val > 0});
                      }}
                      className="min-h-[38px] px-3 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#1E232B] text-xs font-medium text-neutral-900 dark:text-neutral-100"
                    >
                      <option value={0}>Al pulsar 2 veces</option>
                      <option value={5}>5 seg (Demo)</option>
                      <option value={15}>15 seg</option>
                      <option value={60}>1 min</option>
                      <option value={900}>15 min</option>
                      <option value={3600}>1 hora</option>
                      <option value={86400}>24 horas</option>
                    </select>
                  </div>
                </div>
              </section>

              {/* Mobile Compact Live Strip (visible only below lg so phone preview is 1 tap away) */}
              {currentWallpaper && (
                <section className="lg:hidden rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161A20] p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-14 w-9 rounded-lg overflow-hidden bg-neutral-900 shrink-0">
                      <img
                        src={currentWallpaper.url}
                        alt={currentWallpaper.name}
                        referrerPolicy="no-referrer"
                        style={getWallpaperImageStyle(currentWallpaper)}
                        className="h-full w-full"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-neutral-900 dark:text-white truncate">
                        Activo ahora · {currentWallpaper.name}
                      </div>
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-tabular">
                        {currentIndex + 1}/{orderedItems.length} ·{' '}
                        {settings.intervalSec === 0
                          ? 'Pulsa 2 veces para cambiar'
                          : `Próximo en ${secondsRemaining}s`}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('preview')}
                    className="min-h-[40px] px-3 rounded-xl bg-blue-600 text-white text-xs font-medium whitespace-nowrap shrink-0"
                  >
                    Ver móvil
                  </button>
                </section>
              )}

              {/* Wallpapers Grid */}
              {loading ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="aspect-[9/16] rounded-2xl bg-neutral-200 dark:bg-neutral-800 animate-pulse"
                    />
                  ))}
                </div>
              ) : orderedItems.length === 0 ? (
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161A20] p-10 text-center space-y-3">
                  <FolderSync className="w-8 h-8 text-neutral-400 mx-auto" />
                  <h2 className="text-base font-semibold text-neutral-900 dark:text-white">
                    Esta carpeta está vacía
                  </h2>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-sm mx-auto">
                    Añade fotos nuevas a la carpeta o selecciona otra carpeta para empezar tu carrusel.
                  </p>
                  <div className="pt-2 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => addFilesInputRef.current?.click()}
                      className="min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-xs font-medium"
                    >
                      Añadir fotos
                    </button>
                    <button
                      type="button"
                      onClick={handleRestoreSamples}
                      className="min-h-[44px] px-4 rounded-xl border border-neutral-200 dark:border-neutral-800 text-xs font-medium text-neutral-700 dark:text-neutral-300"
                    >
                      Cargar ejemplos
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {orderedItems.map((item, idx) => {
                    const isActive = idx === currentIndex;
                    const isConfirmingDelete = confirmDeleteId === item.id;
                    return (
                      <article
                        key={item.id}
                        className={`group rounded-2xl border bg-white dark:bg-[#161A20] overflow-hidden transition-colors ${
                          isActive
                            ? 'border-blue-600 ring-1 ring-blue-600/30'
                            : 'border-neutral-200 dark:border-neutral-800'
                        }`}
                      >
                        {/* Cropped Preview Thumbnail */}
                        <div
                          onClick={() => {
                            setCurrentIndex(idx);
                            setSecondsRemaining(settings.intervalSec);
                          }}
                          className="relative aspect-[9/16] bg-neutral-900 overflow-hidden cursor-pointer"
                        >
                          <img
                            src={item.url}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            style={getWallpaperImageStyle(item)}
                            className="h-full w-full transition-transform duration-300"
                          />
                          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/65 to-transparent" />
                          <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[11px] text-white/95 font-mono-tabular">
                            <span>#{idx + 1}</span>
                            <span>{item.crop.ratio}</span>
                          </div>
                        </div>

                        {/* Card Footer */}
                        <div className="p-3 space-y-2.5">
                          <div>
                            <h3 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                              {item.name}
                            </h3>
                            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-tabular truncate">
                              {item.width}×{item.height}
                              {item.sizeBytes > 0 ? ` · ${formatBytes(item.sizeBytes)}` : ''}
                            </p>
                          </div>

                          {isConfirmingDelete ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDeleteFromFolder(item)}
                                className="flex-1 min-h-[38px] px-2 rounded-lg bg-red-600 text-white text-[11px] font-medium hover:bg-red-700 whitespace-nowrap"
                              >
                                Borrar de carpeta
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[38px] px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-[11px] font-medium text-neutral-700 dark:text-neutral-300"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-1">
                              <button
                                type="button"
                                onClick={() => setEditingItem(item)}
                                className="flex-1 min-h-[38px] px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 flex items-center justify-center gap-1.5 whitespace-nowrap"
                              >
                                <SlidersHorizontal className="w-3.5 h-3.5" />
                                <span>Editar</span>
                              </button>

                              {settings.orderMode === 'manual' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => moveManualOrder(item.name, -1)}
                                    disabled={idx === 0}
                                    aria-label="Subir en el orden"
                                    className="min-h-[38px] min-w-[34px] rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 disabled:opacity-30 flex items-center justify-center"
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => moveManualOrder(item.name, 1)}
                                    disabled={idx === orderedItems.length - 1}
                                    aria-label="Bajar en el orden"
                                    className="min-h-[38px] min-w-[34px] rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 disabled:opacity-30 flex items-center justify-center"
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(item.id)}
                                aria-label={`Borrar ${item.name} de la carpeta`}
                                className="min-h-[38px] min-w-[38px] rounded-lg text-neutral-500 hover:text-red-600 dark:text-neutral-400 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Sticky Live Android Preview (Desktop) */}
            <aside className="hidden lg:block w-[330px] shrink-0 sticky top-[80px] rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161A20] p-5">
              <PhonePreview
                wallpaper={currentWallpaper}
                totalCount={orderedItems.length}
                currentIndex={currentIndex}
                settings={settings}
                secondsRemaining={secondsRemaining}
                onPrev={() => {
                  setCurrentIndex(
                    (i) => (i - 1 + orderedItems.length) % Math.max(1, orderedItems.length),
                  );
                  setSecondsRemaining(settings.intervalSec);
                }}
                onNext={() => {
                  setCurrentIndex((i) => (i + 1) % Math.max(1, orderedItems.length));
                  setSecondsRemaining(settings.intervalSec);
                }}
                onTogglePlay={() => updateSettings({autoPlay: !settings.autoPlay})}
                onToggleClock={() => updateSettings({showLockClock: !settings.showLockClock})}
                onEditCurrent={() => currentWallpaper && setEditingItem(currentWallpaper)}
              />
            </aside>
          </div>
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Navegación principal"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#161A20]/95 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-800 grid grid-cols-3 h-[60px] pb-safe"
      >
        <button
          type="button"
          onClick={() => setActiveTab('gallery')}
          className={`flex flex-col items-center justify-center gap-0.5 ${
            activeTab === 'gallery'
              ? 'text-blue-600 dark:text-blue-400'
              : 'text-neutral-500 dark:text-neutral-400'
          }`}
        >
          <Images className="w-5 h-5" />
          <span className="text-[11px] font-medium">Galería</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('preview')}
          className={`flex flex-col items-center justify-center gap-0.5 ${
            activeTab === 'preview'
              ? 'text-blue-600 dark:text-blue-400'
              : 'text-neutral-500 dark:text-neutral-400'
          }`}
        >
          <Smartphone className="w-5 h-5" />
          <span className="text-[11px] font-medium">Vista móvil</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('android')}
          className={`flex flex-col items-center justify-center gap-0.5 ${
            activeTab === 'android'
              ? 'text-blue-600 dark:text-blue-400'
              : 'text-neutral-500 dark:text-neutral-400'
          }`}
        >
          <FolderSync className="w-5 h-5" />
          <span className="text-[11px] font-medium">Android</span>
        </button>
      </nav>

      {/* Crop, Enhance & Extend Studio Modal */}
      {editingItem && (
        <CropAndEnhanceModal
          item={editingItem}
          defaultRatio={settings.screenRatio}
          canSaveToFolder={true}
          onClose={() => setEditingItem(null)}
          onSaveCrop={handleSaveCrop}
          onSaveNewImageToFolder={handleSaveNewImageToFolder}
        />
      )}
    </div>
  );
}
