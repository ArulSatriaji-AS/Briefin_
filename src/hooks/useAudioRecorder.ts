import { useCallback, useEffect, useRef, useState } from 'react';
import type { BookmarkCategory, BookmarkItem, RecordingMode } from '../types/briefin';
import {
  appendLiveAudioChunk,
  clearLiveSession,
  saveLiveSessionMeta,
} from '../utils/indexedDb';
import { fixWebmDuration, resolveAccurateAudioDuration } from '../utils/webmFixer';

export interface RecorderCompletionResult {
  recordingId: string;
  title: string;
  mode: RecordingMode;
  blob: Blob;
  durationSec: number;
  mimeType: string;
  bookmarks: BookmarkItem[];
  speakerHints: string[];
}

export interface RecorderState {
  isRecording: boolean;
  isPaused: boolean;
  isFinalizing: boolean;
  recordingId: string | null;
  title: string;
  mode: RecordingMode;
  elapsedSec: number;
  waveform: number[];
  bookmarks: BookmarkItem[];
  activeSpeaker: string;
  speakerHints: string[];
  silenceAlert: boolean;
  silenceSeconds: number;
  backgroundWarning: boolean;
  errorMsg: string | null;
  isPipSupported: boolean;
  isPipOpen: boolean;
}

const DEFAULT_WAVEFORM = Array(16).fill(0.12);

