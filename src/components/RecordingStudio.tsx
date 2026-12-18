import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  Laptop,
  Mic,
  Pause,
  PictureInPicture2,
  Play,
  ShieldCheck,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import type { BookmarkCategory } from '../types/briefin';
import type { RecorderState } from '../hooks/useAudioRecorder';
import { formatTimeMMSS } from '../utils/exportHelpers';

interface RecordingStudioProps {
  state: RecorderState;
  farFieldDefault: boolean;
  requireConsentChecklist: boolean;
  onStartRecording: (opts: { mode: 'online' | 'in_person'; title?: string; farFieldMic?: boolean }) => Promise<void>;
  onPauseResume: () => void;
  onStop: () => Promise<void>;
  onBookmark: (label?: string, category?: BookmarkCategory) => void;
  onSelectSpeaker: (name: string) => void;
  onChangeTitle: (title: string) => void;
  onOpenPip: () => Promise<boolean>;
  onUploadFile: (file: File, title?: string) => Promise<void>;
  onClearError: () => void;
}

export const RecordingStudio: React.FC<RecordingStudioProps> = ({
  state,
  farFieldDefault,
  requireConsentChecklist,
  onStartRecording,
  onPauseResume,
  onStop,
  onBookmark,
  onSelectSpeaker,
  onChangeTitle,
  onOpenPip,
  onUploadFile,
  onClearError,
}) => {
  const [selectedMode, setSelectedMode] = useState<'online' | 'in_person' | 'upload'>('online');
  const [draftTitle, setDraftTitle] = useState('');
  const [farFieldMic, setFarFieldMic] = useState(farFieldDefault);
  const [consentChecked, setConsentChecked] = useState(!requireConsentChecklist);
  const [bookmarkLabel, setBookmarkLabel] = useState('');
  const [bookmarkCat, setBookmarkCat] = useState<BookmarkCategory>('keputusan');
  const [pipFeedback, setPipFeedback] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleStart = async () => {
    if (selectedMode === 'upload') {
      fileInputRef.current?.click();
      return;
    }
    onClearError();
    setIsStarting(true);
    try {
      await onStartRecording({
        mode: selectedMode,
        title: draftTitle,
        farFieldMic,
      });
    } catch {
      // errorMsg ditangani oleh hook
    } finally {
      setIsStarting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    try {
      await onUploadFile(file, draftTitle);
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const handlePip = async () => {
    const ok = await onOpenPip();
    if (!ok) {
      setPipFeedback(
        'Browser Anda belum mendukung Document Picture-in-Picture. Kapsul mengambang di dalam Briefin tetap aktif saat berpindah menu.'
      );
    } else {
      setPipFeedback(null);
    }
  };

  if (state.isRecording) {
    return (
      <section className="neu-card p-6 md:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2 flex-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#2563EB]">
              <span
                className={`inline-block h-2.5 w-2.5 rounded-full ${
                  state.isPaused ? 'bg-amber-500' : 'bg-[#2563EB] animate-pulse'
                }`}
              />
              <span>
                {state.isPaused
                  ? 'Rekaman Dijeda'
                  : state.mode === 'online'
                  ? 'Sedang Merekam Rapat Online (Audio Tab + Mikrofon)'
                  : 'Sedang Merekam Rapat Tatap Muka'}
              </span>
            </div>

            <input
              type="text"
              value={state.title}
              onChange={(e) => onChangeTitle(e.target.value)}
              aria-label="Judul rapat"
              className="w-full max-w-xl rounded-xl px-4 py-2.5 text-xl font-bold text-[#0D1B2E] neu-inset focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
            />
            <p className="text-xs text-[#475569]">
              Potongan audio diamankan otomatis tiap 5 detik ke penyimpanan lokal perangkat.
            </p>
          </div>

          <div className="flex items-center gap-4">
            <div className="neu-inset rounded-2xl px-5 py-3 text-center">
              <div className="text-[11px] font-medium text-[#475569]">Durasi</div>
              <div className="font-mono-tabular text-3xl font-extrabold text-[#0D1B2E]">
                {formatTimeMMSS(state.elapsedSec)}
              </div>
            </div>
          </div>
        </div>

        {/* Live Audio Waveform */}
        <div className="mt-6 rounded-2xl bg-[#0D1B2E] p-5 text-white">
          <div className="flex items-center justify-between text-xs text-slate-300 mb-3">
            <span className="flex items-center gap-2">
              <Volume2 className="h-4 w-4 text-[#60A5FA]" />
              Level Gelombang Suara Langsung
            </span>
            <span>Pembicara aktif: {state.activeSpeaker}</span>
          </div>
          <div className="flex h-16 items-center justify-center gap-2">
            {state.waveform.map((lvl, idx) => (
              <div
                key={idx}
                style={{ height: `${Math.max(8, Math.round(lvl * 56))}px` }}
                className="w-2.5 rounded-full bg-[#2563EB] transition-all duration-150"
              />
            ))}
          </div>

          {state.silenceAlert && (
            <div className="mt-4 flex items-center gap-2.5 rounded-xl bg-amber-500/20 px-4 py-2.5 text-xs text-amber-200">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-300" />
              <span>
                Perhatian: Tidak ada input suara terdeteksi selama lebih dari 60 detik. Pastikan mikrofon tidak terputus atau mute.
              </span>
            </div>
          )}

          {pipFeedback && (
            <div className="mt-3 rounded-xl bg-white/10 px-4 py-2 text-xs text-slate-200">{pipFeedback}</div>
          )}
        </div>

        {/* Quick Bookmark & Speaker Tagging */}
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div className="neu-inset rounded-2xl p-4 space-y-3">
            <div className="text-xs font-semibold text-[#0D1B2E]">Tandai Momen Penting</div>
            <div className="flex flex-wrap gap-2">
              {(['keputusan', 'angka', 'tugas', 'catatan'] as BookmarkCategory[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setBookmarkCat(cat)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition ${
                    bookmarkCat === cat
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#F4F7FB] text-[#475569] hover:text-[#0D1B2E]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={bookmarkLabel}
                onChange={(e) => setBookmarkLabel(e.target.value)}
                placeholder="Catatan singkat momen ini..."
                className="flex-1 rounded-xl bg-[#F4F7FB] px-3 py-2 text-sm text-[#0D1B2E] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
              />
              <button
                type="button"
                onClick={() => {
                  onBookmark(bookmarkLabel || `Momen ${bookmarkCat}`, bookmarkCat);
                  setBookmarkLabel('');
                }}
                className="neu-btn-soft inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-[#0D1B2E] whitespace-nowrap"
              >
                <Bookmark className="h-4 w-4 text-[#2563EB]" />
                Tandai
              </button>
            </div>
            {state.bookmarks.length > 0 && (
              <div className="text-xs text-[#475569]">
                {state.bookmarks.length} momen ditandai (terakhir di{' '}
                <span className="font-mono-tabular font-semibold">
                  {formatTimeMMSS(state.bookmarks[state.bookmarks.length - 1].timestamp_sec)}
                </span>
                )
              </div>
            )}
          </div>

          <div className="neu-inset rounded-2xl p-4 space-y-3">
            <div className="text-xs font-semibold text-[#0D1B2E]">Tag Pembicara Aktif</div>
            <div className="flex flex-wrap gap-2">
              {state.speakerHints.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => onSelectSpeaker(sp)}
                  className={`rounded-xl px-3 py-2 text-xs font-semibold transition ${
                    state.activeSpeaker === sp
                      ? 'bg-[#0D1B2E] text-white'
                      : 'bg-[#F4F7FB] text-[#475569] hover:text-[#0D1B2E]'
                  }`}
                >
                  {sp}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Tombol Kontrol Perekaman */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handlePip}
            className="neu-btn-soft inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-[#0D1B2E] whitespace-nowrap"
          >
            <PictureInPicture2 className="h-4 w-4 text-[#2563EB]" />
            Apungkan di Atas Layar
          </button>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onPauseResume}
              className="neu-btn-soft inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-[#0D1B2E] whitespace-nowrap"
            >
              {state.isPaused ? <Play className="h-4 w-4 text-[#2563EB]" /> : <Pause className="h-4 w-4" />}
              {state.isPaused ? 'Lanjutkan Rekam' : 'Jeda Sebentar'}
            </button>

            <button
              type="button"
              disabled={state.isFinalizing}
              onClick={onStop}
              className="neu-btn-primary inline-flex min-h-[44px] items-center gap-2 rounded-full px-6 py-2.5 text-sm font-semibold whitespace-nowrap disabled:opacity-60"
            >
              <Square className="h-4 w-4 fill-current" />
              {state.isFinalizing ? 'Menyimpan Audio...' : 'Stop & Proses Transkrip'}
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="neu-card p-6 md:p-8">
      <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-[#0D1B2E] tracking-tight">
            Mulai Rekam Rapat Tanpa Bot
          </h2>
          <p className="mt-1 text-sm text-[#475569]">
            Pilih sumber audio sesuai situasi rapat Anda. Hasil suara langsung diproses ke transkrip utuh terlebih dahulu.
          </p>
        </div>
      </div>

      {/* Mode Selector */}
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <button
          type="button"
          onClick={() => setSelectedMode('online')}
          className={`text-left rounded-2xl p-5 transition min-h-[112px] ${
            selectedMode === 'online'
              ? 'bg-[#0D1B2E] text-white shadow-lg'
              : 'neu-btn-soft text-[#0D1B2E]'
          }`}
        >
          <div className="flex items-center justify-between">
            <Laptop className={`h-6 w-6 ${selectedMode === 'online' ? 'text-[#60A5FA]' : 'text-[#2563EB]'}`} />
            <span className={`text-xs font-medium ${selectedMode === 'online' ? 'text-slate-300' : 'text-[#475569]'}`}>
              Desktop
            </span>
          </div>
          <div className="mt-3 text-base font-bold">Rapat Online</div>
          <p className={`mt-1 text-xs leading-relaxed ${selectedMode === 'online' ? 'text-slate-300' : 'text-[#475569]'}`}>
            Tangkap audio tab Zoom, Google Meet, atau Teams digabung dengan mikrofon Anda.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setSelectedMode('in_person')}
          className={`text-left rounded-2xl p-5 transition min-h-[112px] ${
            selectedMode === 'in_person'
              ? 'bg-[#0D1B2E] text-white shadow-lg'
              : 'neu-btn-soft text-[#0D1B2E]'
          }`}
        >
          <div className="flex items-center justify-between">
            <Mic className={`h-6 w-6 ${selectedMode === 'in_person' ? 'text-[#60A5FA]' : 'text-[#2563EB]'}`} />
            <span className={`text-xs font-medium ${selectedMode === 'in_person' ? 'text-slate-300' : 'text-[#475569]'}`}>
              HP & Laptop
            </span>
          </div>
          <div className="mt-3 text-base font-bold">Tatap Muka</div>
          <p className={`mt-1 text-xs leading-relaxed ${selectedMode === 'in_person' ? 'text-slate-300' : 'text-[#475569]'}`}>
            Rekam diskusi langsung di ruangan dengan pengunci layar tetap nyala otomatis.
          </p>
        </button>

        <button
          type="button"
          onClick={() => setSelectedMode('upload')}
          className={`text-left rounded-2xl p-5 transition min-h-[112px] ${
            selectedMode === 'upload'
              ? 'bg-[#0D1B2E] text-white shadow-lg'
              : 'neu-btn-soft text-[#0D1B2E]'
          }`}
        >
          <div className="flex items-center justify-between">
            <Upload className={`h-6 w-6 ${selectedMode === 'upload' ? 'text-[#60A5FA]' : 'text-[#2563EB]'}`} />
            <span className={`text-xs font-medium ${selectedMode === 'upload' ? 'text-slate-300' : 'text-[#475569]'}`}>
              Berkas Audio
            </span>
          </div>
          <div className="mt-3 text-base font-bold">Upload Audio</div>
          <p className={`mt-1 text-xs leading-relaxed ${selectedMode === 'upload' ? 'text-slate-300' : 'text-[#475569]'}`}>
            Ubah rekaman lama (.mp3, .wav, .m4a, .webm, .ogg) menjadi transkrip & notulen.
          </p>
        </button>
      </div>

      {/* Mode Specific Guidance & Title */}
      <div className="mt-6 grid gap-4 md:grid-cols-2 items-start">
        <div>
          <label htmlFor="briefin-title-input" className="block text-xs font-semibold text-[#0D1B2E] mb-2">
            Judul Rapat (Opsional)
          </label>
          <input
            id="briefin-title-input"
            type="text"
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            placeholder="Misal: Review Sprint Produk Q1 dengan Klien"
            className="w-full rounded-2xl px-4 py-3 text-sm text-[#0D1B2E] neu-inset placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
          />
        </div>

        <div className="neu-inset rounded-2xl p-4 text-xs text-[#475569] leading-relaxed">
          {selectedMode === 'online' && (
            <div className="space-y-1.5">
              <div className="font-semibold text-[#0D1B2E]">Petunjuk Sebelum Mulai (Zoom / Meet):</div>
              <p>
                Pilih tab/jendela Zoom atau Meet dan pastikan centang{' '}
                <strong className="text-[#0D1B2E]">Bagikan Audio Tab/Sistem</strong> aktif agar suara lawan bicara ikut terekam.
              </p>
            </div>
          )}

          {selectedMode === 'in_person' && (
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="font-semibold text-[#0D1B2E]">Mode Rapat Ramai / Jarak Jauh</div>
                <p className="mt-0.5">
                  Nonaktifkan peredam bising agresif agar suara rekan di seberang meja tetap terdengar jelas.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={farFieldMic}
                onClick={() => setFarFieldMic((v) => !v)}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                  farFieldMic ? 'bg-[#2563EB]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    farFieldMic ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          )}

          {selectedMode === 'upload' && (
            <div className="space-y-1">
              <div className="font-semibold text-[#0D1B2E]">Format Audio Didukung</div>
              <p>Mendukung berkas .mp3, .wav, .m4a, .webm, dan .ogg. Berkas panjang otomatis dipecah dengan rapi.</p>
            </div>
          )}
        </div>
      </div>

      {/* Pengingat Persetujuan Peserta + Tombol Aksi Utama */}
      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-t border-[#0D1B2E]/8 pt-5">
        <label className="flex items-start gap-2.5 text-xs text-[#475569] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={consentChecked}
            onChange={(e) => setConsentChecked(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded accent-[#2563EB]"
          />
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-[#2563EB] shrink-0" />
            Saya telah memberi tahu peserta rapat bahwa sesi ini direkam untuk keperluan notulen.
          </span>
        </label>

        <div className="flex items-center gap-3">
          <input
            ref={fileInputRef}
            type="file"
            accept=".mp3,.wav,.m4a,.webm,.ogg,audio/*"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={isStarting || isUploading || (requireConsentChecklist && !consentChecked && selectedMode !== 'upload')}
            onClick={handleStart}
            className="neu-btn-primary inline-flex min-h-[48px] items-center justify-center gap-2.5 rounded-full px-7 py-3 text-sm font-bold whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {selectedMode === 'upload' ? (
              <>
                <Upload className="h-4 w-4" />
                {isUploading ? 'Mengunggah Audio...' : 'Pilih Berkas Audio'}
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />
                {isStarting ? 'Menyiapkan Audio...' : 'Mulai Rekam Sekarang'}
              </>
            )}
          </button>
        </div>
      </div>

      {state.errorMsg && (
        <div className="mt-4 flex items-start gap-3 rounded-2xl bg-red-50 border border-red-200 p-4 text-sm text-red-800">
          <AlertCircle className="h-5 w-5 shrink-0 text-red-600 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold">Tidak dapat memulai perekaman</p>
            <p className="mt-0.5 text-xs text-red-700">{state.errorMsg}</p>
          </div>
          <button
            type="button"
            onClick={onClearError}
            className="text-xs font-semibold text-red-700 underline"
          >
            Tutup
          </button>
        </div>
      )}
    </section>
  );
};
