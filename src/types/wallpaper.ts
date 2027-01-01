export type OrderMode = 'sequential' | 'shuffle' | 'recent' | 'manual';

export type ScreenRatio = '9:16' | '9:19.5' | '9:20';

export type FolderMode = 'fs-handle' | 'local-folder' | 'sample';

export interface CropConfig {
  focusX: number; // 0 to 1
  focusY: number; // 0 to 1
  zoom: number; // 1 to 3
  ratio: ScreenRatio;
}

export interface WallpaperItem {
  id: string;
  name: string;
  url: string;
  width: number;
  height: number;
  sizeBytes: number;
  lastModified: number;
  mimeType: string;
  isSample?: boolean;
  crop: CropConfig;
  manualOrder: number;
}

export interface AppSettings {
  orderMode: OrderMode;
  intervalSec: number;
  screenRatio: ScreenRatio;
  darkMode: boolean;
  folderName: string;
  autoPlay: boolean;
  showLockClock: boolean;
}

export const DEFAULT_CROP: CropConfig = {
  focusX: 0.5,
  focusY: 0.5,
  zoom: 1,
  ratio: '9:16',
};

export const DEFAULT_SETTINGS: AppSettings = {
  orderMode: 'sequential',
  intervalSec: 15,
  screenRatio: '9:16',
  darkMode: false,
  folderName: 'Colección de ejemplo',
  autoPlay: true,
  showLockClock: true,
};
