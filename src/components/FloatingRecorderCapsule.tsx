import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  Square,
  UserCheck,
} from 'lucide-react';
import type { BookmarkItem } from '../types/briefin';
import type { RecorderState } from '../hooks/useAudioRecorder';
import { formatTimeMMSS } from '../utils/exportHelpers';
import { BrandLogo } from './BrandLogo';

interface FloatingRecorderCapsuleProps {
  state: RecorderState;
  onPauseResume: () => void;
  onStop: () => void;
  onBookmark: (label?: string) => BookmarkItem | null | void;
  onSelectSpeaker: (speaker: string) => void;
  onOpenPip: () => Promise<boolean>;
  onOpenStudio: () => void;
}

export const FloatingRecorderCapsule: React.FC<FloatingRecorderCapsuleProps> = ({
  state,
  onPauseResume,
  onStop,
  onBookmark,
  onSelectSpeaker,
  onOpenPip,
  onOpenStudio,
}) => {
  const [pos, setPos] = useState<{ x: number; y: number }>({ x: 24, y: 24 });
  const [showAddSpeaker, setShowAddSpeaker] = useState(false);
  const [newSpeaker, setNewSpeaker] = useState('');
  const [pipNote, setPipNote] = useState<string | null>(null);
  const [bookmarkToast, setBookmarkToast] = useState<string | null>(null);
  const [bookmarkFlash, setBookmarkFlash] = useState(false);
  const toastTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  if (!state.isRecording) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = dragRef.current.startX - e.clientX;
    const dy = dragRef.current.startY - e.clientY;
    setPos({
      x: Math.max(12, Math.min(window.innerWidth - 320, dragRef.current.origX + dx)),
      y: Math.max(12, Math.min(window.innerHeight - 220, dragRef.current.origY + dy)),
    });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handlePipClick = async () => {
    const ok = await onOpenPip();
    if (!ok) {
      setPipNote('Browser ini belum mendukung Document PiP. Gunakan kapsul mengambang di dalam aplikasi.');
      setTimeout(() => setPipNote(null), 4000);
    }
  };

  const handleSpeakerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (newSpeaker.trim()) {
      onSelectSpeaker(newSpeaker.trim());
      setNewSpeaker('');
      setShowAddSpeaker(false);
    }
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      style={{ right: `${pos.x}px`, bottom: `${pos.y}px` }}
      className="no-print fixed z-50 w-[332px] max-w-[calc(100vw-24px)] cursor-grab active:cursor-grabbing rounded-3xl bg-[#0D1B2E] p-4 text-white shadow-2xl border border-white/10 select-none"
      aria-label="Panel perekam mengambang"
    >
      {/* Header kapsul */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpenStudio}
          className="flex items-center gap-2.5 text-left min-w-0 hover:opacity-90 transition"
        >
          <BrandLogo variant="compact" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs text-slate-300">
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  state.isPaused ? 'bg-amber-400' : 'bg-[#2563EB] animate-pulse'
                }`}
              />
              <span className="truncate font-medium">
                {state.mode === 'online' ? 'Rapat Online' : 'Tatap Muka'}
              </span>
            </div>
            <p className="text-xs font-semibold text-white truncate">{state.title}</p>
          </div>
        </button>

        <span className="font-mono-tabular text-lg font-bold tracking-tight text-white shrink-0">
          {formatTimeMMSS(state.elapsedSec)}
        </span>
      </div>

      {/* Live Waveform */}
      <div className="my-3 flex h-9 items-center justify-center gap-1 rounded-xl bg-white/5 px-3">
        {state.waveform.map((lvl, idx) => (
          <div
            key={idx}
            style={{ height: `${Math.max(4, Math.round(lvl * 28))}px` }}
            className="w-1.5 rounded-full bg-[#2563EB] transition-all duration-150"
          />
        ))}
      </div>

      {/* Peringatan hening / tab latar belakang */}
      {(state.silenceAlert || state.backgroundWarning) && (
        <div className="mb-2.5 flex items-start gap-2 rounded-xl bg-amber-500/20 px-3 py-2 text-[11px] text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300 mt-0.5" />
          <span>
            {state.silenceAlert
              ? 'Tidak ada suara terdeteksi >60 detik. Periksa mikrofon atau sumber audio.'
              : 'Tab sempat berpindah ke latar belakang. Pastikan perangkat tetap aktif.'}
          </span>
        </div>
      )}

      {pipNote && (
        <div className="mb-2.5 rounded-xl bg-white/10 px-3 py-1.5 text-[11px] text-slate-200">
          {pipNote}
        </div>
      )}

      {bookmarkToast && (
        <div className="mb-2.5 rounded-xl border border-[#60A5FA]/45 bg-[#2563EB]/25 px-3 py-1.5 text-center text-[11px] font-semibold text-blue-100">
          {bookmarkToast}
        </div>
      )}

      {/* Quick Speaker Tag */}
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {state.speakerHints.map((sp) => (
          <button
            key={sp}
            type="button"
            onClick={() => onSelectSpeaker(sp)}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition whitespace-nowrap ${
              state.activeSpeaker === sp
                ? 'bg-[#2563EB] text-white'
                : 'bg-white/10 text-slate-300 hover:bg-white/15'
            }`}
          >
            <UserCheck className="h-3 w-3" />
            {sp}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setShowAddSpeaker((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-1 text-[11px] text-slate-200 hover:bg-white/20"
        >
          <Plus className="h-3 w-3" />
          Nama
        </button>
      </div>

      {showAddSpeaker && (
        <form onSubmit={handleSpeakerSubmit} className="mb-3 flex gap-1.5">
          <input
            type="text"
            value={newSpeaker}
            onChange={(e) => setNewSpeaker(e.target.value)}
            placeholder="Misal: Rani - Klien"
            className="flex-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563EB]"
          />
          <button
            type="submit"
            className="rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white"
          >
            Tambah
          </button>
        </form>
      )}

      {/* Kontrol Utama */}
      <div className="grid grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => {
            const created = onBookmark('Momen penting');
            if (created === null) return;
            const sec = created ? created.timestamp_sec : state.elapsedSec;
            setBookmarkFlash(true);
            if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
            flashTimerRef.current = window.setTimeout(() => setBookmarkFlash(false), 420);

            setBookmarkToast(`Ditandai di ${formatTimeMMSS(sec)}`);
            if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
            toastTimerRef.current = window.setTimeout(() => setBookmarkToast(null), 1500);
          }}
          title="Tandai momen penting"
          className={`flex min-h-[42px] flex-col items-center justify-center rounded-xl px-1.5 py-1.5 text-[11px] font-medium transition-all ${
            bookmarkFlash
              ? 'bg-[#2563EB] text-white scale-95 ring-2 ring-[#60A5FA]/50'
              : 'bg-white/10 text-slate-100 hover:bg-white/20'
          }`}
        >
          <Bookmark className={`h-4 w-4 ${bookmarkFlash ? 'text-white' : 'text-[#60A5FA]'}`} />
          <span className="mt-0.5 whitespace-nowrap">
            {state.bookmarks.length > 0 ? `Tandai (${state.bookmarks.length})` : 'Tandai'}
          </span>
        </button>

        <button
          type="button"
          onClick={handlePipClick}
          title="Apungkan di atas layar Zoom/Meet"
          className="flex min-h-[42px] flex-col items-center justify-center rounded-xl bg-white/10 px-2 py-1.5 text-[11px] font-medium text-slate-100 hover:bg-white/20 transition"
        >
          <PictureInPicture2 className="h-4 w-4 text-slate-200" />
          <span className="mt-0.5">Apungkan</span>
        </button>

        <button
          type="button"
          onClick={onPauseResume}
          className="flex min-h-[42px] flex-col items-center justify-center rounded-xl bg-white/10 px-2 py-1.5 text-[11px] font-medium text-slate-100 hover:bg-white/20 transition"
        >
          {state.isPaused ? <Play className="h-4 w-4 text-emerald-400" /> : <Pause className="h-4 w-4" />}
          <span className="mt-0.5">{state.isPaused ? 'Lanjut' : 'Jeda'}</span>
        </button>

        <button
          type="button"
          disabled={state.isFinalizing}
          onClick={onStop}
          className="flex min-h-[42px] flex-col items-center justify-center rounded-xl bg-[#2563EB] px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1D4ED8] transition disabled:opacity-60"
        >
          <Square className="h-4 w-4 fill-current" />
          <span className="mt-0.5">{state.isFinalizing ? 'Proses...' : 'Selesai'}</span>
        </button>
      </div>
    </div>
  );
};
