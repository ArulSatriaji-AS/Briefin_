import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  FocusDailyNote,
  FocusPriority,
  FocusTask,
  FocusTimerMode,
  FocusTimerPhase,
  FocusTimerState,
} from '../types/briefin';
import {
  getNotificationPermissionState,
  playGentleFocusChime,
  requestFocusNotificationPermission,
  sendFocusNotification,
} from '../utils/focusAudio';
import {
  getTodayDateKey,
  loadFocusNote,
  loadFocusTasks,
  loadFocusTimerState,
  persistFocusNote,
  persistFocusTask,
  persistFocusTimerState,
  removeFocusTask,
} from '../utils/focusStorage';

const DEFAULT_DOCUMENT_TITLE = 'Briefin — Rekam Jernih, Paham Cepat';

function createInitialTimerState(): FocusTimerState {
  const today = getTodayDateKey();
  return {
    mode: 'pomodoro',
    phase: 'focus',
    isRunning: false,
    durationSec: 25 * 60,
    customMinutes: 30,
    pomodoroFocusMin: 25,
    pomodoroBreakMin: 5,
    remainingSec: 25 * 60,
    elapsedSec: 0,
    targetEndMs: null,
    startedAtMs: null,
    activeTaskId: null,
    completedSessions: 0,
    sessionsDateKey: today,
    updatedAt: new Date().toISOString(),
  };
}

