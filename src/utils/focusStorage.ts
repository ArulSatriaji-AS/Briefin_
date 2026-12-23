import type { FocusDailyNote, FocusTask, FocusTimerState } from '../types/briefin';
import {
  deleteLocalFocusTask,
  getLocalFocusNote,
  getLocalFocusTimer,
  listLocalFocusTasks,
  saveLocalFocusNote,
  saveLocalFocusTask,
  saveLocalFocusTimer,
} from './indexedDb';
import { parseSafeJson } from './storageClient';

export function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function formatFocusDateLabel(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

export async function loadFocusTasks(): Promise<FocusTask[]> {
  const local = await listLocalFocusTasks();
  try {
    const res = await fetch('/api/focus/tasks');
    if (!res.ok) return local;
    const { parsed } = await parseSafeJson<{ localOnly?: boolean; tasks?: FocusTask[] }>(res);
    if (!parsed || parsed.localOnly || !Array.isArray(parsed.tasks)) {
      return local;
    }

    const byId = new Map<string, FocusTask>();
    for (const item of parsed.tasks) {
      byId.set(item.id, item);
    }
    for (const loc of local) {
      const remote = byId.get(loc.id);
      if (!remote || new Date(loc.updated_at).getTime() >= new Date(remote.updated_at).getTime()) {
        byId.set(loc.id, loc);
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  } catch {
    return local;
  }
}

export async function persistFocusTask(task: FocusTask): Promise<void> {
  await saveLocalFocusTask(task);
  try {
    await fetch('/api/focus/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(task),
    });
  } catch {
    // Offline-first: tetap tersimpan lokal di IndexedDB
  }
}

export async function removeFocusTask(id: string): Promise<void> {
  await deleteLocalFocusTask(id);
  try {
    await fetch(`/api/focus/tasks?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    // Offline-first: tetap terhapus lokal di IndexedDB
  }
}

export async function loadFocusNote(dateKey: string): Promise<FocusDailyNote> {
  const local = await getLocalFocusNote(dateKey);
  const fallback: FocusDailyNote = local || {
    date_key: dateKey,
    content: '',
    updated_at: new Date().toISOString(),
  };

  try {
    const res = await fetch(`/api/focus/notes?date=${encodeURIComponent(dateKey)}`);
    if (!res.ok) return fallback;
    const { parsed } = await parseSafeJson<{ localOnly?: boolean; note?: FocusDailyNote | null }>(res);
    if (!parsed || parsed.localOnly || !parsed.note) {
      return fallback;
    }
    if (local && new Date(local.updated_at).getTime() > new Date(parsed.note.updated_at).getTime()) {
      return local;
    }
    await saveLocalFocusNote(parsed.note);
    return parsed.note;
  } catch {
    return fallback;
  }
}

export async function persistFocusNote(note: FocusDailyNote): Promise<void> {
  await saveLocalFocusNote(note);
  try {
    await fetch('/api/focus/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(note),
    });
  } catch {
    // Offline-first: tetap tersimpan lokal di IndexedDB
  }
}

export async function loadFocusTimerState(): Promise<FocusTimerState | undefined> {
  return getLocalFocusTimer();
}

export async function persistFocusTimerState(state: FocusTimerState): Promise<void> {
  await saveLocalFocusTimer(state);
}
