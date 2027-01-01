import React, {useEffect, useMemo, useState} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize2,
  Pause,
  Play,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {AppSettings, WallpaperItem} from '../types/wallpaper';
import {loadImageElement, renderCroppedWallpaper} from '../lib/imageProcessor';

interface PhonePreviewProps {
  wallpaper: WallpaperItem | null;
  totalCount: number;
  currentIndex: number;
  settings: AppSettings;
  secondsRemaining: number;
  onPrev: () => void;
  onNext: () => void;
  onTogglePlay: () => void;
  onToggleClock: () => void;
  onEditCurrent: () => void;
}

export function getWallpaperImageStyle(item: WallpaperItem): React.CSSProperties {
  const zoom = item.crop.zoom || 1;
  const xPct = Math.round(item.crop.focusX * 100);
  const yPct = Math.round(item.crop.focusY * 100);
  return {
    objectFit: 'cover',
    objectPosition: `${xPct}% ${yPct}%`,
    transform: `scale(${zoom})`,
    transformOrigin: `${xPct}% ${yPct}%`,
  };
}

export const PhonePreview: React.FC<PhonePreviewProps> = ({
  wallpaper,
  totalCount,
  currentIndex,
  settings,
  secondsRemaining,
  onPrev,
  onNext,
  onTogglePlay,
  onToggleClock,
  onEditCurrent,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [layers, setLayers] = useState<[WallpaperItem | null, WallpaperItem | null]>([
    wallpaper,
    null,
  ]);
  const [activeLayer, setActiveLayer] = useState<0 | 1>(0);
  const lastTapRef = React.useRef<number>(0);
  const lastTriggerRef = React.useRef<number>(0);

  useEffect(() => {
    if (!wallpaper) {
      setLayers([null, null]);
      return;
    }
    setLayers((prev) => {
      const curr = prev[activeLayer];
      if (curr && curr.id === wallpaper.id && curr.url === wallpaper.url) {
        const next: [WallpaperItem | null, WallpaperItem | null] = [...prev] as [
          WallpaperItem | null,
          WallpaperItem | null,
        ];
        next[activeLayer] = wallpaper;
        return next;
      }
      const nextSlot: 0 | 1 = activeLayer === 0 ? 1 : 0;
      const next: [WallpaperItem | null, WallpaperItem | null] = [...prev] as [
        WallpaperItem | null,
        WallpaperItem | null,
      ];
      next[nextSlot] = wallpaper;
      setActiveLayer(nextSlot);
      return next;
    });
  }, [wallpaper, activeLayer]);

  const triggerDoubleTapNext = (e?: React.SyntheticEvent) => {
    e?.stopPropagation();
    const nowMs = Date.now();
    if (nowMs - lastTriggerRef.current < 350) return;
    lastTriggerRef.current = nowMs;
    if (totalCount > 1) {
      onNext();
    }
  };

  const handleScreenTouchEnd = (e: React.TouchEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();
    const nowMs = Date.now();
    if (nowMs - lastTapRef.current < 320) {
      lastTapRef.current = 0;
      triggerDoubleTapNext();
    } else {
      lastTapRef.current = nowMs;
    }
  };

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);

  const timeText = useMemo(() => {
    return now.toLocaleTimeString('es-ES', {hour: '2-digit', minute: '2-digit'});
  }, [now]);

  const dateText = useMemo(() => {
    const formatted = now.toLocaleDateString('es-ES', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }, [now]);

  const aspectClass =
    settings.screenRatio === '9:20'
      ? 'aspect-[9/20]'
      : settings.screenRatio === '9:19.5'
        ? 'aspect-[9/19.5]'
        : 'aspect-[9/16]';

  const handleDownloadCropped = async () => {
    if (!wallpaper) return;
    setDownloading(true);
    try {
      const img = await loadImageElement(wallpaper.url);
      const result = await renderCroppedWallpaper(img, {
        ...wallpaper.crop,
        ratio: settings.screenRatio,
      });
      const link = document.createElement('a');
      const base = wallpaper.name.replace(/\.[^.]+$/, '');
      link.download = `${base}_fondo.jpg`;
      link.href = result.dataUrl;
      link.click();
    } finally {
      setDownloading(false);
    }
  };

  if (!wallpaper) {
    return (
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161A20] p-6 text-center">
        <p className="text-sm font-medium text-neutral-700 dark:text-neutral-200">
          Sin fondos en la carpeta
        </p>
        <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
          Añade una carpeta o fotos para iniciar el carrusel.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-col items-center">
        {/* Android Device Mockup (double-tap screen to switch wallpaper) */}
        <div
          onDoubleClick={triggerDoubleTapNext}
          onTouchEnd={handleScreenTouchEnd}
          title="Pulsa dos veces para cambiar de fondo"
          className={`relative w-full max-w-[280px] ${aspectClass} rounded-[36px] border-[7px] border-neutral-900 dark:border-neutral-800 bg-neutral-950 overflow-hidden shadow-xl cursor-pointer select-none`}
        >
          {layers.map((layer, idx) =>
            layer ? (
              <img
                key={idx}
                src={layer.url}
                alt={layer.name}
                referrerPolicy="no-referrer"
                style={getWallpaperImageStyle(layer)}
                className={`absolute inset-0 h-full w-full transition-opacity duration-700 ease-in-out select-none pointer-events-none ${
                  activeLayer === idx ? 'opacity-100 z-0' : 'opacity-0 z-0'
                }`}
              />
            ) : null,
          )}

          {/* Top Android punch-hole camera */}
          <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 h-3 w-3 rounded-full bg-neutral-950 ring-1 ring-white/15" />

          {/* Measured contrast scrim for Lock Screen clock */}
          {settings.showLockClock && (
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/55 flex flex-col justify-between p-5 text-white">
              <div className="mt-7 text-center">
                <div className="text-[42px] leading-none font-semibold tracking-tight font-display drop-shadow-sm font-mono-tabular">
                  {timeText}
                </div>
                <div className="mt-1.5 text-xs font-medium text-white/90 drop-shadow-sm">
                  {dateText}
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-white/85 pb-1">
                <span>Pulsa 2 veces para cambiar</span>
                <span className="font-mono-tabular">
                  {currentIndex + 1}/{totalCount}
                </span>
              </div>
            </div>
          )}

          {/* Fullscreen & Edit quick triggers */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsFullscreen(true);
            }}
            aria-label="Ver en pantalla completa"
            className="absolute top-3 right-3 min-h-[40px] min-w-[40px] rounded-full bg-black/45 text-white backdrop-blur-sm flex items-center justify-center hover:bg-black/65 transition-colors"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>

        {/* Clean metadata line below phone */}
        <div className="mt-3 flex items-center justify-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 max-w-[280px] truncate">
          <span className="truncate font-medium text-neutral-800 dark:text-neutral-200">
            {wallpaper.name}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular shrink-0">{settings.screenRatio}</span>
          {totalCount > 1 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular shrink-0">
                {settings.intervalSec === 0
                  ? 'Doble toque'
                  : settings.autoPlay
                    ? `${secondsRemaining}s`
                    : 'Pausado'}
              </span>
            </>
          )}
        </div>

        {/* Carousel Playback Controls */}
        <div className="mt-3 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={onPrev}
            disabled={totalCount < 2}
            aria-label="Fondo anterior"
            className="min-h-[44px] min-w-[44px] rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161A20] text-neutral-800 dark:text-neutral-200 flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-40 transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            disabled={totalCount < 2}
            className="min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-sm font-medium flex items-center gap-2 hover:bg-blue-700 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            {settings.autoPlay ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{settings.autoPlay ? 'Pausar' : 'Reproducir'}</span>
          </button>

          <button
            type="button"
            onClick={onNext}
            disabled={totalCount < 2}
            aria-label="Siguiente fondo"
            className="min-h-[44px] min-w-[44px] rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161A20] text-neutral-800 dark:text-neutral-200 flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-40 transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        {/* Utility row */}
        <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={onEditCurrent}
            className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161A20] hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Encuadrar o mejorar</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadCropped}
            disabled={downloading}
            className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#161A20] hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{downloading ? 'Exportando...' : 'Guardar fondo'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleClock}
            className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 whitespace-nowrap shrink-0"
          >
            {settings.showLockClock ? 'Ocultar reloj' : 'Mostrar reloj'}
          </button>
        </div>
      </div>

      {/* Immersive Fullscreen Preview */}
      {isFullscreen && (
        <div
          onDoubleClick={triggerDoubleTapNext}
          onTouchEnd={handleScreenTouchEnd}
          className="fixed inset-0 z-50 bg-black flex items-center justify-center select-none"
        >
          <div className="relative h-full w-full max-w-md overflow-hidden">
            {layers.map((layer, idx) =>
              layer ? (
                <img
                  key={idx}
                  src={layer.url}
                  alt={layer.name}
                  referrerPolicy="no-referrer"
                  style={getWallpaperImageStyle(layer)}
                  className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ease-in-out pointer-events-none ${
                    activeLayer === idx ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              ) : null,
            )}
          </div>
          {settings.showLockClock && (
            <div className="pointer-events-none fixed inset-0 flex flex-col items-center justify-start pt-16 text-white">
              <div className="text-6xl font-semibold font-display font-mono-tabular drop-shadow-md">
                {timeText}
              </div>
              <div className="mt-2 text-sm text-white/90 drop-shadow-md">{dateText}</div>
            </div>
          )}
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-black/70 backdrop-blur-md px-4 py-2 rounded-2xl border border-white/15">
            <button
              type="button"
              onClick={onPrev}
              aria-label="Anterior"
              className="min-h-[44px] min-w-[44px] text-white flex items-center justify-center"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={handleDownloadCropped}
              className="min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-xs font-medium whitespace-nowrap"
            >
              Descargar listo
            </button>
            <button
              type="button"
              onClick={onNext}
              aria-label="Siguiente"
              className="min-h-[44px] min-w-[44px] text-white flex items-center justify-center"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              aria-label="Cerrar pantalla completa"
              className="min-h-[44px] min-w-[44px] text-white/80 hover:text-white flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};