export function formatTimerHMS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function useFocusEngine() {
  const [tasks, setTasks] = useState<FocusTask[]>([]);
  const [isLoadingTasks, setIsLoadingTasks] = useState(true);

  const [noteDateKey, setNoteDateKey] = useState<string>(() => getTodayDateKey());
  const [dailyNote, setDailyNote] = useState<FocusDailyNote>(() => ({
    date_key: getTodayDateKey(),
    content: '',
    updated_at: new Date().toISOString(),
  }));
  const [noteSaveStatus, setNoteSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');

  const [timer, setTimer] = useState<FocusTimerState>(createInitialTimerState);
  const [displaySeconds, setDisplaySeconds] = useState<number>(25 * 60);
  const [completionBanner, setCompletionBanner] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermissionState()
  );
  const [isPipSupported] = useState<boolean>(
    () => typeof window !== 'undefined' && 'documentPictureInPicture' in window
  );
  const [isPipOpen, setIsPipOpen] = useState(false);

  const timerRef = useRef<FocusTimerState>(timer);
  timerRef.current = timer;

  const tasksRef = useRef<FocusTask[]>(tasks);
  tasksRef.current = tasks;

  const dailyNoteRef = useRef<FocusDailyNote>(dailyNote);
  dailyNoteRef.current = dailyNote;

  const noteDateRef = useRef<string>(noteDateKey);
  noteDateRef.current = noteDateKey;

  const noteSaveDebounceRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const pipWindowRef = useRef<Window | null>(null);
  const completionLockRef = useRef<boolean>(false);

  const commitTimer = useCallback((next: FocusTimerState) => {
    const stamped: FocusTimerState = { ...next, updatedAt: new Date().toISOString() };
    timerRef.current = stamped;
    setTimer(stamped);
    persistFocusTimerState(stamped).catch(() => {});
  }, []);

  const showCompletionNotice = useCallback((msg: string) => {
    setCompletionBanner(msg);
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setCompletionBanner(null), 6000);
  }, []);

  const computeLiveSeconds = useCallback((state: FocusTimerState): number => {
    if (state.mode === 'stopwatch') {
      if (state.isRunning && state.startedAtMs !== null) {
        return Math.max(0, Math.floor((Date.now() - state.startedAtMs) / 1000));
      }
      return Math.max(0, state.elapsedSec);
    }
    if (state.isRunning && state.targetEndMs !== null) {
      return Math.max(0, Math.ceil((state.targetEndMs - Date.now()) / 1000));
    }
    return Math.max(0, state.remainingSec);
  }, []);

  const handleCountdownComplete = useCallback(
    (state: FocusTimerState) => {
      if (completionLockRef.current) return;
      completionLockRef.current = true;

      playGentleFocusChime();
      const today = getTodayDateKey();
      const currentSessions = state.sessionsDateKey === today ? state.completedSessions : 0;
      const activeTaskObj = state.activeTaskId
        ? tasksRef.current.find((t) => t.id === state.activeTaskId)
        : undefined;

      if (state.mode === 'pomodoro' && state.phase === 'focus') {
        const nextBreakSec = state.pomodoroBreakMin * 60;
        const nextState: FocusTimerState = {
          ...state,
          phase: 'break',
          isRunning: false,
          durationSec: nextBreakSec,
          remainingSec: nextBreakSec,
          targetEndMs: null,
          completedSessions: currentSessions + 1,
          sessionsDateKey: today,
        };
        commitTimer(nextState);
        setDisplaySeconds(nextBreakSec);
        const bodyText = activeTaskObj
          ? `Fokus "${activeTaskObj.title}" selesai. Saatnya istirahat ${state.pomodoroBreakMin} menit.`
          : `Sesi fokus selesai. Saatnya istirahat ${state.pomodoroBreakMin} menit.`;
        sendFocusNotification('Sesi Fokus Selesai', bodyText);
        showCompletionNotice(bodyText);
      } else if (state.mode === 'pomodoro' && state.phase === 'break') {
        const nextFocusSec = state.pomodoroFocusMin * 60;
        const nextState: FocusTimerState = {
          ...state,
          phase: 'focus',
          isRunning: false,
          durationSec: nextFocusSec,
          remainingSec: nextFocusSec,
          targetEndMs: null,
          sessionsDateKey: today,
        };
        commitTimer(nextState);
        setDisplaySeconds(nextFocusSec);
        const bodyText = 'Waktu istirahat selesai. Siap lanjut fokus?';
        sendFocusNotification('Waktu Istirahat Selesai', bodyText);
        showCompletionNotice(bodyText);
      } else {
        const resetSec = Math.max(60, state.customMinutes * 60);
        const nextState: FocusTimerState = {
          ...state,
          isRunning: false,
          durationSec: resetSec,
          remainingSec: 0,
          targetEndMs: null,
          completedSessions: currentSessions + 1,
          sessionsDateKey: today,
        };
        commitTimer(nextState);
        setDisplaySeconds(0);
        const bodyText = activeTaskObj
          ? `Timer untuk "${activeTaskObj.title}" telah selesai.`
          : 'Waktu fokus kustom telah selesai.';
        sendFocusNotification('Timer Selesai', bodyText);
        showCompletionNotice(bodyText);
      }

      window.setTimeout(() => {
        completionLockRef.current = false;
      }, 400);
    },
    [commitTimer, showCompletionNotice]
  );

  // Load initial tasks + timer state from IndexedDB / Turso
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [loadedTasks, loadedTimer] = await Promise.all([
          loadFocusTasks(),
          loadFocusTimerState(),
        ]);
        if (!mounted) return;
        setTasks(loadedTasks);
        setIsLoadingTasks(false);

        if (loadedTimer) {
          const today = getTodayDateKey();
          const hydrated: FocusTimerState = {
            ...createInitialTimerState(),
            ...loadedTimer,
            completedSessions:
              loadedTimer.sessionsDateKey === today ? loadedTimer.completedSessions || 0 : 0,
            sessionsDateKey: today,
          };
          timerRef.current = hydrated;
          setTimer(hydrated);

          if (hydrated.mode !== 'stopwatch' && hydrated.isRunning && hydrated.targetEndMs !== null) {
            if (hydrated.targetEndMs <= Date.now()) {
              handleCountdownComplete(hydrated);
            } else {
              setDisplaySeconds(computeLiveSeconds(hydrated));
            }
          } else {
            setDisplaySeconds(computeLiveSeconds(hydrated));
          }
        }
      } catch {
        if (mounted) setIsLoadingTasks(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [computeLiveSeconds, handleCountdownComplete]);

  // Load note when selected date changes
  useEffect(() => {
    let mounted = true;
    setNoteSaveStatus('idle');
    loadFocusNote(noteDateKey).then((note) => {
      if (!mounted) return;
      setDailyNote(note);
      dailyNoteRef.current = note;
    });
    return () => {
      mounted = false;
    };
  }, [noteDateKey]);

  // Timestamp-based ticking + immediate sync on tab focus / phone wake
  useEffect(() => {
    const syncTick = () => {
      const current = timerRef.current;
      if (!current.isRunning) return;

      const sec = computeLiveSeconds(current);
      setDisplaySeconds(sec);

      if (current.mode !== 'stopwatch' && current.targetEndMs !== null && Date.now() >= current.targetEndMs) {
        handleCountdownComplete(current);
      }
    };

    syncTick();
    const interval = window.setInterval(syncTick, 250);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncTick();
      }
    };
    window.addEventListener('focus', syncTick);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncTick);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [computeLiveSeconds, handleCountdownComplete, timer.isRunning, timer.mode, timer.targetEndMs, timer.startedAtMs]);

  const activeTask = useMemo(
    () => (timer.activeTaskId ? tasks.find((t) => t.id === timer.activeTaskId) || null : null),
    [tasks, timer.activeTaskId]
  );

  // Live document.title saat timer aktif / berjalan
  useEffect(() => {
    const hasActiveProgress =
      timer.isRunning ||
      (timer.mode === 'stopwatch' ? timer.elapsedSec > 0 : timer.remainingSec > 0 && timer.remainingSec < timer.durationSec);

    if (hasActiveProgress) {
      const formatted = formatTimerHMS(displaySeconds);
      const label = activeTask?.title || (timer.mode === 'pomodoro' && timer.phase === 'break' ? 'Istirahat' : 'Fokus');
      document.title = `${formatted} · ${label.slice(0, 28)} — Briefin`;
    } else {
      document.title = DEFAULT_DOCUMENT_TITLE;
    }

    return () => {
      document.title = DEFAULT_DOCUMENT_TITLE;
    };
  }, [activeTask?.title, displaySeconds, timer.durationSec, timer.elapsedSec, timer.isRunning, timer.mode, timer.phase, timer.remainingSec]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (noteSaveDebounceRef.current) window.clearTimeout(noteSaveDebounceRef.current);
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      if (pipWindowRef.current && !pipWindowRef.current.closed) {
        try {
          pipWindowRef.current.close();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  // --- Actions: Tasks ---
  const addTask = useCallback(
    async (input: { title: string; priority: FocusPriority; estimateMin: number; dateKey?: string }) => {
      const cleanTitle = input.title.trim();
      if (!cleanTitle) return null;
      const now = new Date().toISOString();
      const newTask: FocusTask = {
        id: crypto.randomUUID(),
        title: cleanTitle.slice(0, 240),
        priority: input.priority,
        estimate_min: Math.max(1, Math.min(480, Math.round(input.estimateMin || 25))),
        is_done: 0,
        date_key: input.dateKey || getTodayDateKey(),
        created_at: now,
        updated_at: now,
      };
      setTasks((prev) => [newTask, ...prev]);
      await persistFocusTask(newTask);
      return newTask;
    },
    []
  );

  const updateTask = useCallback(
    async (id: string, patch: Partial<Pick<FocusTask, 'title' | 'priority' | 'estimate_min' | 'is_done'>>) => {
      let updated: FocusTask | null = null;
      setTasks((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          updated = {
            ...item,
            ...patch,
            title: patch.title !== undefined ? patch.title.trim().slice(0, 240) : item.title,
            estimate_min:
              patch.estimate_min !== undefined
                ? Math.max(1, Math.min(480, Math.round(patch.estimate_min || 25)))
                : item.estimate_min,
            updated_at: new Date().toISOString(),
          };
          return updated;
        })
      );
      if (updated) {
        await persistFocusTask(updated);
      }
    },
    []
  );

  const toggleTaskDone = useCallback(
    async (id: string) => {
      const target = tasksRef.current.find((t) => t.id === id);
      if (!target) return;
      const nextDone = target.is_done ? 0 : 1;
      await updateTask(id, { is_done: nextDone });
    },
    [updateTask]
  );

  const deleteTask = useCallback(
    async (id: string) => {
      setTasks((prev) => prev.filter((t) => t.id !== id));
      if (timerRef.current.activeTaskId === id) {
        commitTimer({ ...timerRef.current, activeTaskId: null });
      }
      await removeFocusTask(id);
    },
    [commitTimer]
  );

  // --- Actions: Timer ---
  const startTimer = useCallback(() => {
    const cur = timerRef.current;
    if (cur.isRunning) return;

    if (cur.mode === 'stopwatch') {
      const next: FocusTimerState = {
        ...cur,
        isRunning: true,
        startedAtMs: Date.now() - cur.elapsedSec * 1000,
        targetEndMs: null,
      };
      commitTimer(next);
      setDisplaySeconds(cur.elapsedSec);
    } else {
      const baseRemaining = cur.remainingSec > 0 ? cur.remainingSec : cur.durationSec;
      const next: FocusTimerState = {
        ...cur,
        isRunning: true,
        remainingSec: baseRemaining,
        targetEndMs: Date.now() + baseRemaining * 1000,
        startedAtMs: null,
      };
      commitTimer(next);
      setDisplaySeconds(baseRemaining);
    }
  }, [commitTimer]);

  const pauseTimer = useCallback(() => {
    const cur = timerRef.current;
    if (!cur.isRunning) return;

    if (cur.mode === 'stopwatch') {
      const elapsed = computeLiveSeconds(cur);
      commitTimer({
        ...cur,
        isRunning: false,
        elapsedSec: elapsed,
        startedAtMs: null,
      });
      setDisplaySeconds(elapsed);
    } else {
      const remaining = computeLiveSeconds(cur);
      commitTimer({
        ...cur,
        isRunning: false,
        remainingSec: remaining,
        targetEndMs: null,
      });
      setDisplaySeconds(remaining);
    }
  }, [commitTimer, computeLiveSeconds]);

  const toggleTimer = useCallback(() => {
    if (timerRef.current.isRunning) {
      pauseTimer();
    } else {
      startTimer();
    }
  }, [pauseTimer, startTimer]);

  const resetTimer = useCallback(() => {
    const cur = timerRef.current;
    if (cur.mode === 'stopwatch') {
      commitTimer({
        ...cur,
        isRunning: false,
        elapsedSec: 0,
        startedAtMs: null,
      });
      setDisplaySeconds(0);
    } else {
      const targetSec =
        cur.mode === 'pomodoro'
          ? (cur.phase === 'break' ? cur.pomodoroBreakMin : cur.pomodoroFocusMin) * 60
          : Math.max(60, cur.customMinutes * 60);
      commitTimer({
        ...cur,
        isRunning: false,
        durationSec: targetSec,
        remainingSec: targetSec,
        targetEndMs: null,
      });
      setDisplaySeconds(targetSec);
    }
  }, [commitTimer]);

  const finishActiveSession = useCallback(() => {
    const cur = timerRef.current;
    const today = getTodayDateKey();
    const currentSessions = cur.sessionsDateKey === today ? cur.completedSessions : 0;

    if (cur.mode === 'stopwatch') {
      commitTimer({
        ...cur,
        isRunning: false,
        elapsedSec: 0,
        startedAtMs: null,
        completedSessions: cur.elapsedSec >= 60 ? currentSessions + 1 : currentSessions,
        sessionsDateKey: today,
      });
      setDisplaySeconds(0);
    } else {
      const targetSec =
        cur.mode === 'pomodoro'
          ? (cur.phase === 'break' ? cur.pomodoroBreakMin : cur.pomodoroFocusMin) * 60
          : Math.max(60, cur.customMinutes * 60);
      commitTimer({
        ...cur,
        isRunning: false,
        durationSec: targetSec,
        remainingSec: targetSec,
        targetEndMs: null,
        completedSessions: cur.phase === 'focus' ? currentSessions + 1 : currentSessions,
        sessionsDateKey: today,
      });
      setDisplaySeconds(targetSec);
    }
  }, [commitTimer]);

  const switchMode = useCallback(
    (nextMode: FocusTimerMode) => {
      const cur = timerRef.current;
      if (nextMode === 'stopwatch') {
        commitTimer({
          ...cur,
          mode: 'stopwatch',
          isRunning: false,
          elapsedSec: 0,
          startedAtMs: null,
          targetEndMs: null,
        });
        setDisplaySeconds(0);
      } else if (nextMode === 'pomodoro') {
        const dur = cur.pomodoroFocusMin * 60;
        commitTimer({
          ...cur,
          mode: 'pomodoro',
          phase: 'focus',
          isRunning: false,
          durationSec: dur,
          remainingSec: dur,
          targetEndMs: null,
          startedAtMs: null,
        });
        setDisplaySeconds(dur);
      } else {
        const dur = Math.max(60, cur.customMinutes * 60);
        commitTimer({
          ...cur,
          mode: 'custom',
          phase: 'focus',
          isRunning: false,
          durationSec: dur,
          remainingSec: dur,
          targetEndMs: null,
          startedAtMs: null,
        });
        setDisplaySeconds(dur);
      }
    },
    [commitTimer]
  );

  const switchPhase = useCallback(
    (nextPhase: FocusTimerPhase) => {
      const cur = timerRef.current;
      const dur = (nextPhase === 'break' ? cur.pomodoroBreakMin : cur.pomodoroFocusMin) * 60;
      commitTimer({
        ...cur,
        mode: 'pomodoro',
        phase: nextPhase,
        isRunning: false,
        durationSec: dur,
        remainingSec: dur,
        targetEndMs: null,
        startedAtMs: null,
      });
      setDisplaySeconds(dur);
    },
    [commitTimer]
  );

  const setCustomMinutes = useCallback(
    (minutes: number) => {
      const clamped = Math.max(1, Math.min(180, Math.round(minutes || 25)));
      const dur = clamped * 60;
      const cur = timerRef.current;
      commitTimer({
        ...cur,
        mode: 'custom',
        phase: 'focus',
        customMinutes: clamped,
        isRunning: false,
        durationSec: dur,
        remainingSec: dur,
        targetEndMs: null,
        startedAtMs: null,
      });
      setDisplaySeconds(dur);
    },
    [commitTimer]
  );

  const focusTask = useCallback(
    (taskId: string | null) => {
      const cur = timerRef.current;
      const selected = taskId ? tasksRef.current.find((t) => t.id === taskId) : null;
      if (!selected) {
        commitTimer({ ...cur, activeTaskId: null });
        return;
      }
      if (!cur.isRunning && cur.mode === 'custom') {
        const dur = Math.max(1, Math.min(180, selected.estimate_min || 25)) * 60;
        commitTimer({
          ...cur,
          activeTaskId: selected.id,
          customMinutes: Math.max(1, Math.min(180, selected.estimate_min || 25)),
          durationSec: dur,
          remainingSec: dur,
          targetEndMs: null,
        });
        setDisplaySeconds(dur);
      } else {
        commitTimer({ ...cur, activeTaskId: selected.id });
      }
    },
    [commitTimer]
  );

  const requestNotificationPermission = useCallback(async () => {
    const result = await requestFocusNotificationPermission();
    setNotifPermission(result);
    return result;
  }, []);

  // --- Actions: Daily Note ---
  const flushNoteSave = useCallback(async (noteToSave: FocusDailyNote) => {
    setNoteSaveStatus('saving');
    await persistFocusNote(noteToSave);
    setNoteSaveStatus('saved');
  }, []);

  const updateNoteContent = useCallback(
    (content: string) => {
      const nextNote: FocusDailyNote = {
        date_key: noteDateRef.current,
        content,
        updated_at: new Date().toISOString(),
      };
      setDailyNote(nextNote);
      dailyNoteRef.current = nextNote;
      setNoteSaveStatus('saving');

      if (noteSaveDebounceRef.current) {
        window.clearTimeout(noteSaveDebounceRef.current);
      }
      noteSaveDebounceRef.current = window.setTimeout(() => {
        flushNoteSave(nextNote);
      }, 450);
    },
    [flushNoteSave]
  );

  const appendQuickNoteLine = useCallback(
    async (rawLine: string) => {
      const clean = rawLine.trim();
      if (!clean) return;
      const todayKey = getTodayDateKey();
      const baseNote =
        noteDateRef.current === todayKey ? dailyNoteRef.current : await loadFocusNote(todayKey);
      const prefix = baseNote.content.trim().length > 0 ? `${baseNote.content.replace(/\s+$/, '')}\n` : '';
      const nextNote: FocusDailyNote = {
        date_key: todayKey,
        content: `${prefix}- ${clean}`,
        updated_at: new Date().toISOString(),
      };
      if (noteDateRef.current === todayKey) {
        setDailyNote(nextNote);
        dailyNoteRef.current = nextNote;
      }
      await flushNoteSave(nextNote);
    },
    [flushNoteSave]
  );

  // --- Document Picture-in-Picture (Desktop) ---
  const openFocusPip = useCallback(async () => {
    const dPip = (window as unknown as {
      documentPictureInPicture?: {
        requestWindow: (opts: { width: number; height: number }) => Promise<Window>;
      };
    }).documentPictureInPicture;

    if (!dPip) {
      return false;
    }

    try {
      if (pipWindowRef.current && !pipWindowRef.current.closed) {
        pipWindowRef.current.focus();
        return true;
      }

      const pipWin = await dPip.requestWindow({ width: 320, height: 196 });
      pipWindowRef.current = pipWin;
      setIsPipOpen(true);

      const doc = pipWin.document;
      doc.title = 'Briefin — Fokus Harian';
      doc.body.style.cssText =
        'margin:0;padding:14px;background:#0D1B2E;color:#F8FAFC;font-family:"Plus Jakarta Sans",system-ui,sans-serif;display:flex;flex-direction:column;justify-content:space-between;height:100vh;box-sizing:border-box;';

      const topRow = doc.createElement('div');
      topRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';

      const badge = doc.createElement('span');
      badge.style.cssText = 'font-size:11px;font-weight:700;color:#93C5FD;';
      const timerEl = doc.createElement('span');
      timerEl.style.cssText = 'font-family:monospace;font-size:26px;font-weight:700;letter-spacing:0.5px;font-variant-numeric:tabular-nums;';
      topRow.append(badge, timerEl);

      const taskTitleEl = doc.createElement('div');
      taskTitleEl.style.cssText =
        'font-size:13px;font-weight:600;color:#F1F5F9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:6px 0 10px;';

      const btnRow = doc.createElement('div');
      btnRow.style.cssText = 'display:flex;gap:8px;';

      const makeBtn = (label: string, bg: string, color = '#FFFFFF', flex = '1') => {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.textContent = label;
        btn.style.cssText = `flex:${flex};padding:8px 10px;border:none;border-radius:10px;background:${bg};color:${color};font-size:12px;font-weight:600;cursor:pointer;`;
        return btn;
      };

      const toggleBtn = makeBtn('Mulai', '#2563EB', '#FFFFFF', '1.1');
      const resetBtn = makeBtn('Reset', '#1E293B', '#E2E8F0', '0.8');
      const doneBtn = makeBtn('Selesai', '#1E293B', '#93C5FD', '1');

      toggleBtn.addEventListener('click', () => toggleTimer());
      resetBtn.addEventListener('click', () => resetTimer());
      doneBtn.addEventListener('click', () => {
        const curTaskId = timerRef.current.activeTaskId;
        if (curTaskId) {
          toggleTaskDone(curTaskId);
        } else {
          finishActiveSession();
        }
      });

      btnRow.append(toggleBtn, resetBtn, doneBtn);
      doc.body.append(topRow, taskTitleEl, btnRow);

      const syncPip = () => {
        if (pipWin.closed) return;
        const cur = timerRef.current;
        const sec = computeLiveSeconds(cur);
        timerEl.textContent = formatTimerHMS(sec);
        const modeText =
          cur.mode === 'stopwatch'
            ? 'Stopwatch'
            : cur.mode === 'pomodoro'
            ? cur.phase === 'break'
              ? 'Istirahat'
              : 'Pomodoro Fokus'
            : 'Timer Kustom';
        badge.textContent = modeText;

        const currentTaskObj = cur.activeTaskId
          ? tasksRef.current.find((t) => t.id === cur.activeTaskId)
          : null;
        taskTitleEl.textContent = currentTaskObj ? currentTaskObj.title : 'Tanpa tugas spesifik';
        toggleBtn.textContent = cur.isRunning ? 'Jeda' : 'Mulai';
        doneBtn.textContent = currentTaskObj ? (currentTaskObj.is_done ? 'Aktifkan' : 'Ceklis') : 'Selesai';
      };

      syncPip();
      const syncInterval = window.setInterval(syncPip, 250);

      pipWin.addEventListener('pagehide', () => {
        window.clearInterval(syncInterval);
        pipWindowRef.current = null;
        setIsPipOpen(false);
      });

      return true;
    } catch {
      return false;
    }
  }, [computeLiveSeconds, finishActiveSession, resetTimer, toggleTaskDone, toggleTimer]);

  return {
    tasks,
    isLoadingTasks,
    activeTask,
    timer,
    displaySeconds,
    completionBanner,
    dismissCompletionBanner: () => setCompletionBanner(null),
    notifPermission,
    requestNotificationPermission,
    isPipSupported,
    isPipOpen,
    openFocusPip,
    noteDateKey,
    setNoteDateKey,
    dailyNote,
    noteSaveStatus,
    updateNoteContent,
    appendQuickNoteLine,
    addTask,
    updateTask,
    toggleTaskDone,
    deleteTask,
    focusTask,
    startTimer,
    pauseTimer,
    toggleTimer,
    resetTimer,
    finishActiveSession,
    switchMode,
    switchPhase,
    setCustomMinutes,
  };
}
