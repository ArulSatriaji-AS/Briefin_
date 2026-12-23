import { useCallback, useEffect, useRef, useState } from 'react';
import type { NoteItem } from '../types/briefin';
import { loadNotes, persistNote, removeNote } from '../utils/notesStorage';

export function useNotes() {
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');

  const notesRef = useRef<NoteItem[]>(notes);
  notesRef.current = notes;

  const saveTimerRef = useRef<number | null>(null);
  const pendingNoteRef = useRef<NoteItem | null>(null);

  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingNoteRef.current;
    if (!pending) return;
    pendingNoteRef.current = null;
    setSaveStatus('saving');
    await persistNote(pending);
    setSaveStatus('saved');
  }, []);

  useEffect(() => {
    let mounted = true;
    loadNotes()
      .then((loaded) => {
        if (!mounted) return;
        setNotes(loaded);
        if (loaded.length > 0) {
          setSelectedNoteId((prev) => prev || loaded[0].id);
        }
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
      if (pendingNoteRef.current) {
        persistNote(pendingNoteRef.current).catch(() => {});
      }
    };
  }, []);

  const selectNote = useCallback(
    async (id: string | null) => {
      await flushPendingSave();
      setSelectedNoteId(id);
      setSaveStatus('idle');
    },
    [flushPendingSave]
  );

  const createNote = useCallback(
    async (initial?: { title?: string; content?: string }): Promise<NoteItem> => {
      await flushPendingSave();
      const now = new Date().toISOString();
      const newNote: NoteItem = {
        id: crypto.randomUUID(),
        title: (initial?.title || '').slice(0, 240),
        content: (initial?.content || '').slice(0, 100_000),
        created_at: now,
        updated_at: now,
      };
      setNotes((prev) => [newNote, ...prev]);
      setSelectedNoteId(newNote.id);
      setSaveStatus('saving');
      await persistNote(newNote);
      setSaveStatus('saved');
      return newNote;
    },
    [flushPendingSave]
  );

  const updateNote = useCallback(
    (id: string, patch: Partial<Pick<NoteItem, 'title' | 'content'>>) => {
      const now = new Date().toISOString();
      let updatedNote: NoteItem | null = null;

      setNotes((prev) => {
        const nextList = prev.map((item) => {
          if (item.id !== id) return item;
          updatedNote = {
            ...item,
            title: patch.title !== undefined ? patch.title.slice(0, 240) : item.title,
            content: patch.content !== undefined ? patch.content.slice(0, 100_000) : item.content,
            updated_at: now,
          };
          return updatedNote;
        });
        return [...nextList].sort(
          (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
        );
      });

      if (!updatedNote) return;
      pendingNoteRef.current = updatedNote;
      setSaveStatus('saving');

      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(async () => {
        const toSave = pendingNoteRef.current;
        pendingNoteRef.current = null;
        if (toSave) {
          await persistNote(toSave);
          setSaveStatus('saved');
        }
      }, 450);
    },
    []
  );

  const deleteNote = useCallback(
    async (id: string) => {
      if (pendingNoteRef.current?.id === id) {
        pendingNoteRef.current = null;
        if (saveTimerRef.current) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
      }
      const remaining = notesRef.current.filter((n) => n.id !== id);
      setNotes(remaining);
      setSelectedNoteId((prev) => (prev === id ? remaining[0]?.id || null : prev));
      setSaveStatus('idle');
      await removeNote(id);
    },
    []
  );

  const appendQuickNote = useCallback(
    async (rawLine: string) => {
      const clean = rawLine.trim();
      if (!clean) return;
      await flushPendingSave();

      const latest = notesRef.current[0];
      if (!latest) {
        const dateLabel = new Intl.DateTimeFormat('id-ID', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }).format(new Date());
        await createNote({
          title: `Catatan Cepat — ${dateLabel}`,
          content: `- ${clean}`,
        });
        return;
      }

      const prefix = latest.content.trim().length > 0 ? `${latest.content.replace(/\s+$/, '')}\n` : '';
      const updated: NoteItem = {
        ...latest,
        content: `${prefix}- ${clean}`.slice(0, 100_000),
        updated_at: new Date().toISOString(),
      };
      setNotes((prev) => [updated, ...prev.filter((n) => n.id !== updated.id)]);
      setSaveStatus('saving');
      await persistNote(updated);
      setSaveStatus('saved');
    },
    [createNote, flushPendingSave]
  );

  return {
    notes,
    isLoading,
    selectedNoteId,
    saveStatus,
    selectNote,
    createNote,
    updateNote,
    deleteNote,
    appendQuickNote,
  };
}
