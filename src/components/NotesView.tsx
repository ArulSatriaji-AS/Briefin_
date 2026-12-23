import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  List,
  NotebookPen,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { NoteItem } from '../types/briefin';
import { formatNoteTimestamp } from '../utils/notesStorage';

interface NotesViewProps {
  notes: NoteItem[];
  isLoading: boolean;
  selectedNoteId: string | null;
  saveStatus: 'idle' | 'saving' | 'saved';
  onSelectNote: (id: string | null) => Promise<void> | void;
  onCreateNote: (initial?: { title?: string; content?: string }) => Promise<NoteItem>;
  onUpdateNote: (id: string, patch: Partial<Pick<NoteItem, 'title' | 'content'>>) => void;
  onDeleteNote: (id: string) => Promise<void>;
}

export const NotesView: React.FC<NotesViewProps> = ({
  notes,
  isLoading,
  selectedNoteId,
  saveStatus,
  onSelectNote,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileShowEditor, setMobileShowEditor] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const contentRef = useRef<HTMLTextAreaElement | null>(null);

  const selectedNote = useMemo(
    () => notes.find((n) => n.id === selectedNoteId) || null,
    [notes, selectedNoteId]
  );

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter(
      (n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)
    );
  }, [notes, searchQuery]);

  const handleNewNote = async () => {
    setConfirmDeleteId(null);
    await onCreateNote({ title: '', content: '' });
    setMobileShowEditor(true);
  };

  const handleOpenNote = async (id: string) => {
    setConfirmDeleteId(null);
    await onSelectNote(id);
    setMobileShowEditor(true);
  };

  const handleInsertBullet = () => {
    if (!selectedNote) return;
    const el = contentRef.current;
    const current = selectedNote.content;
    if (!el) {
      const next = current.trim().length > 0 ? `${current.replace(/\s+$/, '')}\n- ` : '- ';
      onUpdateNote(selectedNote.id, { content: next });
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const before = current.slice(0, start);
    const after = current.slice(end);
    const prefix = before.length === 0 || before.endsWith('\n') ? '- ' : '\n- ';
    const updated = `${before}${prefix}${after}`;
    onUpdateNote(selectedNote.id, { content: updated });
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = before.length + prefix.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleConfirmDelete = async (id: string) => {
    setConfirmDeleteId(null);
    await onDeleteNote(id);
    setMobileShowEditor(false);
  };

  const statusLabel =
    saveStatus === 'saving'
      ? 'Menyimpan...'
      : saveStatus === 'saved'
      ? 'Tersimpan otomatis'
      : 'Siap diedit';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#0D1B2E] tracking-tight">
            Catatan
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            {notes.length} catatan tersimpan · Sinkronisasi otomatis offline &amp; cloud
          </p>
        </div>

        <button
          type="button"
          onClick={handleNewNote}
          className="neu-btn-primary inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-bold self-start sm:self-auto whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Catatan Baru
        </button>
      </div>

      {/* Responsive Split: Mobile Master-Detail | Tablet 5/7 | Laptop 4/8 */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-12 items-start">
        {/* Daftar Catatan */}
        <section
          className={`neu-card p-4 md:p-5 md:col-span-5 lg:col-span-4 space-y-3.5 ${
            mobileShowEditor ? 'hidden md:block' : 'block'
          }`}
        >
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari judul atau isi catatan..."
              aria-label="Cari catatan"
              className="w-full min-h-[44px] rounded-xl pl-10 pr-9 py-2 text-sm text-[#0D1B2E] neu-inset placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Hapus pencarian"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#0D1B2E]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="space-y-2 max-h-[60vh] md:max-h-[calc(100vh-16rem)] overflow-y-auto pr-0.5">
            {isLoading ? (
              <div className="py-10 text-center text-xs text-[#64748B]">Memuat catatan...</div>
            ) : filteredNotes.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <NotebookPen className="mx-auto h-7 w-7 text-[#94A3B8]" />
                <p className="text-sm font-semibold text-[#0D1B2E]">
                  {searchQuery ? 'Catatan tidak ditemukan' : 'Belum ada catatan'}
                </p>
                <p className="text-xs text-[#64748B]">
                  {searchQuery
                    ? 'Coba kata kunci lain untuk menemukan catatan Anda.'
                    : 'Tekan tombol "Catatan Baru" untuk mulai menulis.'}
                </p>
              </div>
            ) : (
              filteredNotes.map((note) => {
                const isActive = note.id === selectedNoteId;
                const displayTitle = note.title.trim() || 'Tanpa Judul';
                const preview = note.content.replace(/\s+/g, ' ').trim() || 'Belum ada isi catatan...';
                return (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => handleOpenNote(note.id)}
                    className={`w-full text-left rounded-2xl px-3.5 py-3 transition min-h-[68px] ${
                      isActive
                        ? 'bg-[#0D1B2E] text-white shadow-md shadow-[#0D1B2E]/15'
                        : 'bg-[#EEF2F7]/75 text-[#0D1B2E] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold truncate">{displayTitle}</h3>
                    </div>
                    <p
                      className={`mt-1 text-xs line-clamp-2 leading-relaxed ${
                        isActive ? 'text-slate-300' : 'text-[#475569]'
                      }`}
                    >
                      {preview}
                    </p>
                    <div
                      className={`mt-1.5 text-[11px] font-mono-tabular ${
                        isActive ? 'text-slate-400' : 'text-[#64748B]'
                      }`}
                    >
                      {formatNoteTimestamp(note.updated_at)}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Editor Catatan */}
        <section
          className={`neu-card p-5 md:p-6 md:col-span-7 lg:col-span-8 flex flex-col min-h-[420px] md:min-h-[calc(100vh-14rem)] ${
            mobileShowEditor ? 'block' : 'hidden md:flex'
          }`}
        >
          {selectedNote ? (
            <div className="flex flex-1 flex-col gap-4">
              {/* Top Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#0D1B2E]/8">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMobileShowEditor(false)}
                    className="md:hidden neu-btn-soft inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-[#0D1B2E]"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Daftar
                  </button>
                  <span className="text-xs font-medium text-[#64748B]">
                    {statusLabel}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleInsertBullet}
                    className="neu-btn-soft inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-[#0D1B2E] whitespace-nowrap"
                  >
                    <List className="h-3.5 w-3.5 text-[#2563EB]" />
                    Tambah Poin
                  </button>

                  {confirmDeleteId === selectedNote.id ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleConfirmDelete(selectedNote.id)}
                        className="inline-flex min-h-[40px] items-center rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700"
                      >
                        Hapus
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="neu-btn-soft inline-flex min-h-[40px] items-center rounded-xl px-3 text-xs font-semibold text-[#475569]"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selectedNote.id)}
                      aria-label="Hapus catatan"
                      title="Hapus catatan"
                      className="neu-btn-soft inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#64748B] hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Input Judul */}
              <input
                type="text"
                value={selectedNote.title}
                onChange={(e) => onUpdateNote(selectedNote.id, { title: e.target.value })}
                placeholder="Judul catatan..."
                aria-label="Judul catatan"
                className="w-full bg-transparent text-xl md:text-2xl font-bold text-[#0D1B2E] placeholder:text-[#94A3B8] focus:outline-none"
              />

              <div className="text-[11px] text-[#64748B] font-mono-tabular">
                Diperbarui {formatNoteTimestamp(selectedNote.updated_at)}
              </div>

              {/* Isi Catatan */}
              <textarea
                ref={contentRef}
                value={selectedNote.content}
                onChange={(e) => onUpdateNote(selectedNote.id, { content: e.target.value })}
                placeholder={'Tulis ide, poin rapat, atau rencana Anda di sini...\n- Poin pertama\n- Poin kedua'}
                aria-label="Isi catatan"
                className="w-full flex-1 min-h-[260px] rounded-2xl p-4 text-sm md:text-[15px] leading-relaxed text-[#0D1B2E] neu-inset placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 resize-y"
              />
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center text-center py-12 px-4 space-y-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2563EB]/10 text-[#2563EB]">
                <NotebookPen className="h-6 w-6" />
              </div>
              <h2 className="text-base font-bold text-[#0D1B2E]">Pilih atau buat catatan baru</h2>
              <p className="max-w-sm text-xs text-[#475569] leading-relaxed">
                Setiap perubahan disimpan otomatis secara offline di perangkat Anda dan disinkronkan ke cloud saat terhubung.
              </p>
              <button
                type="button"
                onClick={handleNewNote}
                className="neu-btn-primary mt-1 inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-bold"
              >
                <Plus className="h-4 w-4" />
                Buat Catatan Pertama
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
