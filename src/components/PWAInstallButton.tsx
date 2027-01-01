import React, {useState} from 'react';
import {Download} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({compact = false}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (compact) return null;
    return (
      <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
        Instalada en este dispositivo
      </span>
    );
  }

  const buttonClass = compact
    ? 'min-h-[40px] px-3 rounded-xl bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0'
    : 'min-h-[44px] px-4 rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 flex items-center gap-2 transition-colors whitespace-nowrap shrink-0';

  const secondaryClass = compact
    ? 'min-h-[40px] px-3 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-medium hover:bg-blue-100 dark:hover:bg-blue-900/40 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0'
    : 'min-h-[44px] px-4 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#1E232B] text-neutral-900 dark:text-white text-sm font-medium hover:bg-neutral-50 dark:hover:bg-neutral-800 flex items-center gap-2 transition-colors whitespace-nowrap shrink-0';

  if (isInstallable) {
    return (
      <button type="button" onClick={install} className={buttonClass}>
        <Download className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
        <span>{compact ? 'Instalar' : 'Instalar app Android'}</span>
      </button>
    );
  }

  return (
    <>
      <button type="button" onClick={() => setShowGuide(true)} className={secondaryClass}>
        <Download className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
        <span>{compact ? 'Instalar' : isIOS ? 'Instalar en iPhone' : 'Cómo instalar en Android'}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#161A20] border border-neutral-200 dark:border-neutral-800 p-6 shadow-xl">
            <h3 className="text-base font-semibold text-neutral-900 dark:text-white">
              {isIOS ? 'Añadir a pantalla de inicio' : 'Instalar como app en Android'}
            </h3>
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed">
              {isIOS
                ? 'Pulsa el botón Compartir en Safari y selecciona "Añadir a pantalla de inicio".'
                : 'Abre esta página en Google Chrome en tu Android, pulsa el menú de 3 puntos arriba a la derecha y toca "Instalar aplicación" o "Añadir a pantalla de inicio".'}
            </p>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
};
