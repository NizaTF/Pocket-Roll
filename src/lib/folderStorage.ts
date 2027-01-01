import type {AppSettings, CropConfig} from '../types/wallpaper';
import {DEFAULT_CROP, DEFAULT_SETTINGS} from '../types/wallpaper';
import alpineDawnUrl from '../assets/images/wallpaper_alpine_dawn_1798807483044.jpg';
import architecturalConcreteUrl from '../assets/images/wallpaper_architectural_concrete_1798807482459.jpg';
import botanicalFernUrl from '../assets/images/wallpaper_botanical_fern_1798807481128.jpg';
import desertDunesUrl from '../assets/images/wallpaper_desert_dunes_1798807481501.jpg';
import coastalCliffsUrl from '../assets/images/wallpaper_coastal_cliffs_1798807484254.jpg';

const DB_NAME = 'carrusel-fondos-db';
const DB_VERSION = 1;
const STORE_META = 'meta';
const STORE_LOCAL_FILES = 'local_files';

export interface StoredLocalFile {
  name: string;
  blob: Blob;
  lastModified: number;
  mimeType: string;
}

export const SAMPLE_WALLPAPERS = [
  {
    name: 'amanecer_alpino.jpg',
    url: alpineDawnUrl,
  },
  {
    name: 'patio_arquitectura.jpg',
    url: architecturalConcreteUrl,
  },
  {
    name: 'helecho_rocio.jpg',
    url: botanicalFernUrl,
  },
  {
    name: 'dunas_doradas.jpg',
    url: desertDunesUrl,
  },
  {
    name: 'acantilados_costa.jpg',
    url: coastalCliffsUrl,
  },
];

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
      if (!db.objectStoreNames.contains(STORE_LOCAL_FILES)) {
        db.createObjectStore(STORE_LOCAL_FILES, {keyPath: 'name'});
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getMeta<T>(key: string, fallback: T): Promise<T> {
  try {
    const db = await openDB();
    return await new Promise<T>((resolve) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () => resolve(req.result !== undefined ? (req.result as T) : fallback);
      req.onerror = () => resolve(fallback);
    });
  } catch {
    return fallback;
  }
}

async function setMeta<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore quota or private-mode errors
  }
}

export async function loadSettings(): Promise<AppSettings> {
  const saved = await getMeta<Partial<AppSettings>>('settings', {});
  return {...DEFAULT_SETTINGS, ...saved};
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await setMeta('settings', settings);
}

export async function loadCropsMap(): Promise<Record<string, CropConfig>> {
  return getMeta<Record<string, CropConfig>>('crops', {});
}

export async function saveCropForFile(name: string, crop: CropConfig): Promise<void> {
  const current = await loadCropsMap();
  current[name] = crop;
  await setMeta('crops', current);
}

export async function removeCropForFile(name: string): Promise<void> {
  const current = await loadCropsMap();
  if (name in current) {
    delete current[name];
    await setMeta('crops', current);
  }
}

export async function loadManualOrder(): Promise<string[]> {
  return getMeta<string[]>('manualOrder', []);
}

export async function saveManualOrder(order: string[]): Promise<void> {
  await setMeta('manualOrder', order);
}

export async function loadFolderHandle(): Promise<FileSystemDirectoryHandle | null> {
  return getMeta<FileSystemDirectoryHandle | null>('folderHandle', null);
}

export async function saveFolderHandle(handle: FileSystemDirectoryHandle | null): Promise<void> {
  await setMeta('folderHandle', handle);
}

export async function loadHiddenSamples(): Promise<string[]> {
  return getMeta<string[]>('hiddenSamples', []);
}

export async function saveHiddenSamples(names: string[]): Promise<void> {
  await setMeta('hiddenSamples', names);
}

export async function getLocalFolderFiles(): Promise<StoredLocalFile[]> {
  try {
    const db = await openDB();
    return await new Promise<StoredLocalFile[]>((resolve) => {
      const tx = db.transaction(STORE_LOCAL_FILES, 'readonly');
      const req = tx.objectStore(STORE_LOCAL_FILES).getAll();
      req.onsuccess = () => resolve((req.result as StoredLocalFile[]) || []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function saveLocalFolderFiles(files: StoredLocalFile[], replaceAll: boolean): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_LOCAL_FILES, 'readwrite');
    const store = tx.objectStore(STORE_LOCAL_FILES);
    if (replaceAll) {
      store.clear();
    }
    for (const file of files) {
      store.put(file);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteLocalFolderFile(name: string): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_LOCAL_FILES, 'readwrite');
    tx.objectStore(STORE_LOCAL_FILES).delete(name);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearLocalFolderFiles(): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_LOCAL_FILES, 'readwrite');
    tx.objectStore(STORE_LOCAL_FILES).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function getImageDimensions(url: string): Promise<{width: number; height: number}> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({width: img.naturalWidth || 1080, height: img.naturalHeight || 1920});
    img.onerror = () => resolve({width: 1080, height: 1920});
    img.src = url;
  });
}

export function isImageFileName(name: string): boolean {
  return /\.(jpe?g|png|webp|avif|bmp)$/i.test(name);
}

export function getDefaultCropForDimensions(width: number, height: number, ratio: AppSettings['screenRatio']): CropConfig {
  return {
    ...DEFAULT_CROP,
    ratio,
    focusY: height > width ? 0.5 : 0.45,
  };
}