export function useAudioRecorder(onComplete: (result: RecorderCompletionResult) => Promise<void> | void) {
  const [state, setState] = useState<RecorderState>({
    isRecording: false,
    isPaused: false,
    isFinalizing: false,
    recordingId: null,
    title: '',
    mode: 'in_person',
    elapsedSec: 0,
    waveform: DEFAULT_WAVEFORM,
    bookmarks: [],
    activeSpeaker: 'Pembicara 1',
    speakerHints: ['Pembicara 1', 'Pembicara 2'],
    silenceAlert: false,
    silenceSeconds: 0,
    backgroundWarning: false,
    errorMsg: null,
    isPipSupported: typeof window !== 'undefined' && 'documentPictureInPicture' in window,
    isPipOpen: false,
  });

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rawStreamsRef = useRef<MediaStream[]>([]);
  const chunksRef = useRef<Blob[]>([]);
  const chunkSeqRef = useRef<number>(0);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const timerIntervalRef = useRef<number | null>(null);
  const meterIntervalRef = useRef<number | null>(null);
  const pipWindowRef = useRef<Window | null>(null);

  // Mutable tracking refs for accurate duration & callbacks inside closures
  const activeIdRef = useRef<string | null>(null);
  const activeTitleRef = useRef<string>('');
  const activeModeRef = useRef<RecordingMode>('in_person');
  const elapsedSecRef = useRef<number>(0);
  const isPausedRef = useRef<boolean>(false);
  const silenceSecRef = useRef<number>(0);
  const bookmarksRef = useRef<BookmarkItem[]>([]);
  const lastBookmarkAtRef = useRef<number>(0);
  const speakerHintsRef = useRef<string[]>(['Pembicara 1', 'Pembicara 2']);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const cleanupMediaResources = useCallback(async () => {
    if (timerIntervalRef.current) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (meterIntervalRef.current) {
      window.clearInterval(meterIntervalRef.current);
      meterIntervalRef.current = null;
    }

    for (const stream of rawStreamsRef.current) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
    }
    rawStreamsRef.current = [];

    if (audioCtxRef.current) {
      try {
        await audioCtxRef.current.close();
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
    }
    analyserRef.current = null;

    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
    }

    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      try {
        pipWindowRef.current.close();
      } catch {
        // ignore
      }
      pipWindowRef.current = null;
    }
  }, []);

  const requestWakeLock = useCallback(async () => {
    if ('wakeLock' in navigator && navigator.wakeLock) {
      try {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
      } catch {
        // WakeLock mungkin ditolak pada beberapa browser desktop/battery saver
      }
    }
  }, []);

  // Re-acquire WakeLock & show soft background warning when visibility changes
  useEffect(() => {
    const handleVisibility = () => {
      if (!activeIdRef.current) return;
      if (document.visibilityState === 'hidden') {
        setState((prev) => ({ ...prev, backgroundWarning: true }));
      } else {
        setState((prev) => ({ ...prev, backgroundWarning: false }));
        if (activeModeRef.current === 'in_person' && !wakeLockRef.current) {
          requestWakeLock();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [requestWakeLock]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanupMediaResources();
    };
  }, [cleanupMediaResources]);

  const startRecording = useCallback(
    async (opts: { mode: 'online' | 'in_person'; title?: string; farFieldMic?: boolean }) => {
      setState((prev) => ({ ...prev, errorMsg: null }));

      const recordingId = crypto.randomUUID();
      const nowLabel = new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date());
      const defaultTitle =
        opts.title?.trim() ||
        (opts.mode === 'online' ? `Rapat Online (${nowLabel})` : `Rapat Tatap Muka (${nowLabel})`);

      let finalStream: MediaStream;
      const streamsToTrack: MediaStream[] = [];

      try {
        const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const audioCtx = new AudioContextClass();
        audioCtxRef.current = audioCtx;
        const dest = audioCtx.createMediaStreamDestination();
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.7;
        analyserRef.current = analyser;

        if (opts.mode === 'online') {
          if (!navigator.mediaDevices?.getDisplayMedia) {
            throw new Error('Browser ini belum mendukung tangkap audio tab/layar. Gunakan Chrome atau Edge versi terbaru di desktop.');
          }

          const displayStream = await navigator.mediaDevices.getDisplayMedia({
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            } as MediaTrackConstraints,
            video: true,
          });
          streamsToTrack.push(displayStream);

          const sysAudioTracks = displayStream.getAudioTracks();
          // Segera hentikan & buang track video agar murni audio saja
          displayStream.getVideoTracks().forEach((vTrack) => {
            vTrack.stop();
            displayStream.removeTrack(vTrack);
          });

          if (sysAudioTracks.length === 0) {
            displayStream.getTracks().forEach((t) => t.stop());
            throw new Error(
              'Audio tab/sistem belum dicentang. Saat memilih jendela Zoom/Meet, pastikan opsi "Bagikan audio tab" atau "Share system audio" aktif.'
            );
          }

          const sysSource = audioCtx.createMediaStreamSource(new MediaStream(sysAudioTracks));
          const sysGain = audioCtx.createGain();
          sysGain.gain.value = 1.0;
          sysSource.connect(sysGain);
          sysGain.connect(dest);
          sysGain.connect(analyser);

          // Gabungkan dengan mikrofon pengguna jika tersedia
          try {
            const micStream = await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
            });
            streamsToTrack.push(micStream);
            const micSource = audioCtx.createMediaStreamSource(micStream);
            const micGain = audioCtx.createGain();
            micGain.gain.value = 1.0;
            micSource.connect(micGain);
            micGain.connect(dest);
            micGain.connect(analyser);
          } catch {
            // Tetap lanjutkan dengan audio sistem meski mic ditolak/tidak ada
          }

          finalStream = dest.stream;
        } else {
          // Mode Tatap Muka (HP & Laptop)
          const micConstraints: MediaTrackConstraints = opts.farFieldMic
            ? {
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: true,
              }
            : {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              };

          const micStream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints });
          streamsToTrack.push(micStream);

          const micSource = audioCtx.createMediaStreamSource(micStream);
          micSource.connect(dest);
          micSource.connect(analyser);
          finalStream = dest.stream;

          await requestWakeLock();
        }

        rawStreamsRef.current = streamsToTrack;

        // Pilih MIME WebM/Opus mono terkompresi (~40 kbps)
        const candidates = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/ogg;codecs=opus',
          'audio/mp4',
        ];
        const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

        const recorder = new MediaRecorder(finalStream, {
          ...(mimeType ? { mimeType } : {}),
          audioBitsPerSecond: 40000,
        });

        chunksRef.current = [];
        chunkSeqRef.current = 0;
        activeIdRef.current = recordingId;
        activeTitleRef.current = defaultTitle;
        activeModeRef.current = opts.mode;
        elapsedSecRef.current = 0;
        isPausedRef.current = false;
        silenceSecRef.current = 0;
        bookmarksRef.current = [];
        lastBookmarkAtRef.current = 0;
        speakerHintsRef.current = ['Pembicara 1', 'Pembicara 2'];

        const startedAt = new Date().toISOString();
        await saveLiveSessionMeta({
          recordingId,
          title: defaultTitle,
          mode: opts.mode,
          mimeType: recorder.mimeType || mimeType || 'audio/webm',
          startedAt,
          elapsedSec: 0,
          updatedAt: startedAt,
        });

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
            const seq = chunkSeqRef.current++;
            appendLiveAudioChunk(recordingId, seq, ev.data).catch(() => {});
            saveLiveSessionMeta({
              recordingId,
              title: activeTitleRef.current,
              mode: opts.mode,
              mimeType: recorder.mimeType || 'audio/webm',
              startedAt,
              elapsedSec: elapsedSecRef.current,
              updatedAt: new Date().toISOString(),
            }).catch(() => {});
          }
        };

        recorder.start(5000); // Simpan chunk tiap 5 detik untuk crash recovery
        mediaRecorderRef.current = recorder;

        // Timer 1 detik
        timerIntervalRef.current = window.setInterval(() => {
          if (!isPausedRef.current) {
            elapsedSecRef.current += 1;
            setState((prev) => ({ ...prev, elapsedSec: elapsedSecRef.current }));
          }
        }, 1000);

        // Waveform & Silence / Mic Disconnect Heartbeat Monitor (250ms)
        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const timeDomain = new Uint8Array(analyser.fftSize);
        let lowTickCount = 0;

        meterIntervalRef.current = window.setInterval(() => {
          if (!analyserRef.current || isPausedRef.current) return;

          analyserRef.current.getByteFrequencyData(dataArray);
          const step = Math.max(1, Math.floor(dataArray.length / 16));
          const bars: number[] = [];
          for (let i = 0; i < 16; i++) {
            const v = dataArray[i * step] || 0;
            bars.push(Math.max(0.1, Math.min(1, v / 180)));
          }

          analyserRef.current.getByteTimeDomainData(timeDomain);
          let sumSq = 0;
          for (let i = 0; i < timeDomain.length; i++) {
            const norm = (timeDomain[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / timeDomain.length);

          // Cek track terputus atau hening tidak wajar (> 60 detik)
          const anyTrackEnded = rawStreamsRef.current.some((s) =>
            s.getAudioTracks().some((t) => t.readyState === 'ended')
          );

          if (rms < 0.008 || anyTrackEnded) {
            lowTickCount += 1;
            if (lowTickCount % 4 === 0) {
              silenceSecRef.current += 1;
            }
          } else {
            lowTickCount = 0;
            silenceSecRef.current = 0;
          }

          const shouldAlert = anyTrackEnded || silenceSecRef.current >= 60;
          if (shouldAlert && silenceSecRef.current === 60 && 'vibrate' in navigator) {
            try {
              navigator.vibrate([200, 100, 200]);
            } catch {
              // ignore
            }
          }

          setState((prev) => ({
            ...prev,
            waveform: bars,
            silenceSeconds: silenceSecRef.current,
            silenceAlert: shouldAlert,
          }));
        }, 250);

        setState((prev) => ({
          ...prev,
          isRecording: true,
          isPaused: false,
          isFinalizing: false,
          recordingId,
          title: defaultTitle,
          mode: opts.mode,
          elapsedSec: 0,
          waveform: DEFAULT_WAVEFORM,
          bookmarks: [],
          activeSpeaker: 'Pembicara 1',
          speakerHints: ['Pembicara 1', 'Pembicara 2'],
          silenceAlert: false,
          silenceSeconds: 0,
          backgroundWarning: false,
          errorMsg: null,
        }));
      } catch (err) {
        await cleanupMediaResources();
        const message =
          err instanceof Error
            ? err.message
            : 'Tidak dapat memulai perekaman audio. Periksa izin mikrofon atau tab browser Anda.';
        setState((prev) => ({ ...prev, errorMsg: message, isRecording: false }));
        throw err;
      }
    },
    [cleanupMediaResources, requestWakeLock]
  );

  const pauseOrResume = useCallback(() => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      rec.pause();
      isPausedRef.current = true;
      setState((prev) => ({ ...prev, isPaused: true, waveform: DEFAULT_WAVEFORM }));
    } else if (rec.state === 'paused') {
      rec.resume();
      isPausedRef.current = false;
      silenceSecRef.current = 0;
      setState((prev) => ({ ...prev, isPaused: false, silenceAlert: false, silenceSeconds: 0 }));
    }
  }, []);

  const addBookmark = useCallback((label = '', category: BookmarkCategory = 'catatan'): BookmarkItem | null => {
    if (!activeIdRef.current) return null;
    const now = Date.now();
    if (now - lastBookmarkAtRef.current < 400) {
      return null;
    }
    lastBookmarkAtRef.current = now;
    const item: BookmarkItem = {
      id: crypto.randomUUID(),
      recording_id: activeIdRef.current,
      timestamp_sec: elapsedSecRef.current,
      label: label.trim() || `Momen penting`,
      category,
    };
    bookmarksRef.current = [...bookmarksRef.current, item];
    setState((prev) => ({ ...prev, bookmarks: bookmarksRef.current }));
    return item;
  }, []);

  const selectOrAddSpeaker = useCallback((speakerName: string) => {
    const clean = speakerName.trim();
    if (!clean) return;
    const exists = speakerHintsRef.current.includes(clean);
    const nextHints = exists ? speakerHintsRef.current : [...speakerHintsRef.current, clean];
    speakerHintsRef.current = nextHints;
    setState((prev) => ({ ...prev, activeSpeaker: clean, speakerHints: nextHints }));
  }, []);

  const setRecordingTitle = useCallback((title: string) => {
    activeTitleRef.current = title;
    setState((prev) => ({ ...prev, title }));
  }, []);

  const stopRecording = useCallback(async () => {
    const rec = mediaRecorderRef.current;
    const recordingId = activeIdRef.current;
    if (!rec || !recordingId) return;

    setState((prev) => ({ ...prev, isFinalizing: true }));

    const rawMime = rec.mimeType || 'audio/webm';
    await new Promise<void>((resolve) => {
      rec.onstop = () => resolve();
      try {
        if (rec.state !== 'inactive') {
          rec.stop();
        } else {
          resolve();
        }
      } catch {
        resolve();
      }
    });

    const measuredSec = Math.max(1, elapsedSecRef.current);
    const rawBlob = new Blob(chunksRef.current, { type: rawMime });
    const fixedBlob = await fixWebmDuration(rawBlob, measuredSec * 1000);
    const accurateDur = await resolveAccurateAudioDuration(fixedBlob, measuredSec);

    const completion: RecorderCompletionResult = {
      recordingId,
      title: activeTitleRef.current || 'Rapat Baru',
      mode: activeModeRef.current,
      blob: fixedBlob,
      durationSec: accurateDur || measuredSec,
      mimeType: fixedBlob.type || rawMime,
      bookmarks: [...bookmarksRef.current],
      speakerHints: [...speakerHintsRef.current],
    };

    await cleanupMediaResources();
    await clearLiveSession(recordingId);
    activeIdRef.current = null;
    mediaRecorderRef.current = null;
    chunksRef.current = [];

    setState((prev) => ({
      ...prev,
      isRecording: false,
      isPaused: false,
      isFinalizing: false,
      recordingId: null,
      isPipOpen: false,
      silenceAlert: false,
      silenceSeconds: 0,
      backgroundWarning: false,
    }));

    await onCompleteRef.current(completion);
  }, [cleanupMediaResources]);

  // Document Picture-in-Picture API untuk Desktop Always-on-Top di atas Zoom/Meet
  const openDocumentPip = useCallback(async () => {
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

      const pipWin = await dPip.requestWindow({ width: 340, height: 238 });
      pipWindowRef.current = pipWin;
      setState((prev) => ({ ...prev, isPipOpen: true }));

      const initialBmCount = bookmarksRef.current.length;
      const initialBmText = initialBmCount > 0 ? `Tandai (${initialBmCount})` : 'Tandai';

      pipWin.document.title = 'Briefin — Perekam Mengambang';
      pipWin.document.body.style.cssText =
        'margin:0;padding:14px;background:#0D1B2E;color:#F8FAFC;font-family:"Plus Jakarta Sans",system-ui,sans-serif;display:flex;flex-direction:column;justify-content:space-between;height:100vh;box-sizing:border-box;';

      pipWin.document.body.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <div style="display:flex;align-items:center;gap:8px;">
            <span id="bf-dot" style="width:8px;height:8px;border-radius:999px;background:#2563EB;display:inline-block;"></span>
            <span style="font-weight:700;font-size:13px;">Briefin</span>
            <span id="bf-mode" style="font-size:11px;color:#94A3B8;"></span>
          </div>
          <span id="bf-timer" style="font-family:monospace;font-size:18px;font-weight:700;letter-spacing:0.5px;">00:00</span>
        </div>
        <div id="bf-wave" style="display:flex;align-items:center;justify-content:center;gap:4px;height:40px;margin:6px 0;"></div>
        <div id="bf-alert" style="display:none;font-size:11px;color:#FBBF24;background:rgba(245,158,11,0.15);padding:4px 8px;border-radius:8px;margin-bottom:6px;">
          Audio sunyi terlalu lama — periksa mikrofon.
        </div>
        <div id="bf-toast" style="display:none;align-items:center;justify-content:center;gap:6px;font-size:11px;font-weight:600;color:#DBEAFE;background:rgba(37,99,235,0.28);border:1px solid rgba(96,165,250,0.45);padding:5px 10px;border-radius:10px;margin-bottom:6px;text-align:center;"></div>
        <div style="display:flex;gap:8px;">
          <button id="bf-bm" style="flex:1.15;padding:8px;border:none;border-radius:10px;background:#1E293B;color:#E2E8F0;font-size:12px;font-weight:600;cursor:pointer;transition:all 150ms ease;">${initialBmText}</button>
          <button id="bf-pause" style="flex:0.95;padding:8px;border:none;border-radius:10px;background:#1E293B;color:#E2E8F0;font-size:12px;font-weight:600;cursor:pointer;">Jeda</button>
          <button id="bf-stop" style="flex:1.15;padding:8px;border:none;border-radius:10px;background:#2563EB;color:#FFFFFF;font-size:12px;font-weight:700;cursor:pointer;">Selesai</button>
        </div>
      `;

      const waveEl = pipWin.document.getElementById('bf-wave');
      if (waveEl) {
        for (let i = 0; i < 16; i++) {
          const bar = pipWin.document.createElement('div');
          bar.style.cssText = 'width:5px;height:8px;border-radius:4px;background:#2563EB;transition:height 120ms ease;';
          waveEl.appendChild(bar);
        }
      }

      let toastTimer: number | null = null;
      let flashTimer: number | null = null;

      pipWin.document.getElementById('bf-bm')?.addEventListener('click', () => {
        const created = addBookmark('Ditandai dari PiP', 'catatan');
        if (!created) return;

        const bmBtn = pipWin.document.getElementById('bf-bm') as HTMLButtonElement | null;
        const toastEl = pipWin.document.getElementById('bf-toast');

        const count = bookmarksRef.current.length;
        if (bmBtn) {
          bmBtn.textContent = count > 0 ? `Tandai (${count})` : 'Tandai';
          bmBtn.style.background = '#2563EB';
          bmBtn.style.color = '#FFFFFF';
          bmBtn.style.transform = 'scale(0.95)';
          bmBtn.style.boxShadow = '0 0 0 3px rgba(96,165,250,0.35)';
          if (flashTimer) window.clearTimeout(flashTimer);
          flashTimer = window.setTimeout(() => {
            if (!pipWin.closed && bmBtn) {
              bmBtn.style.background = '#1E293B';
              bmBtn.style.color = '#E2E8F0';
              bmBtn.style.transform = 'scale(1)';
              bmBtn.style.boxShadow = 'none';
            }
          }, 420);
        }

        if (toastEl) {
          const t = Math.max(0, Math.floor(created.timestamp_sec));
          const mm = String(Math.floor(t / 60)).padStart(2, '0');
          const ss = String(t % 60).padStart(2, '0');
          toastEl.textContent = `Ditandai di ${mm}:${ss}`;
          toastEl.style.display = 'flex';
          if (toastTimer) window.clearTimeout(toastTimer);
          toastTimer = window.setTimeout(() => {
            if (!pipWin.closed && toastEl) {
              toastEl.style.display = 'none';
            }
          }, 1500);
        }
      });
      pipWin.document.getElementById('bf-pause')?.addEventListener('click', () => {
        pauseOrResume();
      });
      pipWin.document.getElementById('bf-stop')?.addEventListener('click', () => {
        stopRecording();
      });

      const syncInterval = window.setInterval(() => {
        if (pipWin.closed || !activeIdRef.current) {
          window.clearInterval(syncInterval);
          return;
        }
        const timerEl = pipWin.document.getElementById('bf-timer');
        const modeEl = pipWin.document.getElementById('bf-mode');
        const pauseBtn = pipWin.document.getElementById('bf-pause');
        const bmBtn = pipWin.document.getElementById('bf-bm');
        const alertEl = pipWin.document.getElementById('bf-alert');

        const s = elapsedSecRef.current;
        const mm = String(Math.floor(s / 60)).padStart(2, '0');
        const ss = String(s % 60).padStart(2, '0');
        if (timerEl) timerEl.textContent = `${mm}:${ss}`;
        if (modeEl) modeEl.textContent = activeModeRef.current === 'online' ? '· Online' : '· Tatap Muka';
        if (pauseBtn) pauseBtn.textContent = isPausedRef.current ? 'Lanjut' : 'Jeda';
        if (bmBtn) {
          const count = bookmarksRef.current.length;
          const nextLabel = count > 0 ? `Tandai (${count})` : 'Tandai';
          if (bmBtn.textContent !== nextLabel) bmBtn.textContent = nextLabel;
        }
        if (alertEl) alertEl.style.display = silenceSecRef.current >= 60 ? 'block' : 'none';

        if (waveEl && analyserRef.current && !isPausedRef.current) {
          const bins = new Uint8Array(analyserRef.current.frequencyBinCount);
          analyserRef.current.getByteFrequencyData(bins);
          const step = Math.max(1, Math.floor(bins.length / 16));
          Array.from(waveEl.children).forEach((child, idx) => {
            const val = bins[idx * step] || 0;
            const h = Math.max(6, Math.min(38, Math.round((val / 255) * 38)));
            (child as HTMLElement).style.height = `${h}px`;
          });
        }
      }, 220);

      pipWin.addEventListener('pagehide', () => {
        window.clearInterval(syncInterval);
        if (toastTimer) window.clearTimeout(toastTimer);
        if (flashTimer) window.clearTimeout(flashTimer);
        pipWindowRef.current = null;
        setState((prev) => ({ ...prev, isPipOpen: false }));
      });

      return true;
    } catch {
      return false;
    }
  }, [addBookmark, pauseOrResume, stopRecording]);

  return {
    state,
    startRecording,
    pauseOrResume,
    stopRecording,
    addBookmark,
    selectOrAddSpeaker,
    setRecordingTitle,
    openDocumentPip,
    clearError: () => setState((prev) => ({ ...prev, errorMsg: null })),
  };
}
