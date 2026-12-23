import React, { useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  Calendar,
  Check,
  Edit3,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  RotateCcw,
  Square,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import type {
  FocusPriority,
  FocusTask,
  FocusTimerMode,
  FocusTimerPhase,
  FocusTimerState,
} from '../types/briefin';
import { formatTimerHMS } from '../hooks/useFocusEngine';
import { formatFocusDateLabel, getTodayDateKey } from '../utils/focusStorage';

interface FocusViewProps {
  tasks: FocusTask[];
  isLoadingTasks: boolean;
  activeTask: FocusTask | null;
  timer: FocusTimerState;
  displaySeconds: number;
  completionBanner: string | null;
  onDismissCompletionBanner: () => void;
  notifPermission: NotificationPermission | 'unsupported';
  onRequestNotification: () => Promise<NotificationPermission | 'unsupported'>;
  isPipSupported: boolean;
  isPipOpen: boolean;
  onOpenFocusPip: () => Promise<boolean>;
  onAddTask: (input: { title: string; priority: FocusPriority; estimateMin: number }) => Promise<unknown>;
  onUpdateTask: (
    id: string,
    patch: Partial<Pick<FocusTask, 'title' | 'priority' | 'estimate_min' | 'is_done'>>
  ) => Promise<void>;
  onToggleTaskDone: (id: string) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
  onFocusTask: (taskId: string | null) => void;
  onToggleTimer: () => void;
  onResetTimer: () => void;
  onFinishSession: () => void;
  onSwitchMode: (mode: FocusTimerMode) => void;
  onSwitchPhase: (phase: FocusTimerPhase) => void;
  onSetCustomMinutes: (minutes: number) => void;
}

const PRIORITY_META: Record<FocusPriority, { label: string; textClass: string }> = {
  tinggi: { label: 'Prioritas Tinggi', textClass: 'text-rose-700' },
  sedang: { label: 'Prioritas Sedang', textClass: 'text-amber-700' },
  rendah: { label: 'Prioritas Rendah', textClass: 'text-slate-600' },
};

const PRIORITY_ORDER: Record<FocusPriority, number> = {
  tinggi: 0,
  sedang: 1,
  rendah: 2,
};

export const FocusView: React.FC<FocusViewProps> = ({
  tasks,
  isLoadingTasks,
  activeTask,
  timer,
  displaySeconds,
  completionBanner,
  onDismissCompletionBanner,
  notifPermission,
  onRequestNotification,
  isPipSupported,
  isPipOpen,
  onOpenFocusPip,
  onAddTask,
  onUpdateTask,
  onToggleTaskDone,
  onDeleteTask,
  onFocusTask,
  onToggleTimer,
  onResetTimer,
  onFinishSession,
  onSwitchMode,
  onSwitchPhase,
  onSetCustomMinutes,
}) => {
  // Task form state
  const [newTitle, setNewTitle] = useState('');
  const [newPriority, setNewPriority] = useState<FocusPriority>('sedang');
  const [newEstimate, setNewEstimate] = useState('25');
  const [filter, setFilter] = useState<'active' | 'done'>('active');

  // Inline task editing
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editPriority, setEditPriority] = useState<FocusPriority>('sedang');
  const [editEstimate, setEditEstimate] = useState('25');

  const [customMinInput, setCustomMinInput] = useState(String(timer.customMinutes || 30));
  const [pipNote, setPipNote] = useState<string | null>(null);

  const todayKey = getTodayDateKey();

  const activeCount = useMemo(() => tasks.filter((t) => !t.is_done).length, [tasks]);
  const doneCount = useMemo(() => tasks.filter((t) => Boolean(t.is_done)).length, [tasks]);

  const filteredTasks = useMemo(() => {
    const subset = tasks.filter((t) => (filter === 'active' ? !t.is_done : Boolean(t.is_done)));
    return [...subset].sort((a, b) => {
      if (filter === 'active' && PRIORITY_ORDER[a.priority] !== PRIORITY_ORDER[b.priority]) {
        return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [tasks, filter]);

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await onAddTask({
      title: newTitle,
      priority: newPriority,
      estimateMin: Number(newEstimate) || 25,
    });
    setNewTitle('');
    setNewPriority('sedang');
    setNewEstimate('25');
    setFilter('active');
  };

  const handleStartEdit = (task: FocusTask) => {
    setEditingId(task.id);
    setEditTitle(task.title);
    setEditPriority(task.priority);
    setEditEstimate(String(task.estimate_min));
  };

  const handleSaveEdit = async (id: string) => {
    if (!editTitle.trim()) return;
    await onUpdateTask(id, {
      title: editTitle,
      priority: editPriority,
      estimate_min: Number(editEstimate) || 25,
    });
    setEditingId(null);
  };

  const handlePipOpen = async () => {
    const ok = await onOpenFocusPip();
    if (!ok) {
      setPipNote('Jendela mengambang hanya tersedia di Chrome atau Edge desktop terbaru.');
      window.setTimeout(() => setPipNote(null), 3500);
    }
  };

  // Progress ring math
  const radius = 92;
  const circumference = 2 * Math.PI * radius;
  const progressRatio =
    timer.mode === 'stopwatch'
      ? (displaySeconds % 60) / 60
      : timer.durationSec > 0
      ? Math.max(0, Math.min(1, displaySeconds / timer.durationSec))
      : 0;
  const dashOffset = circumference * (1 - progressRatio);

  const todaySessions = timer.sessionsDateKey === todayKey ? timer.completedSessions : 0;

  return (
    <div className="space-y-6">
      {/* Header + Slot Agenda Hari Ini (Fase 2 Google Calendar) */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl md:text-3xl font-extrabold text-[#0D1B2E] tracking-tight">
            Fokus Harian
          </h1>
          <p className="mt-1 text-sm text-[#475569]">
            {formatFocusDateLabel(todayKey)} · {activeCount} tugas aktif · {doneCount} selesai
          </p>
        </div>

        {/* Slot Kesiapan Fase 2: Google Calendar */}
        <div
          className="neu-card-sm flex items-center gap-3 px-4 py-3 text-left lg:max-w-sm"
          aria-label="Slot Agenda Hari Ini Google Calendar"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2563EB]/10 text-[#2563EB] shrink-0">
            <Calendar className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#0D1B2E] truncate">
              Agenda Hari Ini (Google Calendar)
            </div>
            <div className="text-xs text-[#64748B]">
              Segera Terhubung · Sinkronisasi jadwal disiapkan untuk Fase 2
            </div>
          </div>
        </div>
      </div>

      {/* Banner Penyelesaian Timer */}
      {completionBanner && (
        <div className="neu-card-sm flex items-center justify-between gap-3 bg-[#2563EB]/10 px-4 py-3 text-sm text-[#0D1B2E]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bell className="h-4 w-4 text-[#2563EB] shrink-0" />
            <span className="font-medium">{completionBanner}</span>
          </div>
          <button
            type="button"
            onClick={onDismissCompletionBanner}
            aria-label="Tutup pemberitahuan"
            className="rounded-lg p-1 text-[#475569] hover:text-[#0D1B2E] shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Main Split Workspace (Adaptive for Phone, Tablet, and Laptop) */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-12 items-start">
        {/* Kolom Kiri: Focus Timer */}
        <section className="neu-card p-5 md:p-6 md:col-span-5 flex flex-col items-center space-y-5">
          {/* Mode Selector */}
          <div className="w-full grid grid-cols-3 gap-1 rounded-2xl neu-inset p-1">
            {(
              [
                { id: 'pomodoro', label: 'Pomodoro' },
                { id: 'custom', label: 'Kustom' },
                { id: 'stopwatch', label: 'Stopwatch' },
              ] as Array<{ id: FocusTimerMode; label: string }>
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onSwitchMode(m.id)}
                className={`min-h-[40px] rounded-xl px-2 text-xs font-bold transition whitespace-nowrap ${
                  timer.mode === m.id
                    ? 'bg-[#2563EB] text-white shadow-sm shadow-[#2563EB]/25'
                    : 'text-[#475569] hover:text-[#0D1B2E]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Sub-control per mode */}
          {timer.mode === 'pomodoro' && (
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => onSwitchPhase('focus')}
                className={`rounded-xl px-3.5 py-2 font-semibold transition whitespace-nowrap ${
                  timer.phase === 'focus'
                    ? 'bg-[#0D1B2E] text-white'
                    : 'neu-btn-soft text-[#475569]'
                }`}
              >
                Fokus {timer.pomodoroFocusMin} mnt
              </button>
              <button
                type="button"
                onClick={() => onSwitchPhase('break')}
                className={`rounded-xl px-3.5 py-2 font-semibold transition whitespace-nowrap ${
                  timer.phase === 'break'
                    ? 'bg-[#0D1B2E] text-white'
                    : 'neu-btn-soft text-[#475569]'
                }`}
              >
                Istirahat {timer.pomodoroBreakMin} mnt
              </button>
            </div>
          )}

          {timer.mode === 'custom' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onSetCustomMinutes(Number(customMinInput) || 25);
              }}
              className="flex items-center gap-2 text-xs"
            >
              <label htmlFor="focus-custom-min" className="font-semibold text-[#475569]">
                Durasi (menit)
              </label>
              <input
                id="focus-custom-min"
                type="number"
                min={1}
                max={180}
                value={customMinInput}
                onChange={(e) => setCustomMinInput(e.target.value)}
                className="w-20 rounded-xl px-3 py-2 text-center font-mono-tabular text-sm font-bold text-[#0D1B2E] neu-inset focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
              />
              <button
                type="submit"
                className="neu-btn-soft rounded-xl px-3.5 py-2 font-semibold text-[#0D1B2E]"
              >
                Atur
              </button>
            </form>
          )}

          {timer.mode === 'stopwatch' && (
            <p className="text-xs font-medium text-[#475569]">
              Hitung maju akurat berbasis timestamp perangkat
            </p>
          )}

          {/* Circular Progress Dial */}
          <div className="relative flex h-56 w-56 items-center justify-center">
            <svg className="h-full w-full -rotate-90" viewBox="0 0 220 220" aria-hidden="true">
              <circle
                cx="110"
                cy="110"
                r={radius}
                fill="none"
                stroke="#DCE4EF"
                strokeWidth="12"
              />
              <circle
                cx="110"
                cy="110"
                r={radius}
                fill="none"
                stroke="#2563EB"
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-[stroke-dashoffset] duration-300 ease-linear"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
              <span className="font-mono-tabular text-4xl font-bold tracking-tight text-[#0D1B2E]">
                {formatTimerHMS(displaySeconds)}
              </span>
              <span className="mt-1.5 text-xs font-medium text-[#475569]">
                {timer.mode === 'stopwatch'
                  ? timer.isRunning
                    ? 'Berjalan'
                    : 'Stopwatch'
                  : timer.phase === 'break'
                  ? 'Waktu Istirahat'
                  : `Sesi hari ini: ${todaySessions}`}
              </span>
            </div>
          </div>

          {/* Active Focused Task */}
          <div className="w-full rounded-2xl neu-inset px-4 py-3 text-center">
            {activeTask ? (
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 text-left">
                  <Target className="h-4 w-4 text-[#2563EB] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#0D1B2E] truncate">{activeTask.title}</div>
                    <div className="text-[11px] text-[#64748B]">
                      {PRIORITY_META[activeTask.priority].label} · {activeTask.estimate_min} mnt
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onFocusTask(null)}
                  title="Lepas tugas aktif"
                  aria-label="Lepas tugas aktif"
                  className="rounded-lg p-1.5 text-[#64748B] hover:text-[#0D1B2E] shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <p className="text-xs text-[#64748B]">
                Pilih tombol &ldquo;Fokuskan&rdquo; pada tugas untuk mengaitkannya ke timer.
              </p>
            )}
          </div>

          {/* Main Timer Buttons */}
          <div className="w-full flex items-center gap-2.5">
            <button
              type="button"
              onClick={onToggleTimer}
              className="neu-btn-primary flex-1 min-h-[48px] inline-flex items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold"
            >
              {timer.isRunning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {timer.isRunning ? 'Jeda' : 'Mulai Fokus'}
            </button>

            <button
              type="button"
              onClick={onResetTimer}
              aria-label="Reset timer"
              title="Reset timer"
              className="neu-btn-soft min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-2xl text-[#0D1B2E]"
            >
              <RotateCcw className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onFinishSession}
              aria-label="Selesaikan sesi"
              title="Selesaikan sesi"
              className="neu-btn-soft min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-2xl text-[#0D1B2E]"
            >
              <Square className="h-4 w-4 fill-current" />
            </button>
          </div>

          {/* Secondary Controls: Notification + Desktop PiP */}
          <div className="w-full flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#0D1B2E]/8 text-xs">
            <button
              type="button"
              onClick={onRequestNotification}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-semibold transition ${
                notifPermission === 'granted'
                  ? 'text-emerald-700 bg-emerald-500/10'
                  : 'text-[#475569] hover:text-[#0D1B2E]'
              }`}
            >
              {notifPermission === 'granted' ? (
                <>
                  <Bell className="h-3.5 w-3.5" />
                  Notifikasi Aktif
                </>
              ) : notifPermission === 'denied' ? (
                <>
                  <BellOff className="h-3.5 w-3.5" />
                  Notifikasi Diblokir
                </>
              ) : notifPermission === 'unsupported' ? (
                <>
                  <BellOff className="h-3.5 w-3.5" />
                  Browser Tanpa Notifikasi
                </>
              ) : (
                <>
                  <Bell className="h-3.5 w-3.5" />
                  Aktifkan Notifikasi
                </>
              )}
            </button>

            {isPipSupported && (
              <button
                type="button"
                onClick={handlePipOpen}
                className="hidden lg:inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-semibold text-[#2563EB] hover:bg-[#2563EB]/10 transition"
              >
                <PictureInPicture2 className="h-3.5 w-3.5" />
                {isPipOpen ? 'PiP Terbuka' : 'Apungkan'}
              </button>
            )}
          </div>

          {pipNote && (
            <p className="w-full rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">{pipNote}</p>
          )}
        </section>

        {/* Kolom Kanan: To-do List */}
        <div className="md:col-span-7 space-y-6">
          {/* To-do List */}
          <section className="neu-card p-5 md:p-6 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-bold text-[#0D1B2E]">Daftar Tugas</h2>
                <p className="text-xs text-[#475569]">
                  Tentukan prioritas dan estimasi menit, lalu klik &ldquo;Fokuskan&rdquo; untuk memulai.
                </p>
              </div>

              <div className="inline-flex items-center gap-1 rounded-xl neu-inset p-1 self-start">
                <button
                  type="button"
                  onClick={() => setFilter('active')}
                  className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition whitespace-nowrap ${
                    filter === 'active'
                      ? 'bg-[#FFFFFF] text-[#0D1B2E] shadow-xs'
                      : 'text-[#475569] hover:text-[#0D1B2E]'
                  }`}
                >
                  Aktif ({activeCount})
                </button>
                <button
                  type="button"
                  onClick={() => setFilter('done')}
                  className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition whitespace-nowrap ${
                    filter === 'done'
                      ? 'bg-[#FFFFFF] text-[#0D1B2E] shadow-xs'
                      : 'text-[#475569] hover:text-[#0D1B2E]'
                  }`}
                >
                  Selesai ({doneCount})
                </button>
              </div>
            </div>

            {/* Form Tambah Tugas */}
            <form onSubmit={handleAddSubmit} className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Tambahkan tugas baru hari ini..."
                className="sm:col-span-6 min-h-[44px] rounded-xl px-3.5 py-2 text-sm text-[#0D1B2E] neu-inset placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
              />
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as FocusPriority)}
                aria-label="Prioritas tugas"
                className="sm:col-span-2 min-h-[44px] rounded-xl px-2.5 py-2 text-xs font-semibold text-[#0D1B2E] neu-inset focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
              >
                <option value="tinggi">Tinggi</option>
                <option value="sedang">Sedang</option>
                <option value="rendah">Rendah</option>
              </select>
              <div className="sm:col-span-2 relative flex items-center">
                <input
                  type="number"
                  min={1}
                  max={480}
                  value={newEstimate}
                  onChange={(e) => setNewEstimate(e.target.value)}
                  aria-label="Estimasi durasi menit"
                  className="w-full min-h-[44px] rounded-xl pl-3 pr-9 py-2 text-sm font-mono-tabular text-[#0D1B2E] neu-inset focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
                />
                <span className="pointer-events-none absolute right-2.5 text-[11px] font-medium text-[#64748B]">
                  mnt
                </span>
              </div>
              <button
                type="submit"
                className="sm:col-span-2 neu-btn-primary min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                Tambah
              </button>
            </form>

            {/* List Tugas */}
            <div className="divide-y divide-[#0D1B2E]/8">
              {isLoadingTasks ? (
                <div className="py-8 text-center text-xs text-[#64748B]">Memuat daftar tugas...</div>
              ) : filteredTasks.length === 0 ? (
                <div className="py-8 text-center space-y-1">
                  <p className="text-sm font-semibold text-[#0D1B2E]">
                    {filter === 'active' ? 'Belum ada tugas aktif' : 'Belum ada tugas yang selesai'}
                  </p>
                  <p className="text-xs text-[#64748B]">
                    {filter === 'active'
                      ? 'Tuliskan target utama Anda di atas untuk mulai sesi fokus.'
                      : 'Tugas yang Anda centang akan muncul di sini.'}
                  </p>
                </div>
              ) : (
                filteredTasks.map((task) => {
                  const isFocused = activeTask?.id === task.id;
                  const isEditing = editingId === task.id;
                  const pMeta = PRIORITY_META[task.priority];

                  if (isEditing) {
                    return (
                      <div key={task.id} className="py-3 space-y-2.5">
                        <input
                          type="text"
                          autoFocus
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveEdit(task.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="w-full min-h-[42px] rounded-xl px-3 py-2 text-sm text-[#0D1B2E] neu-inset focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={editPriority}
                            onChange={(e) => setEditPriority(e.target.value as FocusPriority)}
                            className="min-h-[38px] rounded-xl px-2.5 text-xs font-semibold text-[#0D1B2E] neu-inset"
                          >
                            <option value="tinggi">Tinggi</option>
                            <option value="sedang">Sedang</option>
                            <option value="rendah">Rendah</option>
                          </select>
                          <input
                            type="number"
                            min={1}
                            max={480}
                            value={editEstimate}
                            onChange={(e) => setEditEstimate(e.target.value)}
                            className="w-20 min-h-[38px] rounded-xl px-2.5 text-center text-xs font-mono-tabular text-[#0D1B2E] neu-inset"
                          />
                          <span className="text-xs text-[#64748B]">menit</span>
                          <div className="ml-auto flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(task.id)}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#2563EB] px-3 text-xs font-semibold text-white"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="inline-flex min-h-[38px] items-center justify-center rounded-xl neu-btn-soft px-3 text-xs font-semibold text-[#475569]"
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={task.id}
                      className={`flex flex-col gap-2.5 py-3.5 sm:flex-row sm:items-center sm:justify-between transition-colors ${
                        isFocused ? 'rounded-2xl bg-[#2563EB]/8 px-3 -mx-3' : ''
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => onToggleTaskDone(task.id)}
                          aria-label={task.is_done ? 'Tandai belum selesai' : 'Tandai selesai'}
                          className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition ${
                            task.is_done
                              ? 'bg-[#2563EB] text-white'
                              : 'neu-inset text-transparent hover:text-[#2563EB]/60'
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>

                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm font-semibold break-words ${
                              task.is_done ? 'line-through text-[#64748B]' : 'text-[#0D1B2E]'
                            }`}
                          >
                            {task.title}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#64748B]">
                            <span className={`font-semibold ${pMeta.textClass}`}>{pMeta.label}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">{task.estimate_min} menit</span>
                            {isFocused && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-[#2563EB]">Sedang difokuskan</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 self-end sm:self-center shrink-0">
                        {!task.is_done && (
                          <button
                            type="button"
                            onClick={() => onFocusTask(task.id)}
                            className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                              isFocused
                                ? 'bg-[#0D1B2E] text-white'
                                : 'neu-btn-soft text-[#2563EB] hover:bg-[#2563EB] hover:text-white'
                            }`}
                          >
                            <Target className="h-3.5 w-3.5" />
                            {isFocused ? 'Aktif' : 'Fokuskan'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleStartEdit(task)}
                          aria-label="Edit tugas"
                          title="Edit tugas"
                          className="flex h-9 w-9 items-center justify-center rounded-xl text-[#64748B] hover:bg-white hover:text-[#0D1B2E] transition"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTask(task.id)}
                          aria-label="Hapus tugas"
                          title="Hapus tugas"
                          className="flex h-9 w-9 items-center justify-center rounded-xl text-[#64748B] hover:bg-rose-50 hover:text-rose-600 transition"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
