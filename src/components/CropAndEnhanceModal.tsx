import React, {useEffect, useRef, useState} from 'react';
import {
  Check,
  Crop,
  Download,
  Expand,
  FolderPlus,
  RotateCcw,
  Sliders,
  Wand2,
  X,
} from 'lucide-react';
import type {CropConfig, ScreenRatio, WallpaperItem} from '../types/wallpaper';
import {
  analyzeLocalSaliency,
  enhanceWallpaperQuality,
  extendWallpaperToRatio,
  imageToSmallBase64,
  loadImageElement,
} from '../lib/imageProcessor';

interface CropAndEnhanceModalProps {
  item: WallpaperItem;
  defaultRatio: ScreenRatio;
  canSaveToFolder: boolean;
  onClose: () => void;
  onSaveCrop: (itemId: string, fileName: string, crop: CropConfig) => Promise<void>;
  onSaveNewImageToFolder: (
    suggestedName: string,
    blob: Blob,
    targetRatioCrop?: CropConfig,
  ) => Promise<void>;
}

type StudioTab = 'crop' | 'enhance' | 'extend';

export const CropAndEnhanceModal: React.FC<CropAndEnhanceModalProps> = ({
  item,
  defaultRatio,
  canSaveToFolder,
  onClose,
  onSaveCrop,
  onSaveNewImageToFolder,
}) => {
  const [activeTab, setActiveTab] = useState<StudioTab>('crop');

  // Crop state
  const [crop, setCrop] = useState<CropConfig>(() => ({
    ...item.crop,
    ratio: item.crop.ratio || defaultRatio,
  }));
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [savingCrop, setSavingCrop] = useState(false);
  const dragRef = useRef<{startX: number; startY: number; origX: number; origY: number} | null>(null);

  // Enhance quality state (100% free on-device)
  const [scale, setScale] = useState<2 | 3>(2);
  const [sharpness, setSharpness] = useState(0.55);
  const [clarity, setClarity] = useState(0.45);
  const [denoise, setDenoise] = useState(0.35);
  const [enhancing, setEnhancing] = useState(false);
  const [enhancedResult, setEnhancedResult] = useState<{
    blob: Blob;
    dataUrl: string;
    width: number;
    height: number;
  } | null>(null);
  const [compareSplit, setCompareSplit] = useState(55);
  const [savingFile, setSavingFile] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Extend image state (100% free on-device)
  const [extendMode, setExtendMode] = useState<'natural' | 'ambient' | 'gradient'>('natural');
  const [extendRatio, setExtendRatio] = useState<ScreenRatio>(crop.ratio || '9:16');
  const [extending, setExtending] = useState(false);
  const [extendedResult, setExtendedResult] = useState<{
    blob: Blob;
    dataUrl: string;
    width: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: crop.focusX,
      origY: crop.focusY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = (e.clientX - dragRef.current.startX) / 220;
    const dy = (e.clientY - dragRef.current.startY) / 360;
    setCrop((prev) => ({
      ...prev,
      focusX: Math.min(1, Math.max(0, dragRef.current!.origX - dx)),
      focusY: Math.min(1, Math.max(0, dragRef.current!.origY - dy)),
    }));
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleSmartCrop = async () => {
    setAiLoading(true);
    setAiNote(null);
    try {
      const img = await loadImageElement(item.url);
      if (navigator.onLine) {
        try {
          const small = imageToSmallBase64(img, 640);
          const res = await fetch('./api/ai/smart-crop', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              imageBase64: small.base64,
              mimeType: small.mimeType,
              targetAspect: crop.ratio,
            }),
          });
          const contentType = res.headers.get('content-type') || '';
          if (res.ok && contentType.includes('application/json')) {
            const data = (await res.json()) as {
              focusX: number;
              focusY: number;
              zoom: number;
              note: string;
            };
            setCrop((prev) => ({
              ...prev,
              focusX: data.focusX,
              focusY: data.focusY,
              zoom: data.zoom,
            }));
            setAiNote(data.note);
            return;
          }
        } catch {
          // Fall through seamlessly to local on-device saliency
        }
      }

      const local = analyzeLocalSaliency(img);
      setCrop((prev) => ({
        ...prev,
        focusX: local.focusX,
        focusY: local.focusY,
        zoom: local.zoom,
      }));
      setAiNote(local.note);
    } catch {
      try {
        const img = await loadImageElement(item.url);
        const local = analyzeLocalSaliency(img);
        setCrop((prev) => ({
          ...prev,
          focusX: local.focusX,
          focusY: local.focusY,
          zoom: local.zoom,
        }));
        setAiNote(local.note);
      } catch {
        setAiNote('No se pudo analizar la imagen.');
      }
    } finally {
      setAiLoading(false);
    }
  };

  const handleSaveCrop = async () => {
    setSavingCrop(true);
    try {
      await onSaveCrop(item.id, item.name, crop);
      onClose();
    } finally {
      setSavingCrop(false);
    }
  };

  const handleRunEnhance = async () => {
    setEnhancing(true);
    setStatusMessage(null);
    try {
      const img = await loadImageElement(item.url);
      const res = await enhanceWallpaperQuality(img, {
        scale,
        sharpness,
        clarity,
        denoise,
      });
      setEnhancedResult(res);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Error al mejorar la imagen.');
    } finally {
      setEnhancing(false);
    }
  };

  const handleRunExtend = async () => {
    setExtending(true);
    setStatusMessage(null);
    try {
      const img = await loadImageElement(item.url);
      const local = analyzeLocalSaliency(img);
      const res = await extendWallpaperToRatio(img, {
        ratio: extendRatio,
        mode: extendMode,
        topColor: local.topColor,
        bottomColor: local.bottomColor,
      });
      setExtendedResult(res);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Error al extender la imagen.');
    } finally {
      setExtending(false);
    }
  };

  const handleSaveProcessed = async (
    result: {blob: Blob; dataUrl: string},
    suffix: string,
    targetRatio?: ScreenRatio,
  ) => {
    setSavingFile(true);
    setStatusMessage(null);
    try {
      const base = item.name.replace(/\.[^.]+$/, '');
      const newName = `${base}_${suffix}.jpg`;
      await onSaveNewImageToFolder(
        newName,
        result.blob,
        targetRatio ? {focusX: 0.5, focusY: 0.5, zoom: 1, ratio: targetRatio} : undefined,
      );
      setStatusMessage(`Guardado en la carpeta como ${newName}`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'No se pudo guardar en la carpeta.');
    } finally {
      setSavingFile(false);
    }
  };

  const handleDownloadResult = (dataUrl: string, suffix: string) => {
    const base = item.name.replace(/\.[^.]+$/, '');
    const link = document.createElement('a');
    link.download = `${base}_${suffix}.jpg`;
    link.href = dataUrl;
    link.click();
  };

  const previewAspectClass =
    crop.ratio === '9:20'
      ? 'aspect-[9/20]'
      : crop.ratio === '9:19.5'
        ? 'aspect-[9/19.5]'
        : 'aspect-[9/16]';

  const extendAspectClass =
    extendRatio === '9:20'
      ? 'aspect-[9/20]'
      : extendRatio === '9:19.5'
        ? 'aspect-[9/19.5]'
        : 'aspect-[9/16]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/60 backdrop-blur-sm p-0 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Editor de fondo"
    >
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-t-3xl md:rounded-2xl bg-white dark:bg-[#161A20] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 truncate">
              {item.name}
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 font-mono-tabular">
              {item.width} × {item.height} px · 100% gratis
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar editor"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switch Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-neutral-100 dark:border-neutral-800/70">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-900">
            <button
              type="button"
              onClick={() => setActiveTab('crop')}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'crop'
                  ? 'bg-white dark:bg-[#1E232B] text-neutral-900 dark:text-white shadow-sm'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              <Crop className="w-3.5 h-3.5" />
              <span>Encuadrar</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('enhance')}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'enhance'
                  ? 'bg-white dark:bg-[#1E232B] text-neutral-900 dark:text-white shadow-sm'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Mejorar IA</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('extend')}
              className={`min-h-[40px] px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'extend'
                  ? 'bg-white dark:bg-[#1E232B] text-neutral-900 dark:text-white shadow-sm'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              <Expand className="w-3.5 h-3.5" />
              <span>Extender 9:16</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'crop' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
              {/* Interactive Pan/Zoom Frame */}
              <div className="flex flex-col items-center">
                <div
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className={`relative w-full max-w-[230px] ${previewAspectClass} rounded-[28px] border-4 border-neutral-900 dark:border-neutral-700 overflow-hidden bg-neutral-950 cursor-grab active:cursor-grabbing touch-none select-none`}
                >
                  <img
                    src={item.url}
                    alt={item.name}
                    draggable={false}
                    referrerPolicy="no-referrer"
                    style={{
                      objectFit: 'cover',
                      objectPosition: `${Math.round(crop.focusX * 100)}% ${Math.round(crop.focusY * 100)}%`,
                      transform: `scale(${crop.zoom})`,
                      transformOrigin: `${Math.round(crop.focusX * 100)}% ${Math.round(crop.focusY * 100)}%`,
                    }}
                    className="h-full w-full pointer-events-none"
                  />
                  {/* Rule of thirds guide */}
                  <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-35">
                    <div className="border-r border-b border-white/40" />
                    <div className="border-r border-b border-white/40" />
                    <div className="border-b border-white/40" />
                    <div className="border-r border-b border-white/40" />
                    <div className="border-r border-b border-white/40" />
                    <div className="border-b border-white/40" />
                    <div className="border-r border-white/40" />
                    <div className="border-r border-white/40" />
                    <div />
                  </div>
                </div>
                <p className="mt-2.5 text-xs text-neutral-500 dark:text-neutral-400 text-center">
                  Arrastra la imagen para elegir qué zona se verá en tu pantalla.
                </p>
              </div>

              {/* Crop Controls */}
              <div className="space-y-5">
                <div>
                  <span className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                    Formato de pantalla Android
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(['9:16', '9:19.5', '9:20'] as ScreenRatio[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setCrop((prev) => ({...prev, ratio: r}))}
                        className={`min-h-[42px] rounded-xl text-xs font-mono-tabular font-medium border transition-colors ${
                          crop.ratio === r
                            ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:text-blue-400'
                            : 'border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-medium text-neutral-700 dark:text-neutral-300">Zoom</span>
                    <span className="font-mono-tabular text-neutral-500 dark:text-neutral-400">
                      {crop.zoom.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={2.6}
                    step={0.05}
                    value={crop.zoom}
                    onChange={(e) => setCrop((prev) => ({...prev, zoom: Number(e.target.value)}))}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-neutral-600 dark:text-neutral-400">Horizontal</span>
                      <span className="font-mono-tabular text-neutral-500">
                        {Math.round(crop.focusX * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={crop.focusX}
                      onChange={(e) => setCrop((prev) => ({...prev, focusX: Number(e.target.value)}))}
                      className="w-full accent-blue-600"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-neutral-600 dark:text-neutral-400">Vertical</span>
                      <span className="font-mono-tabular text-neutral-500">
                        {Math.round(crop.focusY * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={crop.focusY}
                      onChange={(e) => setCrop((prev) => ({...prev, focusY: Number(e.target.value)}))}
                      className="w-full accent-blue-600"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleSmartCrop}
                    disabled={aiLoading}
                    className="min-h-[44px] px-4 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <Wand2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>{aiLoading ? 'Analizando...' : 'Auto-encuadre IA'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCrop({focusX: 0.5, focusY: 0.5, zoom: 1, ratio: crop.ratio})}
                    className="min-h-[44px] px-3 rounded-xl text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Centrar</span>
                  </button>
                </div>

                {aiNote && (
                  <p className="text-xs text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 px-3 py-2 rounded-xl">
                    {aiNote}
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleSaveCrop}
                  disabled={savingCrop}
                  className="w-full min-h-[48px] rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 flex items-center justify-center gap-2 transition-colors"
                >
                  <Check className="w-4 h-4" />
                  <span>{savingCrop ? 'Guardando...' : 'Aplicar encuadre'}</span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'enhance' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
              {/* Before / After Comparison Preview */}
              <div className="flex flex-col items-center">
                <div className="relative w-full max-w-[260px] aspect-[3/4] rounded-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 bg-neutral-950 select-none">
                  <img
                    src={item.url}
                    alt="Original"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                  {enhancedResult && (
                    <div
                      className="absolute inset-0 overflow-hidden"
                      style={{clipPath: `inset(0 ${100 - compareSplit}% 0 0)`}}
                    >
                      <img
                        src={enhancedResult.dataUrl}
                        alt="Mejorada"
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}
                  {enhancedResult && (
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white shadow"
                      style={{left: `${compareSplit}%`}}
                    />
                  )}
                </div>

                {enhancedResult ? (
                  <div className="w-full max-w-[260px] mt-3">
                    <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400 mb-1">
                      <span>Mejorada ({enhancedResult.width}×{enhancedResult.height})</span>
                      <span>Original</span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={95}
                      value={compareSplit}
                      onChange={(e) => setCompareSplit(Number(e.target.value))}
                      className="w-full accent-blue-600"
                    />
                  </div>
                ) : (
                  <p className="mt-2.5 text-xs text-neutral-500 dark:text-neutral-400 text-center">
                    Procesamiento local gratuito en tu dispositivo sin límite de fotos.
                  </p>
                )}
              </div>

              {/* Enhancement Controls */}
              <div className="space-y-4">
                <div>
                  <span className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                    Escala de resolución
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setScale(2)}
                      className={`min-h-[42px] rounded-xl text-xs font-medium border transition-colors ${
                        scale === 2
                          ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:text-blue-400'
                          : 'border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300'
                      }`}
                    >
                      2× Alta definición
                    </button>
                    <button
                      type="button"
                      onClick={() => setScale(3)}
                      className={`min-h-[42px] rounded-xl text-xs font-medium border transition-colors ${
                        scale === 3
                          ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:text-blue-400'
                          : 'border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300'
                      }`}
                    >
                      3× Ultra nítido (4K)
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-neutral-700 dark:text-neutral-300">Nitidez de bordes</span>
                    <span className="font-mono-tabular text-neutral-500">{Math.round(sharpness * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={sharpness}
                    onChange={(e) => setSharpness(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-neutral-700 dark:text-neutral-300">Claridad y contraste</span>
                    <span className="font-mono-tabular text-neutral-500">{Math.round(clarity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={clarity}
                    onChange={(e) => setClarity(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-neutral-700 dark:text-neutral-300">Reducción de ruido</span>
                    <span className="font-mono-tabular text-neutral-500">{Math.round(denoise * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={denoise}
                    onChange={(e) => setDenoise(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleRunEnhance}
                  disabled={enhancing}
                  className="w-full min-h-[48px] rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors"
                >
                  {enhancing ? 'Mejorando imagen...' : 'Mejorar calidad ahora'}
                </button>

                {enhancedResult && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {canSaveToFolder && (
                      <button
                        type="button"
                        onClick={() => handleSaveProcessed(enhancedResult, 'HD')}
                        disabled={savingFile}
                        className="flex-1 min-h-[44px] px-3 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-900 dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <FolderPlus className="w-4 h-4" />
                        <span>{savingFile ? 'Guardando...' : 'Guardar en carpeta'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDownloadResult(enhancedResult.dataUrl, 'HD')}
                      className="flex-1 min-h-[44px] px-3 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-900 dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Download className="w-4 h-4" />
                      <span>Descargar HD</span>
                    </button>
                  </div>
                )}

                {statusMessage && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 rounded-xl">
                    {statusMessage}
                  </p>
                )}
              </div>
            </div>
          )}

          {activeTab === 'extend' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
              {/* Preview */}
              <div className="flex flex-col items-center">
                <div
                  className={`relative w-full max-w-[230px] ${extendAspectClass} rounded-[28px] border-4 border-neutral-900 dark:border-neutral-700 overflow-hidden bg-neutral-950 flex items-center justify-center`}
                >
                  {extendedResult ? (
                    <img
                      src={extendedResult.dataUrl}
                      alt="Fondo extendido"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <img
                      src={item.url}
                      alt={item.name}
                      referrerPolicy="no-referrer"
                      className="max-h-full max-w-full object-contain"
                    />
                  )}
                </div>
                <p className="mt-2.5 text-xs text-neutral-500 dark:text-neutral-400 text-center">
                  Ideal para fotos horizontales o cuadradas sin recortar los lados.
                </p>
              </div>

              {/* Extend Options */}
              <div className="space-y-4">
                <div>
                  <span className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                    Proporción objetivo
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(['9:16', '9:19.5', '9:20'] as ScreenRatio[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setExtendRatio(r)}
                        className={`min-h-[42px] rounded-xl text-xs font-mono-tabular font-medium border transition-colors ${
                          extendRatio === r
                            ? 'border-blue-600 bg-blue-600/10 text-blue-700 dark:text-blue-400'
                            : 'border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-2">
                    Estilo de extensión gratuita
                  </span>
                  <div className="space-y-2">
                    {[
                      {
                        id: 'natural' as const,
                        label: 'Extensión natural',
                        desc: 'Continúa cielo, suelo o textura de forma orgánica sin cortes.',
                      },
                      {
                        id: 'ambient' as const,
                        label: 'Ambiente desenfocado',
                        desc: 'Mantiene la foto íntegra con fondo atmosférico a juego.',
                      },
                      {
                        id: 'gradient' as const,
                        label: 'Degradado armónico',
                        desc: 'Extiende los tonos superiores e inferiores con transición suave.',
                      },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setExtendMode(opt.id)}
                        className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-colors ${
                          extendMode === opt.id
                            ? 'border-blue-600 bg-blue-600/10'
                            : 'border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/50'
                        }`}
                      >
                        <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                          {opt.label}
                        </div>
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          {opt.desc}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleRunExtend}
                  disabled={extending}
                  className="w-full min-h-[48px] rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors"
                >
                  {extending ? 'Extendiendo...' : `Extender a ${extendRatio}`}
                </button>

                {extendedResult && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {canSaveToFolder && (
                      <button
                        type="button"
                        onClick={() => handleSaveProcessed(extendedResult, 'extendido', extendRatio)}
                        disabled={savingFile}
                        className="flex-1 min-h-[44px] px-3 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-900 dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <FolderPlus className="w-4 h-4" />
                        <span>{savingFile ? 'Guardando...' : 'Guardar en carpeta'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDownloadResult(extendedResult.dataUrl, 'extendido')}
                      className="flex-1 min-h-[44px] px-3 rounded-xl border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-900 dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Download className="w-4 h-4" />
                      <span>Descargar</span>
                    </button>
                  </div>
                )}

                {statusMessage && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 rounded-xl">
                    {statusMessage}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
