import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  CornerDownLeft,
  ExternalLink,
  Mic,
  Pause,
  PictureInPicture2,
  Pin,
  Play,
  RotateCcw,
  Square,
  Timer,
} from 'lucide-react';
import type { RecorderState } from '../hooks/useAudioRecorder';
import type { FocusTask, FocusTimerState } from '../types/briefin';
import { formatTimerHMS } from '../hooks/useFocusEngine';
import { formatTimeMMSS } from '../utils/exportHelpers';

interface DynamicBarProps {
  timer: FocusTimerState;
  displaySeconds: number;
  activeTask: FocusTask | null;
  recorderState: RecorderState;
  isFocusPipSupported: boolean;
  isFocusPipOpen?: boolean;
  onToggleTimer: () => void;
  onResetTimer: () => void;
  onFinishSession: () => void;
  onToggleTaskDone: (id: string) => void;
  onAppendQuickNote: (line: string) => Promise<void>;
  onOpenFocusPip: () => Promise<boolean>;
  onOpenFocusPage: () => void;
  onRecorderPauseResume: () => void;
  onRecorderStop: () => void;
  onRecorderBookmark: () => void;
  onRecorderOpenPip: () => Promise<boolean>;
  onOpenStudioPage: () => void;
}

export const DynamicBar: React.FC<DynamicBarProps> = ({
  timer,
  displaySeconds,
  activeTask,
  recorderState,
  isFocusPipSupported,
  isFocusPipOpen,
  onToggleTimer,
  onResetTimer,
  onFinishSession,
  onToggleTaskDone,
  onAppendQuickNote,
  onOpenFocusPip,
  onOpenFocusPage,
  onRecorderPauseResume,
  onRecorderStop,
  onRecorderBookmark,
  onRecorderOpenPip,
  onOpenStudioPage,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [activeSurface, setActiveSurface] = useState<'focus' | 'recording'>('focus');
  const [quickNote, setQuickNote] = useState('');
  const [noteSavedFlash, setNoteSavedFlash] = useState(false);
  const [pipNotice, setPipNotice] = useState<string | null>(null);

  const hasFocusPresence = timer.isRunning || Boolean(activeTask);
  const hasRecordingPresence = recorderState.isRecording;
  const isVisible = hasFocusPresence || hasRecordingPresence;
  const hasBothActive = hasFocusPresence && hasRecordingPresence;

  // Keep activeSurface aligned if only one source is active
  useEffect(() => {
    if (hasRecordingPresence && !hasFocusPresence) {
      setActiveSurface('recording');
    } else if (hasFocusPresence && !hasRecordingPresence) {
      setActiveSurface('focus');
    }
  }, [hasFocusPresence, hasRecordingPresence]);

  // Collapse cleanly if bar hides
  useEffect(() => {
    if (!isVisible) {
      setExpanded(false);
    }
  }, [isVisible]);

  if (!isVisible) return null;

  const currentMode = hasBothActive ? activeSurface : hasRecordingPresence ? 'recording' : 'focus';

  const compactTime =
    currentMode === 'recording'
      ? formatTimeMMSS(recorderState.elapsedSec)
      : formatTimerHMS(displaySeconds);

  const compactTitle =
    currentMode === 'recording'
      ? recorderState.title || 'Merekam rapat'
      : activeTask?.title || (timer.mode === 'pomodoro' && timer.phase === 'break' ? 'Waktu istirahat' : 'Sesi fokus');

  const handleQuickNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickNote.trim()) return;
    await onAppendQuickNote(quickNote);
    setQuickNote('');
    setNoteSavedFlash(true);
    window.setTimeout(() => setNoteSavedFlash(false), 1600);
  };

  const handleFocusPipClick = async () => {
    const ok = await onOpenFocusPip();
    if (!ok) {
      setPipNotice('Document PiP hanya tersedia di Chrome/Edge desktop terbaru.');
      window.setTimeout(() => setPipNotice(null), 3200);
    }
  };

  const handleRecPipClick = async () => {
    const ok = await onRecorderOpenPip();
    if (!ok) {
      setPipNotice('Document PiP belum didukung pada browser ini.');
      window.setTimeout(() => setPipNotice(null), 3200);
    }
  };

  const showWaveform =
    (currentMode === 'recording' && !recorderState.isPaused) ||
    (currentMode === 'focus' && timer.isRunning);

  return (
    <div
      className="no-print fixed left-1/2 -translate-x-1/2 z-50 w-auto max-w-[calc(100vw-24px)] top-[calc(env(safe-area-inset-top)+4rem)] lg:top-3"
    >
      <div
        className={`bg-[#0D1B2E] text-white border border-white/12 shadow-[0_14px_38px_rgba(13,27,46,0.34)] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] origin-top ${
          expanded
            ? 'w-[min(416px,calc(100vw-24px))] rounded-[26px] p-4'
            : 'rounded-full px-3.5 py-2'
        }`}
      >
        {/* Collapsed Compact Pill */}
        {!expanded ? (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label="Perluas Dynamic Bar"
            className="flex items-center gap-2.5 max-w-[calc(100vw-52px)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] rounded-full cursor-pointer"
          >
            {/* Status / Mini Waveform */}
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#2563EB]/20 text-[#60A5FA] shrink-0">
              {showWaveform ? (
                <span className="flex items-end gap-[2px] h-3" aria-hidden="true">
                  <span className="w-[2px] h-2 bg-[#60A5FA] rounded-full animate-pulse" />
                  <span className="w-[2px] h-3 bg-[#93C5FD] rounded-full animate-pulse [animation-delay:120ms]" />
                  <span className="w-[2px] h-1.5 bg-[#60A5FA] rounded-full animate-pulse [animation-delay:240ms]" />
                </span>
              ) : currentMode === 'recording' ? (
                <Mic className="h-3.5 w-3.5" />
              ) : (
                <Timer className="h-3.5 w-3.5" />
              )}
            </span>

            <span className="font-mono-tabular text-sm font-bold text-white tracking-tight shrink-0">
              {compactTime}
            </span>

            <span className="text-white/25 shrink-0" aria-hidden="true">
              ·
            </span>

            <span className="text-xs font-medium text-slate-200 truncate max-w-[140px] sm:max-w-[200px]">
              {compactTitle}
            </span>

            {hasBothActive && (
              <span
                title="Rekaman dan Timer Fokus sama-sama aktif"
                className="flex items-center justify-center h-5 w-5 rounded-full bg-white/10 text-[#93C5FD] shrink-0"
              >
                {currentMode === 'focus' ? <Mic className="h-3 w-3" /> : <Timer className="h-3 w-3" />}
              </span>
            )}

            <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          </button>
        ) : (
          /* Expanded Control Panel */
          <div className="space-y-3">
            {/* Top row: mode switch (if both active) + collapse */}
            <div className="flex items-center justify-between gap-2">
              {hasBothActive ? (
                <div className="inline-flex items-center gap-1 rounded-full bg-white/10 p-1">
                  <button
                    type="button"
                    onClick={() => setActiveSurface('focus')}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition whitespace-nowrap ${
                      currentMode === 'focus' ? 'bg-[#2563EB] text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Timer className="h-3 w-3" />
                    Fokus
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSurface('recording')}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition whitespace-nowrap ${
                      currentMode === 'recording' ? 'bg-[#2563EB] text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    <Mic className="h-3 w-3" />
                    Rekam
                  </button>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#93C5FD]">
                  {currentMode === 'recording' ? <Mic className="h-3.5 w-3.5" /> : <Timer className="h-3.5 w-3.5" />}
                  <span>
                    {currentMode === 'recording'
                      ? recorderState.isPaused
                        ? 'Rekaman Dijeda'
                        : 'Sedang Merekam'
                      : timer.mode === 'stopwatch'
                      ? 'Stopwatch Fokus'
                      : timer.mode === 'pomodoro' && timer.phase === 'break'
                      ? 'Waktu Istirahat'
                      : 'Timer Fokus'}
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={() => setExpanded(false)}
                aria-label="Ringkas Dynamic Bar"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-slate-200 hover:bg-white/20 transition shrink-0"
              >
                <ChevronUp className="h-4 w-4" />
              </button>
            </div>

            {currentMode === 'focus' ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-white truncate">
                      {activeTask?.title || 'Sesi fokus bebas'}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {activeTask
                        ? `Prioritas ${activeTask.priority} · Est. ${activeTask.estimate_min} mnt`
                        : timer.isRunning
                        ? 'Timer berjalan akurat di latar belakang'
                        : 'Siap dilanjutkan kapan saja'}
                    </p>
                  </div>
                  <span className="font-mono-tabular text-2xl font-bold text-white shrink-0">
                    {formatTimerHMS(displaySeconds)}
                  </span>
                </div>

                {/* Focus Actions */}
                <div className="grid grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={onToggleTimer}
                    className="col-span-2 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#2563EB] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] transition"
                  >
                    {timer.isRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {timer.isRunning ? 'Jeda' : 'Mulai'}
                  </button>

                  <button
                    type="button"
                    onClick={onResetTimer}
                    title="Reset timer"
                    className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl bg-white/10 px-2 py-2 text-xs font-semibold text-slate-100 hover:bg-white/20 transition"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </button>

                  {activeTask ? (
                    <button
                      type="button"
                      onClick={() => onToggleTaskDone(activeTask.id)}
                      title="Tandai tugas selesai"
                      className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl px-2 py-2 text-xs font-semibold transition ${
                        activeTask.is_done
                          ? 'bg-emerald-500/25 text-emerald-200 hover:bg-emerald-500/35'
                          : 'bg-white/10 text-slate-100 hover:bg-white/20'
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                      {activeTask.is_done ? 'Selesai' : 'Ceklis'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onFinishSession}
                      title="Selesaikan sesi"
                      className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl bg-white/10 px-2 py-2 text-xs font-semibold text-slate-100 hover:bg-white/20 transition"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      Selesai
                    </button>
                  )}
                </div>

                {/* Quick 1-line Note Input */}
                <form onSubmit={handleQuickNoteSubmit} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={quickNote}
                    onChange={(e) => setQuickNote(e.target.value)}
                    placeholder="Simpan ke Catatan..."
                    className="flex-1 min-w-0 rounded-xl bg-white/10 px-3 py-2 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563EB]"
                  />
                  <button
                    type="submit"
                    aria-label="Simpan catatan cepat"
                    className="inline-flex h-8 items-center justify-center rounded-xl bg-white/12 px-2.5 text-xs font-semibold text-slate-100 hover:bg-[#2563EB] transition shrink-0"
                  >
                    {noteSavedFlash ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <CornerDownLeft className="h-3.5 w-3.5" />}
                  </button>
                </form>

                {/* Utility row */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      onOpenFocusPage();
                      setExpanded(false);
                    }}
                    className="inline-flex items-center gap-1 text-slate-300 hover:text-white transition"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Buka Fokus Harian
                  </button>

                  {isFocusPipSupported && (
                    <button
                      type="button"
                      onClick={handleFocusPipClick}
                      title="Apungkan timer Fokus Harian di atas aplikasi lain"
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold transition whitespace-nowrap ${
                        isFocusPipOpen
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-[#2563EB]/20 text-[#93C5FD] hover:bg-[#2563EB] hover:text-white'
                      }`}
                    >
                      <Pin className="h-3.5 w-3.5" />
                      {isFocusPipOpen ? 'PiP Aktif' : 'Apungkan'}
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-white truncate">
                      {recorderState.title || 'Rapat Berlangsung'}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {recorderState.mode === 'online' ? 'Rapat Online' : 'Tatap Muka'} · {recorderState.bookmarks.length} tanda
                    </p>
                  </div>
                  <span className="font-mono-tabular text-2xl font-bold text-white shrink-0">
                    {formatTimeMMSS(recorderState.elapsedSec)}
                  </span>
                </div>

                {/* Live Mini Waveform */}
                <div className="flex h-7 items-center justify-center gap-1 rounded-xl bg-white/6 px-2">
                  {recorderState.waveform.map((lvl, idx) => (
                    <div
                      key={idx}
                      style={{ height: `${Math.max(4, Math.round(lvl * 22))}px` }}
                      className="w-1 rounded-full bg-[#2563EB] transition-all duration-150"
                    />
                  ))}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={onRecorderBookmark}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl bg-white/10 px-2 py-2 text-xs font-semibold text-slate-100 hover:bg-white/20 transition"
                  >
                    <Bookmark className="h-3.5 w-3.5 text-[#60A5FA]" />
                    Tandai
                  </button>
                  <button
                    type="button"
                    onClick={onRecorderPauseResume}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl bg-white/10 px-2 py-2 text-xs font-semibold text-slate-100 hover:bg-white/20 transition"
                  >
                    {recorderState.isPaused ? (
                      <Play className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Pause className="h-3.5 w-3.5" />
                    )}
                    {recorderState.isPaused ? 'Lanjut' : 'Jeda'}
                  </button>
                  <button
                    type="button"
                    disabled={recorderState.isFinalizing}
                    onClick={onRecorderStop}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl bg-[#2563EB] px-2 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] transition disabled:opacity-60"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    {recorderState.isFinalizing ? 'Proses...' : 'Selesai'}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      onOpenStudioPage();
                      setExpanded(false);
                    }}
                    className="inline-flex items-center gap-1 text-slate-300 hover:text-white transition"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Buka Studio Rekam
                  </button>

                  {recorderState.isPipSupported && (
                    <button
                      type="button"
                      onClick={handleRecPipClick}
                      className="hidden lg:inline-flex items-center gap-1 text-[#93C5FD] hover:text-white font-semibold transition"
                    >
                      <PictureInPicture2 className="h-3.5 w-3.5" />
                      Apungkan
                    </button>
                  )}
                </div>
              </>
            )}

            {pipNotice && (
              <div className="rounded-xl bg-white/10 px-3 py-1.5 text-[11px] text-amber-200">
                {pipNotice}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
