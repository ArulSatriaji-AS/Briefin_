import React, { useMemo, useState } from 'react';
import { Calendar, ChevronRight, FolderSearch, Mic, Search, Trash2, X } from 'lucide-react';
import type { RecordingMode, RecordingRecord } from '../types/briefin';
import { formatDateId, formatTimeMMSS, getModeLabel } from '../utils/exportHelpers';

interface HistoryViewProps {
  recordings: RecordingRecord[];
  onSelectRecording: (id: string) => void;
  onDeleteRecording: (id: string) => Promise<void>;
  onStartNewRecording: () => void;
}

type DateFilter = 'all' | 'today' | '7d' | '30d';

export const HistoryView: React.FC<HistoryViewProps> = ({
  recordings,
  onSelectRecording,
  onDeleteRecording,
  onStartNewRecording,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | RecordingMode>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    recordings.forEach((r) => r.tags?.forEach((t) => set.add(t)));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [recordings]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const now = Date.now();

    return recordings.filter((rec) => {
      if (modeFilter !== 'all' && rec.mode !== modeFilter) return false;
      if (tagFilter !== 'all' && !rec.tags?.includes(tagFilter)) return false;

      if (dateFilter !== 'all') {
        const createdMs = new Date(rec.created_at).getTime();
        const diffDays = (now - createdMs) / (1000 * 60 * 60 * 24);
        if (dateFilter === 'today' && diffDays > 1) return false;
        if (dateFilter === '7d' && diffDays > 7) return false;
        if (dateFilter === '30d' && diffDays > 30) return false;
      }

      if (!q) return true;
      const inTitle = rec.title.toLowerCase().includes(q);
      const inTags = rec.tags?.some((t) => t.toLowerCase().includes(q));
      const inSummary = rec.summary_preview?.toLowerCase().includes(q);
      const inSegments = rec.segments?.some(
        (s) => s.content.toLowerCase().includes(q) || s.speaker_label.toLowerCase().includes(q)
      );
      return inTitle || inTags || inSummary || inSegments;
    });
  }, [recordings, searchQuery, modeFilter, tagFilter, dateFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[#0D1B2E] tracking-tight">Riwayat Rekaman & Notulen</h1>
          <p className="mt-1 text-sm text-[#475569]">
            Cari judul atau kata di dalam seluruh transkrip rapat Anda kapan saja.
          </p>
        </div>
        <div className="text-xs font-medium text-[#475569] font-mono-tabular">
          {filtered.length} dari {recordings.length} rekaman
        </div>
      </div>

      {/* Filter & Global Search */}
      <div className="neu-card p-5 space-y-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Pencarian global: ketik judul, nama pembicara, atau kata di isi transkrip..."
            className="w-full rounded-2xl py-3 pl-11 pr-10 text-sm text-[#0D1B2E] neu-inset placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0D1B2E]"
              aria-label="Bersihkan pencarian"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Segmented Mode Filter */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl p-1 neu-inset">
            {[
              { id: 'all', label: 'Semua Mode' },
              { id: 'online', label: 'Rapat Online' },
              { id: 'in_person', label: 'Tatap Muka' },
              { id: 'upload', label: 'Upload Audio' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setModeFilter(m.id as 'all' | RecordingMode)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                  modeFilter === m.id
                    ? 'bg-[#0D1B2E] text-white shadow-xs'
                    : 'text-[#475569] hover:text-[#0D1B2E]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filter Tanggal */}
            <div className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 neu-inset text-xs text-[#0D1B2E]">
              <Calendar className="h-3.5 w-3.5 text-[#2563EB]" />
              <select
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value as DateFilter)}
                aria-label="Filter tanggal"
                className="bg-transparent font-medium focus:outline-none"
              >
                <option value="all">Semua Tanggal</option>
                <option value="today">Hari Ini</option>
                <option value="7d">7 Hari Terakhir</option>
                <option value="30d">30 Hari Terakhir</option>
              </select>
            </div>

            {/* Filter Tag */}
            {allTags.length > 0 && (
              <select
                value={tagFilter}
                onChange={(e) => setTagFilter(e.target.value)}
                aria-label="Filter tag"
                className="rounded-xl px-3 py-1.5 neu-inset text-xs font-medium text-[#0D1B2E] focus:outline-none"
              >
                <option value="all">Semua Tag</option>
                {allTags.map((t) => (
                  <option key={t} value={t}>
                    #{t}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {/* Daftar Rekaman */}
      {recordings.length === 0 ? (
        <div className="neu-card p-10 text-center flex flex-col items-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#2563EB]/10 text-[#2563EB]">
            <Mic className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-bold text-[#0D1B2E]">Belum Ada Riwayat Rekaman</h2>
          <p className="mt-1.5 max-w-md text-sm text-[#475569]">
            Mulai rekam rapat Zoom/Meet, diskusi tatap muka, atau unggah berkas suara untuk menghasilkan transkrip otomatis.
          </p>
          <button
            type="button"
            onClick={onStartNewRecording}
            className="mt-5 neu-btn-primary rounded-full px-6 py-2.5 text-sm font-semibold"
          >
            Mulai Rekam Rapat
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="neu-card p-8 text-center">
          <FolderSearch className="mx-auto h-8 w-8 text-[#64748B]" />
          <p className="mt-3 text-sm font-semibold text-[#0D1B2E]">Tidak ada rekaman yang cocok</p>
          <p className="mt-1 text-xs text-[#475569]">Coba ubah kata kunci pencarian atau reset filter mode/tanggal.</p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((rec) => {
            const preview =
              rec.summary_preview ||
              rec.ai_outputs?.find((o) => o.kind === 'summary')?.result_markdown ||
              rec.segments?.[0]?.content ||
              'Belum ada pratinjau transkrip.';

            return (
              <div
                key={rec.id}
                className="neu-card-sm p-5 flex flex-col justify-between gap-3 transition hover:bg-white/70"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onSelectRecording(rec.id)}
                      className="text-left flex-1 min-w-0 group"
                    >
                      <h3 className="text-base font-bold text-[#0D1B2E] group-hover:text-[#2563EB] transition truncate">
                        {rec.title}
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                        <span>{formatDateId(rec.created_at)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-[#2563EB]">{getModeLabel(rec.mode)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">{formatTimeMMSS(rec.duration_sec)}</span>
                      </div>
                    </button>

                    {confirmDeleteId === rec.id ? (
                      <div className="flex items-center gap-1.5 text-xs shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteRecording(rec.id);
                            setConfirmDeleteId(null);
                          }}
                          className="rounded-lg bg-red-600 px-2.5 py-1 font-semibold text-white"
                        >
                          Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg bg-slate-200 px-2 py-1 text-[#0D1B2E]"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(rec.id)}
                        className="p-2 text-[#64748B] hover:text-red-600 rounded-lg"
                        aria-label="Hapus rekaman"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-[#475569]">
                    {preview.replace(/[#*`]/g, '')}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[#0D1B2E]/6">
                  <div className="text-xs text-[#64748B] truncate max-w-[65%]">
                    {rec.tags && rec.tags.length > 0
                      ? rec.tags.map((t) => `#${t}`).join(' · ')
                      : rec.status === 'transcribing'
                      ? 'Sedang memproses transkrip...'
                      : `${rec.segments?.length || 0} segmen transkrip`}
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectRecording(rec.id)}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#2563EB] hover:underline whitespace-nowrap"
                  >
                    Buka Notulen
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
