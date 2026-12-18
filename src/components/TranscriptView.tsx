import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Edit3,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  UserPen,
  X,
} from 'lucide-react';
import type { TranscriptSegment } from '../types/briefin';
import { formatTimeMMSS } from '../utils/exportHelpers';

interface TranscriptViewProps {
  segments: TranscriptSegment[];
  currentTime: number;
  isTranscribing: boolean;
  transcribeProgress: string;
  transcribeError: string | null;
  onRetryTranscribe: () => void;
  onRetryTranscribeChunked?: () => void;
  onSeekAndPlay: (seconds: number) => void;
  onUpdateSegmentContent: (segmentId: string, newContent: string) => void;
  onRenameSpeakerBulk: (oldName: string, newName: string) => void;
  onExplainSelection: (selectedText: string) => void;
}

export const TranscriptView: React.FC<TranscriptViewProps> = ({
  segments,
  currentTime,
  isTranscribing,
  transcribeProgress,
  transcribeError,
  onRetryTranscribe,
  onRetryTranscribeChunked,
  onSeekAndPlay,
  onUpdateSegmentContent,
  onRenameSpeakerBulk,
  onExplainSelection,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingSegId, setEditingSegId] = useState<string | null>(null);
  const [draftContent, setDraftContent] = useState('');
  const [renamingSpeaker, setRenamingSpeaker] = useState<string | null>(null);
  const [speakerDraft, setSpeakerDraft] = useState('');
  const [selectedSnippet, setSelectedSnippet] = useState('');
  const [autoFollow, setAutoFollow] = useState(true);

  const activeRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeSegmentId = React.useMemo(() => {
    for (const seg of segments) {
      if (currentTime >= seg.start_sec && currentTime <= seg.end_sec + 0.3) {
        return seg.id;
      }
    }
    return null;
  }, [segments, currentTime]);

  useEffect(() => {
    if (autoFollow && activeRef.current) {
      activeRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeSegmentId, autoFollow]);

  const filteredSegments = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return segments;
    return segments.filter(
      (s) => s.content.toLowerCase().includes(q) || s.speaker_label.toLowerCase().includes(q)
    );
  }, [segments, searchQuery]);

  const handleTextSelection = () => {
    const sel = window.getSelection()?.toString().trim() || '';
    if (sel.length >= 6) {
      setSelectedSnippet(sel);
    } else {
      setSelectedSnippet('');
    }
  };

  const handleSaveSegment = (id: string) => {
    if (draftContent.trim()) {
      onUpdateSegmentContent(id, draftContent.trim());
    }
    setEditingSegId(null);
  };

  const handleSubmitSpeakerRename = (e: React.FormEvent) => {
    e.preventDefault();
    if (renamingSpeaker && speakerDraft.trim()) {
      onRenameSpeakerBulk(renamingSpeaker, speakerDraft.trim());
    }
    setRenamingSpeaker(null);
    setSpeakerDraft('');
  };

  return (
    <div className="neu-card p-5 md:p-6 flex flex-col">
      {/* Header & Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-[#0D1B2E]/8 pb-4">
        <div>
          <h3 className="text-lg font-bold text-[#0D1B2E]">Transkrip Utuh Rapat</h3>
          <p className="text-xs text-[#475569]">
            Klik waktu/kalimat untuk melompat ke audio, klik nama pembicara untuk ubah massal, atau sorot teks untuk tanya AI.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoFollow((v) => !v)}
            className={`rounded-xl px-3 py-2 text-xs font-semibold transition whitespace-nowrap ${
              autoFollow ? 'bg-[#2563EB]/10 text-[#2563EB]' : 'neu-btn-soft text-[#475569]'
            }`}
          >
            {autoFollow ? 'Ikuti Audio: Aktif' : 'Ikuti Audio: Mati'}
          </button>
        </div>
      </div>

      {/* Pencarian & Aksi Seleksi Teks */}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari kata atau nama pembicara di transkrip..."
            className="w-full rounded-xl py-2.5 pl-10 pr-9 text-sm text-[#0D1B2E] neu-inset placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0D1B2E]"
              aria-label="Hapus pencarian"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {selectedSnippet && (
          <button
            type="button"
            onClick={() => {
              onExplainSelection(selectedSnippet);
              setSelectedSnippet('');
            }}
            className="neu-btn-primary inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Jelaskan Bagian Ini
          </button>
        )}
      </div>

      {/* Rename Speaker Inline Banner */}
      {renamingSpeaker && (
        <form
          onSubmit={handleSubmitSpeakerRename}
          className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl bg-[#0D1B2E] p-3 text-white"
        >
          <UserPen className="h-4 w-4 text-[#60A5FA]" />
          <span className="text-xs">
            Ubah semua <strong>{renamingSpeaker}</strong> menjadi:
          </span>
          <input
            type="text"
            autoFocus
            value={speakerDraft}
            onChange={(e) => setSpeakerDraft(e.target.value)}
            placeholder="Misal: Rani - Klien"
            className="flex-1 min-w-[160px] rounded-lg bg-white/10 px-3 py-1.5 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563EB]"
          />
          <button type="submit" className="rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold">
            Simpan Semua
          </button>
          <button
            type="button"
            onClick={() => setRenamingSpeaker(null)}
            className="rounded-lg bg-white/10 px-3 py-1.5 text-xs text-slate-200"
          >
            Batal
          </button>
        </form>
      )}

      {/* Status Transkripsi atau Error */}
      {isTranscribing && (
        <div className="mt-6 flex items-center gap-3 rounded-2xl neu-inset p-5">
          <Loader2 className="h-5 w-5 animate-spin text-[#2563EB] shrink-0" />
          <div>
            <div className="text-sm font-semibold text-[#0D1B2E]">
              {transcribeProgress || 'Sedang menyusun transkrip utuh...'}
            </div>
            <div className="text-xs text-[#475569]">
              Audio Anda diproses ke teks Indonesia–Inggris beserta pemisahan pembicara.
            </div>
          </div>
        </div>
      )}

      {transcribeError && !isTranscribing && (
        <div className="mt-5 flex flex-col gap-3 rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
            <div>
              <div className="font-semibold">Proses transkripsi terhenti sementara</div>
              <p className="mt-0.5 text-xs text-amber-800">{transcribeError}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onRetryTranscribe}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Coba Transkripsi Lagi
            </button>
            {onRetryTranscribeChunked && (
              <button
                type="button"
                onClick={onRetryTranscribeChunked}
                className="inline-flex items-center gap-1.5 rounded-full bg-white border border-amber-300 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Proses Mode Potongan Audio
              </button>
            )}
          </div>
        </div>
      )}

      {/* Daftar Segmen Transkrip */}
      <div
        ref={containerRef}
        onMouseUp={handleTextSelection}
        onKeyUp={handleTextSelection}
        className="mt-4 space-y-2.5"
      >
        {!isTranscribing && segments.length === 0 && !transcribeError && (
          <div className="rounded-2xl neu-inset p-8 text-center">
            <p className="text-sm font-semibold text-[#0D1B2E]">Belum ada segmen transkrip</p>
            <p className="mt-1 text-xs text-[#475569]">
              Tekan tombol di bawah jika Anda ingin memulai atau mengulang proses transkripsi audio ini.
            </p>
            <button
              type="button"
              onClick={onRetryTranscribe}
              className="mt-4 neu-btn-primary inline-flex items-center gap-2 rounded-full px-5 py-2 text-xs font-semibold"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Transkripsikan Audio
            </button>
          </div>
        )}

        {filteredSegments.map((seg) => {
          const isActive = seg.id === activeSegmentId;
          const isEditing = editingSegId === seg.id;

          return (
            <div
              key={seg.id}
              ref={isActive ? activeRef : undefined}
              className={`group rounded-2xl p-4 transition-colors ${
                isActive
                  ? 'bg-[#2563EB]/10 ring-1 ring-[#2563EB]/30'
                  : 'bg-[#EEF2F7]/65 hover:bg-[#FFFFFF]/80'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onSeekAndPlay(seg.start_sec)}
                    className={`font-mono-tabular text-xs font-bold px-2 py-0.5 rounded-md transition ${
                      isActive
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-[#0D1B2E]/8 text-[#2563EB] hover:bg-[#2563EB] hover:text-white'
                    }`}
                    title="Putar dari detik ini"
                  >
                    {formatTimeMMSS(seg.start_sec)}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRenamingSpeaker(seg.speaker_label);
                      setSpeakerDraft(seg.speaker_label);
                    }}
                    className="text-xs font-bold text-[#0D1B2E] hover:text-[#2563EB] underline decoration-dotted underline-offset-2 transition"
                    title="Klik untuk ganti nama pembicara di seluruh rapat"
                  >
                    {seg.speaker_label}
                  </button>
                </div>

                {!isEditing && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSegId(seg.id);
                      setDraftContent(seg.content);
                    }}
                    className="opacity-70 group-hover:opacity-100 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[#475569] hover:text-[#0D1B2E] transition"
                  >
                    <Edit3 className="h-3 w-3" />
                    Edit
                  </button>
                )}
              </div>

              {isEditing ? (
                <div className="space-y-2 mt-2">
                  <textarea
                    rows={3}
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    className="w-full rounded-xl bg-white p-3 text-sm text-[#0D1B2E] ring-1 ring-[#2563EB]/40 focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingSegId(null)}
                      className="rounded-lg px-3 py-1.5 text-xs font-medium text-[#475569] hover:bg-slate-200"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveSegment(seg.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Simpan
                    </button>
                  </div>
                </div>
              ) : (
                <p
                  onClick={() => onSeekAndPlay(seg.start_sec)}
                  className="cursor-pointer text-sm leading-relaxed text-[#1E293B]"
                >
                  {seg.content}
                </p>
              )}
            </div>
          );
        })}

        {searchQuery && filteredSegments.length === 0 && segments.length > 0 && (
          <div className="rounded-2xl neu-inset p-6 text-center text-xs text-[#475569]">
            Tidak ditemukan kata &ldquo;{searchQuery}&rdquo; pada transkrip ini.
          </div>
        )}
      </div>
    </div>
  );
};
