import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  Copy,
  Download,
  Edit3,
  FileText,
  Printer,
  Share2,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ActionItem,
  AiOutputItem,
  BookmarkCategory,
  BookmarkItem,
  GlossaryTerm,
  RecordingRecord,
} from '../types/briefin';
import {
  buildMarkdownExport,
  buildPlainTextExport,
  buildWhatsAppExport,
  formatDateId,
  formatTimeMMSS,
  getModeLabel,
  triggerFileDownload,
} from '../utils/exportHelpers';
import { resolvePlayableAudioUrl } from '../utils/storageClient';
import { AiAssistantPanel } from './AiAssistantPanel';
import { PrintableMinutes } from './PrintableMinutes';
import { StickyAudioPlayer } from './StickyAudioPlayer';
import { TranscriptView } from './TranscriptView';

interface RecordingDetailViewProps {
  recording: RecordingRecord;
  glossary: GlossaryTerm[];
  isTranscribing: boolean;
  transcribeProgress: string;
  transcribeError: string | null;
  onRetryTranscribe: (forceChunked?: boolean) => void;
  onBack: () => void;
  onPatchRecording: (patch: Partial<RecordingRecord>) => Promise<void>;
  onDeleteAudioOnly: () => Promise<void>;
}

export const RecordingDetailView: React.FC<RecordingDetailViewProps> = ({
  recording,
  glossary,
  isTranscribing,
  transcribeProgress,
  transcribeError,
  onRetryTranscribe,
  onBack,
  onPatchRecording,
  onDeleteAudioOnly,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(recording.duration_sec || 0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(recording.title);
  const [tagInput, setTagInput] = useState('');
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [pendingExplainSelection, setPendingExplainSelection] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<'transcript' | 'ai'>('transcript');
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [bookmarkLabelDraft, setBookmarkLabelDraft] = useState('');
  const [bookmarkCategoryDraft, setBookmarkCategoryDraft] = useState<BookmarkCategory>('catatan');

  useEffect(() => {
    setTitleDraft(recording.title);
    setDuration(recording.duration_sec || 0);
  }, [recording.id, recording.title, recording.duration_sec]);

  useEffect(() => {
    let revokedUrl: string | null = null;
    let mounted = true;
    resolvePlayableAudioUrl(recording).then((url) => {
      if (!mounted) {
        if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
        return;
      }
      if (url?.startsWith('blob:')) revokedUrl = url;
      setAudioUrl(url);
    });
    return () => {
      mounted = false;
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [recording.id, recording.audio_url, recording.is_audio_deleted]);

  const handleTogglePlay = () => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const handleSeek = (sec: number) => {
    const el = audioRef.current;
    const clamped = Math.max(0, Math.min(duration || sec, sec));
    setCurrentTime(clamped);
    if (el) {
      el.currentTime = clamped;
    }
  };

  const handleSeekAndPlay = (sec: number) => {
    handleSeek(sec);
    const el = audioRef.current;
    if (el && audioUrl && el.paused) {
      el.play().catch(() => {});
    }
  };

  const handleSkip = (delta: number) => {
    handleSeek(currentTime + delta);
  };

  const handleChangeRate = (rate: number) => {
    setPlaybackRate(rate);
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
  };

  const handleDownloadAudio = () => {
    if (!audioUrl) return;
    const a = document.createElement('a');
    a.href = audioUrl;
    const ext = recording.mime_type?.includes('mp4')
      ? 'm4a'
      : recording.mime_type?.includes('mpeg')
      ? 'mp3'
      : recording.mime_type?.includes('wav')
      ? 'wav'
      : 'webm';
    a.download = `${recording.title.replace(/[^a-zA-Z0-9-_ ]/g, '').trim() || 'briefin-audio'}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleSaveTitle = async () => {
    setEditingTitle(false);
    if (titleDraft.trim() && titleDraft.trim() !== recording.title) {
      await onPatchRecording({ title: titleDraft.trim() });
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = tagInput.trim();
    if (!clean) return;
    if (!recording.tags.includes(clean)) {
      await onPatchRecording({ tags: [...recording.tags, clean] });
    }
    setTagInput('');
  };

  const handleRemoveTag = async (tag: string) => {
    await onPatchRecording({ tags: recording.tags.filter((t) => t !== tag) });
  };

  const handleUpdateSegmentContent = async (segId: string, newContent: string) => {
    const nextSegs = (recording.segments || []).map((s) =>
      s.id === segId ? { ...s, content: newContent } : s
    );
    await onPatchRecording({ segments: nextSegs });
  };

  const handleRenameSpeakerBulk = async (oldName: string, newName: string) => {
    const nextSegs = (recording.segments || []).map((s) =>
      s.speaker_label === oldName ? { ...s, speaker_label: newName } : s
    );
    await onPatchRecording({ segments: nextSegs });
  };

  const handleAddBookmarkAtCurrent = async () => {
    const newBm: BookmarkItem = {
      id: crypto.randomUUID(),
      recording_id: recording.id,
      timestamp_sec: currentTime,
      label: `Ditandai di ${formatTimeMMSS(currentTime)}`,
      category: 'catatan',
    };
    await onPatchRecording({ bookmarks: [...(recording.bookmarks || []), newBm] });
  };

  const handleStartEditBookmark = (bm: BookmarkItem) => {
    setEditingBookmarkId(bm.id);
    setBookmarkLabelDraft(bm.label || '');
    setBookmarkCategoryDraft(bm.category || 'catatan');
  };

  const handleSaveBookmarkEdit = async (id: string) => {
    const nextBookmarks = (recording.bookmarks || []).map((bm) =>
      bm.id === id
        ? {
            ...bm,
            label: bookmarkLabelDraft.trim(),
            category: bookmarkCategoryDraft,
          }
        : bm
    );
    setEditingBookmarkId(null);
    await onPatchRecording({ bookmarks: nextBookmarks });
  };

  const handleDeleteBookmark = async (id: string) => {
    if (editingBookmarkId === id) {
      setEditingBookmarkId(null);
    }
    const nextBookmarks = (recording.bookmarks || []).filter((bm) => bm.id !== id);
    await onPatchRecording({ bookmarks: nextBookmarks });
  };

  const sortedBookmarks = React.useMemo(
    () => [...(recording.bookmarks || [])].sort((a, b) => a.timestamp_sec - b.timestamp_sec),
    [recording.bookmarks]
  );

  const bookmarkCategoryStyle: Record<BookmarkCategory, { label: string; badgeClass: string }> = {
    keputusan: { label: 'Keputusan', badgeClass: 'bg-[#2563EB]/12 text-[#2563EB]' },
    angka: { label: 'Angka', badgeClass: 'bg-emerald-500/12 text-emerald-700' },
    tugas: { label: 'Tugas', badgeClass: 'bg-violet-500/12 text-violet-700' },
    catatan: { label: 'Catatan', badgeClass: 'bg-amber-500/15 text-amber-800' },
  };

  const handleSaveAiOutput = async (output: AiOutputItem) => {
    const existing = recording.ai_outputs || [];
    // Untuk summary atau simple_explain, gantikan yang lama agar ringkas
    const filtered =
      output.kind === 'summary' || output.kind === 'simple_explain'
        ? existing.filter((o) => o.kind !== output.kind)
        : existing;
    await onPatchRecording({ ai_outputs: [output, ...filtered] });
  };

  const handleUpdateActionItems = async (items: ActionItem[]) => {
    await onPatchRecording({ action_items: items });
  };

  const handleCopyWhatsApp = async () => {
    const text = buildWhatsAppExport(recording);
    await navigator.clipboard.writeText(text);
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 2500);
  };

  return (
    <div className="space-y-5">
      {/* Hidden native audio element driving playback */}
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          preload="metadata"
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setDuration(d);
            }
          }}
          onDurationChange={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) {
              setDuration(d);
            }
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
        />
      )}

      {/* Top Navigation & Export Bar */}
      <div className="no-print flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onBack}
            className="neu-btn-soft mt-0.5 inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl text-[#0D1B2E]"
            aria-label="Kembali"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1">
            {editingTitle ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  autoFocus
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSaveTitle()}
                  className="rounded-xl px-3 py-1.5 text-lg font-bold text-[#0D1B2E] neu-inset focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveTitle}
                  className="rounded-xl bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Simpan
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <h1 className="text-xl md:text-2xl font-bold text-[#0D1B2E] truncate">{recording.title}</h1>
                <button
                  type="button"
                  onClick={() => setEditingTitle(true)}
                  className="text-[#475569] hover:text-[#2563EB] p-1"
                  title="Ubah judul rapat"
                >
                  <Edit3 className="h-4 w-4" />
                </button>
              </div>
            )}

            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#475569]">
              <span>{formatDateId(recording.created_at)}</span>
              <span aria-hidden="true">·</span>
              <span>{getModeLabel(recording.mode)}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">{formatTimeMMSS(duration)}</span>
            </div>
          </div>
        </div>

        {/* 1-Click Exports */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyWhatsApp}
            className="neu-btn-soft inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-[#0D1B2E] whitespace-nowrap"
          >
            {copiedNotice ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5 text-[#2563EB]" />}
            {copiedNotice ? 'Tersalin!' : 'Salin Format WhatsApp'}
          </button>

          <button
            type="button"
            onClick={() =>
              triggerFileDownload(
                `${recording.title.replace(/[^a-zA-Z0-9-_ ]/g, '').trim() || 'notulen'}.md`,
                buildMarkdownExport(recording),
                'text/markdown;charset=utf-8'
              )
            }
            className="neu-btn-soft inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-[#0D1B2E] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-[#2563EB]" />
            Unduh .MD
          </button>

          <button
            type="button"
            onClick={() =>
              triggerFileDownload(
                `${recording.title.replace(/[^a-zA-Z0-9-_ ]/g, '').trim() || 'notulen'}.txt`,
                buildPlainTextExport(recording),
                'text/plain;charset=utf-8'
              )
            }
            className="neu-btn-soft inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-[#0D1B2E] whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-[#475569]" />
            Unduh .TXT
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="neu-btn-soft inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-[#0D1B2E] whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5 text-[#0D1B2E]" />
            Cetak / PDF Notulen
          </button>
        </div>
      </div>

      {/* Tag Rapat */}
      <div className="no-print flex flex-wrap items-center gap-2 text-xs">
        <Tag className="h-3.5 w-3.5 text-[#475569]" />
        {recording.tags.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => handleRemoveTag(t)}
            title="Klik untuk hapus tag"
            className="rounded-lg bg-[#F4F7FB] px-2.5 py-1 font-medium text-[#0D1B2E] shadow-xs hover:text-red-600"
          >
            #{t} ×
          </button>
        ))}
        <form onSubmit={handleAddTag} className="inline-flex items-center gap-1">
          <input
            type="text"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            placeholder="+ Tambah tag..."
            className="w-32 rounded-lg px-2.5 py-1 text-xs text-[#0D1B2E] neu-inset placeholder:text-[#64748B] focus:outline-none"
          />
        </form>
      </div>

      {/* Bagian Atas: Pemutar Audio Sticky */}
      <StickyAudioPlayer
        audioUrl={audioUrl}
        isAudioDeleted={recording.is_audio_deleted === 1}
        currentTime={currentTime}
        duration={duration}
        isPlaying={isPlaying}
        playbackRate={playbackRate}
        bookmarks={recording.bookmarks || []}
        onTogglePlay={handleTogglePlay}
        onSeek={handleSeek}
        onSkip={handleSkip}
        onChangeRate={handleChangeRate}
        onDownloadAudio={handleDownloadAudio}
        onDeleteAudioOnly={onDeleteAudioOnly}
        onAddBookmarkAtCurrent={handleAddBookmarkAtCurrent}
      />

      {/* Daftar Bookmark / Momen Penting */}
      {sortedBookmarks.length > 0 && (
        <section className="no-print neu-card-sm p-4 space-y-3" aria-label="Daftar momen penting">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0D1B2E]">
              <Bookmark className="h-4 w-4 text-amber-500 fill-amber-400/30" />
              <span>Momen Penting ({sortedBookmarks.length})</span>
            </div>
            <span className="text-[11px] text-[#64748B]">
              Klik momen untuk langsung melompat ke menit tersebut
            </span>
          </div>

          <div className="flex flex-wrap gap-2.5">
            {sortedBookmarks.map((bm) => {
              const catInfo = bookmarkCategoryStyle[bm.category] || bookmarkCategoryStyle.catatan;
              const isNearCurrent = Math.abs(currentTime - bm.timestamp_sec) < 2;
              const isEditing = editingBookmarkId === bm.id;

              if (isEditing) {
                return (
                  <div
                    key={bm.id}
                    className="w-full sm:w-auto sm:min-w-[320px] flex-1 rounded-2xl bg-[#EEF2F7] p-3 ring-1 ring-[#2563EB]/35 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular rounded-md bg-[#2563EB] px-2 py-0.5 text-xs font-bold text-white">
                        {formatTimeMMSS(bm.timestamp_sec)}
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {(['keputusan', 'angka', 'tugas', 'catatan'] as BookmarkCategory[]).map((cat) => (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setBookmarkCategoryDraft(cat)}
                            className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold capitalize transition ${
                              bookmarkCategoryDraft === cat
                                ? 'bg-[#0D1B2E] text-white'
                                : 'bg-white text-[#475569] hover:text-[#0D1B2E]'
                            }`}
                          >
                            {cat}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        autoFocus
                        value={bookmarkLabelDraft}
                        onChange={(e) => setBookmarkLabelDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveBookmarkEdit(bm.id);
                          if (e.key === 'Escape') setEditingBookmarkId(null);
                        }}
                        placeholder="Catatan opsional momen ini..."
                        className="flex-1 rounded-xl bg-white px-3 py-1.5 text-xs text-[#0D1B2E] ring-1 ring-[#0D1B2E]/10 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/40"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveBookmarkEdit(bm.id)}
                        title="Simpan catatan"
                        className="inline-flex h-8 items-center gap-1 rounded-xl bg-[#2563EB] px-2.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Simpan
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingBookmarkId(null)}
                        title="Batal"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-white text-[#475569] hover:text-[#0D1B2E]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={bm.id}
                  className={`group inline-flex max-w-full items-center gap-2 rounded-2xl px-3 py-2 text-xs transition ${
                    isNearCurrent
                      ? 'bg-[#2563EB]/10 ring-1 ring-[#2563EB]/40'
                      : 'bg-[#EEF2F7]/85 hover:bg-white shadow-2xs'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSeekAndPlay(bm.timestamp_sec)}
                    title={`Lompat ke ${formatTimeMMSS(bm.timestamp_sec)}`}
                    className="flex min-w-0 items-center gap-2 text-left"
                  >
                    <span
                      className={`font-mono-tabular shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold transition ${
                        isNearCurrent
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-[#0D1B2E]/8 text-[#0D1B2E] group-hover:bg-[#2563EB] group-hover:text-white'
                      }`}
                    >
                      {formatTimeMMSS(bm.timestamp_sec)}
                    </span>
                    <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold ${catInfo.badgeClass}`}>
                      {catInfo.label}
                    </span>
                    {bm.label && (
                      <span className="truncate max-w-[210px] font-medium text-[#1E293B]">
                        {bm.label}
                      </span>
                    )}
                  </button>

                  <div className="ml-0.5 flex shrink-0 items-center gap-0.5 border-l border-[#0D1B2E]/10 pl-1.5">
                    <button
                      type="button"
                      onClick={() => handleStartEditBookmark(bm)}
                      aria-label="Edit catatan momen"
                      title="Edit catatan"
                      className="rounded-lg p-1 text-[#64748B] hover:bg-[#0D1B2E]/8 hover:text-[#2563EB] transition"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteBookmark(bm.id)}
                      aria-label="Hapus tanda momen"
                      title="Hapus tanda"
                      className="rounded-lg p-1 text-[#64748B] hover:bg-red-500/10 hover:text-red-600 transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Mobile Tab Switcher: Transkrip vs Asisten AI */}
      <div className="no-print flex gap-2 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab('transcript')}
          className={`flex-1 min-h-[44px] rounded-xl text-xs font-bold transition ${
            mobileTab === 'transcript' ? 'bg-[#0D1B2E] text-white' : 'neu-btn-soft text-[#475569]'
          }`}
        >
          Transkrip Utuh ({recording.segments?.length || 0})
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('ai')}
          className={`flex-1 min-h-[44px] rounded-xl text-xs font-bold transition ${
            mobileTab === 'ai' ? 'bg-[#2563EB] text-white' : 'neu-btn-soft text-[#475569]'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            <Share2 className="h-3.5 w-3.5" />
            Asisten AI
          </span>
        </button>
      </div>

      {/* Bagian Bawah: Split Transkrip Utuh & Panel Asisten AI */}
      <div className="no-print grid gap-6 lg:grid-cols-12 items-start">
        <div className={`lg:col-span-7 ${mobileTab === 'transcript' ? 'block' : 'hidden lg:block'}`}>
          <TranscriptView
            segments={recording.segments || []}
            currentTime={currentTime}
            isTranscribing={isTranscribing}
            transcribeProgress={transcribeProgress}
            transcribeError={transcribeError}
            onRetryTranscribe={() => onRetryTranscribe(false)}
            onRetryTranscribeChunked={() => onRetryTranscribe(true)}
            onSeekAndPlay={handleSeekAndPlay}
            onUpdateSegmentContent={handleUpdateSegmentContent}
            onRenameSpeakerBulk={handleRenameSpeakerBulk}
            onExplainSelection={(txt) => {
              setPendingExplainSelection(txt);
              setMobileTab('ai');
            }}
          />
        </div>

        <div className={`lg:col-span-5 ${mobileTab === 'ai' ? 'block' : 'hidden lg:block'}`}>
          <AiAssistantPanel
            recording={recording}
            glossary={glossary}
            pendingSelectionText={pendingExplainSelection}
            onClearPendingSelection={() => setPendingExplainSelection(null)}
            onJumpToTime={handleSeekAndPlay}
            onSaveAiOutput={handleSaveAiOutput}
            onUpdateActionItems={handleUpdateActionItems}
          />
        </div>
      </div>

      {/* Cetak Notulen Resmi PDF */}
      <PrintableMinutes recording={recording} />
    </div>
  );
};
