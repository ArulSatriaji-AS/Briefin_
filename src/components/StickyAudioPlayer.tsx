import React, { useState } from 'react';
import {
  Bookmark,
  Download,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Trash2,
  VolumeX,
} from 'lucide-react';
import type { BookmarkItem } from '../types/briefin';
import { formatTimeMMSS } from '../utils/exportHelpers';

interface StickyAudioPlayerProps {
  audioUrl: string | null;
  isAudioDeleted: boolean;
  currentTime: number;
  duration: number;
  isPlaying: boolean;
  playbackRate: number;
  bookmarks: BookmarkItem[];
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onSkip: (deltaSec: number) => void;
  onChangeRate: (rate: number) => void;
  onDownloadAudio: () => void;
  onDeleteAudioOnly: () => Promise<void>;
  onAddBookmarkAtCurrent: () => void;
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2];

export const StickyAudioPlayer: React.FC<StickyAudioPlayerProps> = ({
  audioUrl,
  isAudioDeleted,
  currentTime,
  duration,
  isPlaying,
  playbackRate,
  bookmarks,
  onTogglePlay,
  onSeek,
  onSkip,
  onChangeRate,
  onDownloadAudio,
  onDeleteAudioOnly,
  onAddBookmarkAtCurrent,
}) => {
  const [confirmDeleteAudio, setConfirmDeleteAudio] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const safeCurrent = Math.min(safeDuration || currentTime, Math.max(0, currentTime));
  const progressPct = safeDuration > 0 ? Math.min(100, (safeCurrent / safeDuration) * 100) : 0;

  const cycleSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    onChangeRate(next);
  };

  const handleConfirmDeleteAudio = async () => {
    setIsDeleting(true);
    try {
      await onDeleteAudioOnly();
      setConfirmDeleteAudio(false);
    } finally {
      setIsDeleting(false);
    }
  };

  if (isAudioDeleted || !audioUrl) {
    return (
      <div className="no-print sticky top-2 z-20 rounded-2xl bg-[#0D1B2E] px-5 py-4 text-white shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10">
              <VolumeX className="h-5 w-5 text-slate-300" />
            </div>
            <div>
              <div className="text-sm font-semibold">File Audio Telah Dihapus (Mode Privasi)</div>
              <div className="text-xs text-slate-300">
                Teks transkrip, bookmark, dan hasil ringkasan AI tetap tersimpan utuh.
              </div>
            </div>
          </div>
          <span className="font-mono-tabular text-xs text-slate-300">
            Durasi asli: {formatTimeMMSS(safeDuration)}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="no-print sticky top-2 z-20 rounded-2xl bg-[#0D1B2E] px-4 py-4 md:px-6 text-white shadow-xl border border-white/10">
      {/* Progress & Bookmark Markers */}
      <div className="relative mb-3">
        <div className="relative flex items-center">
          <input
            type="range"
            min={0}
            max={safeDuration || 1}
            step={0.1}
            value={safeCurrent}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Penggeser durasi audio"
            style={{
              background: `linear-gradient(to right, #2563EB ${progressPct}%, rgba(255,255,255,0.18) ${progressPct}%)`,
            }}
            className="briefin-slider w-full h-1.5 rounded-full"
          />
          {safeDuration > 0 &&
            bookmarks.map((bm) => {
              const leftPct = Math.min(99, Math.max(1, (bm.timestamp_sec / safeDuration) * 100));
              return (
                <button
                  key={bm.id}
                  type="button"
                  onClick={() => onSeek(bm.timestamp_sec)}
                  title={`${formatTimeMMSS(bm.timestamp_sec)} · ${bm.label || bm.category}`}
                  style={{ left: `${leftPct}%` }}
                  className="absolute -top-1.5 h-3 w-1.5 -translate-x-1/2 rounded-full bg-amber-400 hover:scale-125 transition-transform"
                />
              );
            })}
        </div>

        <div className="mt-1.5 flex items-center justify-between text-xs text-slate-300 font-mono-tabular">
          <span>{formatTimeMMSS(safeCurrent)}</span>
          <span>{formatTimeMMSS(safeDuration)}</span>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onSkip(-10)}
            title="Mundur 10 detik"
            className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-white/20 transition"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            10d
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#2563EB] text-white shadow-md hover:bg-[#1D4ED8] transition"
            aria-label={isPlaying ? 'Jeda audio' : 'Putar audio'}
          >
            {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={() => onSkip(10)}
            title="Maju 10 detik"
            className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-white/20 transition"
          >
            10d
            <RotateCw className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={cycleSpeed}
            title="Ubah kecepatan pemutaran"
            className="ml-1 inline-flex min-h-[40px] min-w-[52px] items-center justify-center rounded-xl bg-white/10 px-3 py-1.5 font-mono-tabular text-xs font-bold text-white hover:bg-white/20 transition"
          >
            {playbackRate}x
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onAddBookmarkAtCurrent}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/20 transition whitespace-nowrap"
          >
            <Bookmark className="h-3.5 w-3.5 text-amber-400" />
            {bookmarks.length > 0 ? `Tandai (${bookmarks.length})` : 'Tandai'}
          </button>

          <button
            type="button"
            onClick={onDownloadAudio}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/20 transition whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Unduh Audio
          </button>

          {!confirmDeleteAudio ? (
            <button
              type="button"
              onClick={() => setConfirmDeleteAudio(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 transition whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Hapus Audio Saja
            </button>
          ) : (
            <div className="flex items-center gap-1.5 rounded-xl bg-red-500/20 px-2.5 py-1 text-xs">
              <span className="text-red-200">Hapus audio & simpan teks?</span>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDeleteAudio}
                className="rounded-lg bg-red-600 px-2.5 py-1 font-semibold text-white hover:bg-red-700"
              >
                Ya
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteAudio(false)}
                className="rounded-lg bg-white/15 px-2 py-1 text-slate-200"
              >
                Batal
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
