import React, { useState } from 'react';
import { Download, Smartphone, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ variant?: 'sidebar' | 'compact' }> = ({ variant = 'sidebar' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={
          variant === 'sidebar'
            ? 'w-full flex items-center justify-center gap-2 rounded-2xl bg-[#2563EB] px-4 py-2.5 text-xs font-bold text-white shadow-md hover:bg-[#1D4ED8] transition'
            : 'inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white'
        }
      >
        <Download className="h-4 w-4" />
        Pasang Aplikasi
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'sidebar'
              ? 'w-full flex items-center justify-center gap-2 rounded-2xl bg-white/10 px-4 py-2.5 text-xs font-semibold text-slate-100 hover:bg-white/15 transition'
              : 'inline-flex items-center gap-1.5 rounded-xl bg-[#0D1B2E] px-3 py-1.5 text-xs font-semibold text-white'
          }
        >
          <Smartphone className="h-4 w-4" />
          Pasang di iPhone/iPad
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="neu-card w-full max-w-sm p-6 text-[#0D1B2E]">
              <h3 className="text-lg font-bold">Pasang Briefin di iPhone / iPad</h3>
              <p className="mt-2 text-sm text-[#475569] leading-relaxed">
                1. Ketuk tombol <strong>Bagikan (Share)</strong> pada bilah Safari.<br />
                2. Gulir ke bawah dan pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full neu-btn-primary rounded-full py-2.5 text-sm font-semibold"
              >
                Mengerti
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="no-print fixed top-3 right-3 z-50 flex items-center gap-2 rounded-full bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg">
      <WifiOff className="h-3.5 w-3.5" />
      Mode Offline — Rekaman tetap aman di perangkat
    </div>
  );
};
