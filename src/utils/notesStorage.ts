import type { NoteItem } from '../types/briefin';
import { deleteLocalNote, listLocalNotes, saveLocalNote } from './indexedDb';
import { parseSafeJson } from './storageClient';

export async function loadNotes(): Promise<NoteItem[]> {
  const local = await listLocalNotes();
  try {
    const res = await fetch('/api/notes');
    if (!res.ok) return local;
    const { parsed } = await parseSafeJson<{ localOnly?: boolean; notes?: NoteItem[] }>(res);
    if (!parsed || parsed.localOnly || !Array.isArray(parsed.notes)) {
      return local;
    }

    const byId = new Map<string, NoteItem>();
    for (const remote of parsed.notes) {
      byId.set(remote.id, remote);
    }

    for (const loc of local) {
      const remote = byId.get(loc.id);
      if (!remote || new Date(loc.updated_at).getTime() >= new Date(remote.updated_at).getTime()) {
        byId.set(loc.id, loc);
      }
    }

    const merged = Array.from(byId.values()).sort(
      (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
    );

    // Cache remote-newer notes locally for offline availability
    for (const item of merged) {
      const locMatch = local.find((l) => l.id === item.id);
      if (!locMatch || new Date(item.updated_at).getTime() > new Date(locMatch.updated_at).getTime()) {
        await saveLocalNote(item);
      }
    }

    return merged;
  } catch {
    return local;
  }
}

export async function persistNote(note: NoteItem): Promise<void> {
  await saveLocalNote(note);
  try {
    await fetch('/api/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(note),
    });
  } catch {
    // Offline-first: tetap aman tersimpan di IndexedDB
  }
}

export async function removeNote(id: string): Promise<void> {
  await deleteLocalNote(id);
  try {
    await fetch(`/api/notes?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    // Offline-first: tetap terhapus lokal di IndexedDB
  }
}

export function formatNoteTimestamp(iso: string): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return '';
  }
}
