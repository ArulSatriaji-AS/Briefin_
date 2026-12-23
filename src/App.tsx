import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  Clock,
  History,
  Mic,
  NotebookPen,
  PanelLeftClose,
  Settings,
  Sparkles,
  Target,
} from 'lucide-react';
import { BrandLogo } from './components/BrandLogo';
import { DynamicBar } from './components/DynamicBar';
import { FocusView } from './components/FocusView';
import { HistoryView } from './components/HistoryView';
import { NotesView } from './components/NotesView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { RecordingDetailView } from './components/RecordingDetailView';
import { RecordingStudio } from './components/RecordingStudio';
import { SettingsView } from './components/SettingsView';
import { useAudioRecorder, type RecorderCompletionResult } from './hooks/useAudioRecorder';
import { useFocusEngine } from './hooks/useFocusEngine';
import { useNotes } from './hooks/useNotes';
import type { AppSettings, GlossaryTerm, HealthStatus, RecordingRecord } from './types/briefin';
import { formatDateId, formatTimeMMSS, getModeLabel } from './utils/exportHelpers';
import {
  clearLiveSession,
  getLocalAudioBlob,
  getLocalSettings,
  getPendingLiveSessions,
  saveLocalAudioBlob,
  saveLocalSettings,
  type LiveChunkSession,
} from './utils/indexedDb';
import {
  addGlossaryTerm,
  ApiClientError,
  fetchHealthStatus,
  loadAllRecordings,
  loadGlossaryTerms,
  loadRecordingDetail,
  patchRecordingRemote,
  persistRecording,
  removeGlossaryTerm,
  removeRecordingEverywhere,
  transcribeBlobWithChunking,
  uploadAudioToCloudIfEnabled,
} from './utils/storageClient';
import { fixWebmDuration, resolveAccurateAudioDuration } from './utils/webmFixer';

type PageTab = 'studio' | 'focus' | 'notes' | 'history' | 'settings' | 'detail';

export default function App() {
  const [activePage, setActivePage] = useState<PageTab>('studio');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [recordings, setRecordings] = useState<RecordingRecord[]>([]);
  const [selectedRecording, setSelectedRecording] = useState<RecordingRecord | null>(null);
  const [glossary, setGlossary] = useState<GlossaryTerm[]>([]);
  const [settings, setSettings] = useState<AppSettings>({
    saveAudioToCloud: true,
    keepLocalAudioCache: true,
    farFieldMicDefault: false,
    requireConsentChecklist: true,
  });
  const [health, setHealth] = useState<HealthStatus>({
    ok: true,
    storageMode: 'local',
    tursoConnected: false,
    blobConfigured: false,
    geminiConfigured: false,
    geminiModel: 'gemini-4-hydrogen',
    message: 'Memeriksa status penyimpanan...',
  });

  const [pendingRecovery, setPendingRecovery] = useState<Array<{ meta: LiveChunkSession; chunks: Blob[] }>>([]);
  const [isTranscribingId, setIsTranscribingId] = useState<string | null>(null);
  const [transcribeProgress, setTranscribeProgress] = useState('');
  const [transcribeError, setTranscribeError] = useState<string | null>(null);

  const refreshAllData = useCallback(async () => {
    const [recs, glos, sett, hlth, pending] = await Promise.all([
      loadAllRecordings(),
      loadGlossaryTerms(),
      getLocalSettings(),
      fetchHealthStatus(),
      getPendingLiveSessions(),
    ]);
    setRecordings(recs);
    setGlossary(glos);
    setSettings(sett);
    setHealth(hlth);
    setPendingRecovery(pending);
  }, []);

  useEffect(() => {
    refreshAllData();
  }, [refreshAllData]);

  const runTranscriptionForRecording = useCallback(
    async (
      rec: RecordingRecord,
      blob?: Blob | null,
      speakerHints?: string[],
      options?: { forceChunked?: boolean }
    ) => {
      setIsTranscribingId(rec.id);
      setTranscribeProgress('Menyiapkan audio untuk transkripsi utuh...');
      setTranscribeError(null);

      let latestRec = rec;
      try {
        const segments = await transcribeBlobWithChunking({
          recordingId: rec.id,
          blob,
          audioUrl: rec.audio_url,
          mimeType: rec.mime_type,
          durationSec: rec.duration_sec,
          glossary,
          speakerHints,
          canUploadToCloud: settings.saveAudioToCloud && health.blobConfigured,
          forceChunked: options?.forceChunked,
          onAudioUrlResolved: async (uploadedUrl) => {
            latestRec = { ...latestRec, audio_url: uploadedUrl, updated_at: new Date().toISOString() };
            await patchRecordingRemote(rec.id, { audio_url: uploadedUrl });
            setSelectedRecording((prev) => (prev?.id === rec.id ? { ...prev, audio_url: uploadedUrl } : prev));
            setRecordings((prev) => prev.map((r) => (r.id === rec.id ? { ...r, audio_url: uploadedUrl } : r)));
          },
          onDownloadedBlob: async (downloadedBlob) => {
            if (settings.keepLocalAudioCache) {
              await saveLocalAudioBlob(rec.id, downloadedBlob);
            }
          },
          onProgress: (msg) => setTranscribeProgress(msg),
        });

        const updated: RecordingRecord = {
          ...latestRec,
          status: 'ready',
          segments,
          updated_at: new Date().toISOString(),
        };
        await persistRecording(updated);
        setSelectedRecording((prev) => (prev?.id === rec.id ? updated : prev));
        setRecordings((prev) => [updated, ...prev.filter((r) => r.id !== updated.id)]);
      } catch (err) {
        const msg =
          err instanceof ApiClientError
            ? err.message
            : err instanceof Error
            ? err.message
            : 'Transkripsi gagal diproses.';
        setTranscribeError(msg);
        const errored: RecordingRecord = { ...latestRec, status: 'error', updated_at: new Date().toISOString() };
        await persistRecording(errored);
        setSelectedRecording((prev) => (prev?.id === rec.id ? errored : prev));
      } finally {
        setIsTranscribingId(null);
        setTranscribeProgress('');
      }
    },
    [glossary, health.blobConfigured, settings.keepLocalAudioCache, settings.saveAudioToCloud]
  );

  const finalizeAudioAndTranscribe = useCallback(
    async (params: {
      recordingId: string;
      title: string;
      mode: RecordingRecord['mode'];
      blob: Blob;
      durationSec: number;
      mimeType: string;
      bookmarks?: RecordingRecord['bookmarks'];
      speakerHints?: string[];
    }) => {
      const now = new Date().toISOString();
      const cloudUrl = await uploadAudioToCloudIfEnabled(
        params.recordingId,
        params.blob,
        `${params.recordingId}.webm`,
        settings.saveAudioToCloud && health.blobConfigured
      );

      if (settings.keepLocalAudioCache) {
        await saveLocalAudioBlob(params.recordingId, params.blob);
      }

      const newRec: RecordingRecord = {
        id: params.recordingId,
        title: params.title,
        mode: params.mode,
        duration_sec: params.durationSec,
        audio_url: cloudUrl,
        audio_size: params.blob.size,
        mime_type: params.mimeType,
        status: 'transcribing',
        tags: [],
        is_audio_deleted: 0,
        created_at: now,
        updated_at: now,
        segments: [],
        bookmarks: params.bookmarks || [],
        ai_outputs: [],
        action_items: [],
      };

      await persistRecording(newRec);
      setRecordings((prev) => [newRec, ...prev.filter((r) => r.id !== newRec.id)]);
      setSelectedRecording(newRec);
      setActivePage('detail');

      // Langsung transkripsi utuh terlebih dahulu (tanpa memaksa ringkasan)
      await runTranscriptionForRecording(newRec, params.blob, params.speakerHints);
    },
    [health.blobConfigured, runTranscriptionForRecording, settings.keepLocalAudioCache, settings.saveAudioToCloud]
  );

  const handleRecorderComplete = useCallback(
    async (result: RecorderCompletionResult) => {
      await finalizeAudioAndTranscribe(result);
    },
    [finalizeAudioAndTranscribe]
  );

  const recorder = useAudioRecorder(handleRecorderComplete);
  const focus = useFocusEngine();
  const notes = useNotes();

  const handleUploadFile = async (file: File, customTitle?: string) => {
    const recordingId = crypto.randomUUID();
    const durationSec = await resolveAccurateAudioDuration(file, 0);
    const cleanTitle =
      customTitle?.trim() || file.name.replace(/\.[^/.]+$/, '') || 'Rekaman Audio Unggahan';

    await finalizeAudioAndTranscribe({
      recordingId,
      title: cleanTitle,
      mode: 'upload',
      blob: file,
      durationSec,
      mimeType: file.type || 'audio/mpeg',
    });
  };

  const handleRecoverSession = async (session: { meta: LiveChunkSession; chunks: Blob[] }) => {
    const rawBlob = new Blob(session.chunks, { type: session.meta.mimeType || 'audio/webm' });
    const fixedBlob = await fixWebmDuration(rawBlob, Math.max(1, session.meta.elapsedSec) * 1000);
    const dur = await resolveAccurateAudioDuration(fixedBlob, session.meta.elapsedSec);
    await clearLiveSession(session.meta.recordingId);
    setPendingRecovery((prev) => prev.filter((p) => p.meta.recordingId !== session.meta.recordingId));

    await finalizeAudioAndTranscribe({
      recordingId: session.meta.recordingId,
      title: `${session.meta.title} (Dipulihkan)`,
      mode: session.meta.mode,
      blob: fixedBlob,
      durationSec: dur || session.meta.elapsedSec,
      mimeType: fixedBlob.type || session.meta.mimeType,
    });
  };

  const handleDiscardRecovery = async (recordingId: string) => {
    await clearLiveSession(recordingId);
    setPendingRecovery((prev) => prev.filter((p) => p.meta.recordingId !== recordingId));
  };

  const handleOpenRecording = async (id: string) => {
    setTranscribeError(null);
    const detail = await loadRecordingDetail(id);
    if (detail) {
      setSelectedRecording(detail);
      setActivePage('detail');
    }
  };

  const handlePatchSelected = async (patch: Partial<RecordingRecord>) => {
    if (!selectedRecording) return;
    const merged: RecordingRecord = {
      ...selectedRecording,
      ...patch,
      updated_at: new Date().toISOString(),
    };
    setSelectedRecording(merged);
    setRecordings((prev) => prev.map((r) => (r.id === merged.id ? merged : r)));
    await patchRecordingRemote(merged.id, patch);
  };

  const handleDeleteAudioOnly = async () => {
    if (!selectedRecording) return;
    await handlePatchSelected({
      is_audio_deleted: 1,
      audio_url: null,
      audio_size: 0,
    });
  };

  const handleRetryTranscribeSelected = async (forceChunked?: boolean) => {
    if (!selectedRecording) return;
    const blob = await getLocalAudioBlob(selectedRecording.id);
    if (!blob && !selectedRecording.audio_url && !health.tursoConnected) {
      setTranscribeError('Berkas audio lokal/cloud tidak tersedia lagi untuk ditranskripsi ulang.');
      return;
    }
    const shouldChunk = Boolean(forceChunked) || Boolean(transcribeError?.includes('504'));
    await runTranscriptionForRecording(selectedRecording, blob, undefined, { forceChunked: shouldChunk });
  };

  const navItems = [
    { id: 'studio' as const, label: 'Beranda & Rekam', shortLabel: 'Rekam', icon: Mic },
    { id: 'focus' as const, label: 'Fokus Harian', shortLabel: 'Fokus', icon: Target },
    { id: 'notes' as const, label: 'Catatan', shortLabel: 'Catatan', icon: NotebookPen },
    { id: 'history' as const, label: 'Riwayat Rapat', shortLabel: 'Riwayat', icon: History },
    { id: 'settings' as const, label: 'Pengaturan', shortLabel: 'Setelan', icon: Settings },
  ];

  const hasDynamicBar =
    focus.timer.isRunning || Boolean(focus.activeTask) || recorder.state.isRecording;

  return (
    <div className="min-h-screen bg-[#EEF2F7] text-[#0D1B2E] flex flex-col lg:flex-row">
      <OfflineIndicator />

      {/* Desktop Sidebar (30% Deep Navy #0D1B2E) */}
      <aside
        className={`no-print hidden lg:flex lg:flex-col lg:justify-between bg-[#0D1B2E] text-white shrink-0 sticky top-0 h-screen transition-all duration-200 ${
          isSidebarCollapsed ? 'lg:w-20 p-3' : 'lg:w-64 p-6'
        }`}
      >
        <div className="space-y-6">
          {isSidebarCollapsed ? (
            <div className="flex flex-col items-center">
              <button
                type="button"
                onClick={() => setIsSidebarCollapsed(false)}
                aria-label="Buka sidebar"
                title="Buka sidebar"
                className="flex items-center justify-center rounded-lg transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] cursor-pointer"
              >
                <BrandLogo variant="compact" className="w-14 max-w-full" />
              </button>
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between gap-2">
                <BrandLogo variant="dark-surface" />
                <button
                  type="button"
                  onClick={() => setIsSidebarCollapsed(true)}
                  aria-label="Tutup sidebar"
                  title="Tutup sidebar"
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white transition shrink-0"
                >
                  <PanelLeftClose className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-2.5 text-xs text-slate-400">Rekam Jernih, Paham Cepat</p>
            </div>
          )}

          <nav className="space-y-2" aria-label="Navigasi Utama">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                activePage === item.id || (activePage === 'detail' && item.id === 'history');
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActivePage(item.id)}
                  title={item.label}
                  aria-label={item.label}
                  className={`w-full flex items-center rounded-2xl text-sm font-semibold transition whitespace-nowrap ${
                    isSidebarCollapsed ? 'justify-center px-0 py-3' : 'gap-3 px-4 py-3'
                  } ${
                    isActive
                      ? 'bg-[#2563EB] text-white shadow-lg shadow-[#2563EB]/25'
                      : 'text-slate-300 hover:bg-white/8 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!isSidebarCollapsed && <span>{item.label}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        {!isSidebarCollapsed && (
          <div className="space-y-3 pt-4 border-t border-white/10">
            <PWAInstallButton variant="sidebar" />
            <div className="rounded-2xl bg-white/5 px-3.5 py-3 text-xs text-slate-300">
              <div className="font-semibold text-white">
                {health.storageMode === 'cloud' ? 'Cloud Terhubung' : 'Mode Lokal (IndexedDB)'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {recordings.length} rekaman tersimpan
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Mobile Top Header (Respects notch safe-area-inset-top) */}
      <header
        className="no-print lg:hidden sticky top-0 z-30 flex items-center justify-between bg-[#0D1B2E] px-4 text-white shadow-md"
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          height: 'calc(3.5rem + env(safe-area-inset-top))',
        }}
      >
        <BrandLogo variant="compact" />
        <PWAInstallButton variant="compact" />
      </header>

      {/* Main Content Area (60% Soft Canvas #EEF2F7) */}
      <main
        className={`flex-1 min-w-0 px-4 py-6 lg:px-10 lg:pb-12 ${
          hasDynamicBar ? 'pt-14 lg:pt-20' : 'lg:py-8'
        }`}
        style={{ paddingBottom: 'calc(6.25rem + env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto max-w-6xl space-y-6">
          {/* Pemulihan Rekaman Terputus */}
          {pendingRecovery.length > 0 && (
            <div className="no-print neu-card p-5 border border-amber-300/60 bg-amber-50/70">
              {pendingRecovery.map((item) => (
                <div key={item.meta.recordingId} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-bold text-[#0D1B2E]">
                        Ditemukan rekaman belum selesai: {item.meta.title}
                      </div>
                      <p className="text-xs text-[#475569]">
                        Durasi tersimpan sekitar {formatTimeMMSS(item.meta.elapsedSec)} ({item.chunks.length} potongan audio aman).
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleRecoverSession(item)}
                      className="neu-btn-primary rounded-full px-4 py-2 text-xs font-semibold"
                    >
                      Pulihkan & Transkripsikan
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDiscardRecovery(item.meta.recordingId)}
                      className="neu-btn-soft rounded-full px-4 py-2 text-xs font-semibold text-[#475569]"
                    >
                      Buang
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Halaman Aktif */}
          {activePage === 'studio' && (
            <div className="space-y-8">
              {/* Hero Welcome Banner */}
              <div>
                <h1 className="text-2xl md:text-3xl font-extrabold text-[#0D1B2E] tracking-tight">
                  Rekam Jernih, Paham Cepat
                </h1>
                <p className="mt-1 text-sm text-[#475569]">
                  Asisten rapat pribadi Anda untuk Zoom, Google Meet, maupun diskusi tatap muka.
                </p>
              </div>

              {/* Studio Rekam Utama */}
              <RecordingStudio
                state={recorder.state}
                farFieldDefault={settings.farFieldMicDefault}
                requireConsentChecklist={settings.requireConsentChecklist}
                onStartRecording={recorder.startRecording}
                onPauseResume={recorder.pauseOrResume}
                onStop={recorder.stopRecording}
                onBookmark={recorder.addBookmark}
                onSelectSpeaker={recorder.selectOrAddSpeaker}
                onChangeTitle={recorder.setRecordingTitle}
                onOpenPip={recorder.openDocumentPip}
                onUploadFile={handleUploadFile}
                onClearError={recorder.clearError}
              />

              {/* Daftar Rekaman Terbaru di Dasbor */}
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-[#0D1B2E]">Rekaman Terbaru</h2>
                  {recordings.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActivePage('history')}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#2563EB] hover:underline"
                    >
                      Lihat Semua Riwayat ({recordings.length})
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  )}
                </div>

                {recordings.length === 0 ? (
                  <div className="neu-card p-8 text-center flex flex-col items-center">
                    <Sparkles className="h-7 w-7 text-[#2563EB]" />
                    <p className="mt-2.5 text-sm font-bold text-[#0D1B2E]">
                      Siap mencatat rapat pertama Anda
                    </p>
                    <p className="mt-1 max-w-md text-xs text-[#475569] leading-relaxed">
                      Semua rekaman otomatis diamankan ke penyimpanan perangkat tiap 5 detik dan langsung diubah menjadi transkrip terstruktur sebelum diringkas.
                    </p>
                  </div>
                ) : (
                  <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {recordings.slice(0, 6).map((rec) => (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => handleOpenRecording(rec.id)}
                        className="neu-card-sm p-5 text-left transition hover:bg-white/75 flex flex-col justify-between gap-3"
                      >
                        <div>
                          <h3 className="text-sm font-bold text-[#0D1B2E] truncate">{rec.title}</h3>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[#475569]">
                            <span>{getModeLabel(rec.mode)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">{formatTimeMMSS(rec.duration_sec)}</span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[#64748B] pt-2 border-t border-[#0D1B2E]/6">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {formatDateId(rec.created_at)}
                          </span>
                          <span className="font-semibold text-[#2563EB]">Buka</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {activePage === 'focus' && (
            <FocusView
              tasks={focus.tasks}
              isLoadingTasks={focus.isLoadingTasks}
              activeTask={focus.activeTask}
              timer={focus.timer}
              displaySeconds={focus.displaySeconds}
              completionBanner={focus.completionBanner}
              onDismissCompletionBanner={focus.dismissCompletionBanner}
              notifPermission={focus.notifPermission}
              onRequestNotification={focus.requestNotificationPermission}
              isPipSupported={focus.isPipSupported}
              isPipOpen={focus.isPipOpen}
              onOpenFocusPip={focus.openFocusPip}
              onAddTask={focus.addTask}
              onUpdateTask={focus.updateTask}
              onToggleTaskDone={focus.toggleTaskDone}
              onDeleteTask={focus.deleteTask}
              onFocusTask={focus.focusTask}
              onToggleTimer={focus.toggleTimer}
              onResetTimer={focus.resetTimer}
              onFinishSession={focus.finishActiveSession}
              onSwitchMode={focus.switchMode}
              onSwitchPhase={focus.switchPhase}
              onSetCustomMinutes={focus.setCustomMinutes}
            />
          )}

          {activePage === 'notes' && (
            <NotesView
              notes={notes.notes}
              isLoading={notes.isLoading}
              selectedNoteId={notes.selectedNoteId}
              saveStatus={notes.saveStatus}
              onSelectNote={notes.selectNote}
              onCreateNote={notes.createNote}
              onUpdateNote={notes.updateNote}
              onDeleteNote={notes.deleteNote}
            />
          )}

          {activePage === 'history' && (
            <HistoryView
              recordings={recordings}
              onSelectRecording={handleOpenRecording}
              onDeleteRecording={async (id) => {
                await removeRecordingEverywhere(id);
                setRecordings((prev) => prev.filter((r) => r.id !== id));
                if (selectedRecording?.id === id) {
                  setSelectedRecording(null);
                  setActivePage('history');
                }
              }}
              onStartNewRecording={() => setActivePage('studio')}
            />
          )}

          {activePage === 'settings' && (
            <SettingsView
              health={health}
              settings={settings}
              glossary={glossary}
              onUpdateSettings={async (next) => {
                setSettings(next);
                await saveLocalSettings(next);
              }}
              onAddGlossary={async (term) => {
                await addGlossaryTerm(term);
                setGlossary((prev) => [...prev, term].sort((a, b) => a.term.localeCompare(b.term, 'id')));
              }}
              onRemoveGlossary={async (id) => {
                await removeGlossaryTerm(id);
                setGlossary((prev) => prev.filter((g) => g.id !== id));
              }}
              onRefreshHealth={async () => {
                const hlth = await fetchHealthStatus();
                setHealth(hlth);
              }}
              onDataRestored={refreshAllData}
            />
          )}

          {activePage === 'detail' && selectedRecording && (
            <RecordingDetailView
              recording={selectedRecording}
              glossary={glossary}
              isTranscribing={isTranscribingId === selectedRecording.id}
              transcribeProgress={transcribeProgress}
              transcribeError={transcribeError}
              onRetryTranscribe={handleRetryTranscribeSelected}
              onBack={() => setActivePage('history')}
              onPatchRecording={handlePatchSelected}
              onDeleteAudioOnly={handleDeleteAudioOnly}
            />
          )}
        </div>
      </main>

      {/* Mobile & Tablet Bottom Navigation Bar (5-tab Floating Translucent Pill, respects safe-area-inset-bottom) */}
      <nav
        aria-label="Navigasi Bawah"
        style={{ bottom: 'max(0.75rem, calc(env(safe-area-inset-bottom) + 0.5rem))' }}
        className="no-print lg:hidden fixed left-2.5 right-2.5 z-40 mx-auto max-w-lg md:max-w-xl grid grid-cols-5 gap-1 rounded-full bg-[#F4F7FB]/84 backdrop-blur-xl p-1.5 border border-white/70 shadow-[0_10px_28px_rgba(13,27,46,0.14)]"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            activePage === item.id || (activePage === 'detail' && item.id === 'history');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActivePage(item.id)}
              className={`flex flex-col md:flex-row items-center justify-center gap-0.5 md:gap-1.5 min-h-[48px] rounded-full px-1 md:px-3 text-[10px] md:text-xs font-semibold transition whitespace-nowrap ${
                isActive
                  ? 'bg-[#2563EB] text-white shadow-md shadow-[#2563EB]/25'
                  : 'text-[#0D1B2E]/75 hover:text-[#0D1B2E]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate max-w-full">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Global Dynamic Bar (Gaya Dynamic Island) untuk Timer Fokus & Rekaman Aktif */}
      <DynamicBar
        timer={focus.timer}
        displaySeconds={focus.displaySeconds}
        activeTask={focus.activeTask}
        recorderState={recorder.state}
        isFocusPipSupported={focus.isPipSupported}
        isFocusPipOpen={focus.isPipOpen}
        onToggleTimer={focus.toggleTimer}
        onResetTimer={focus.resetTimer}
        onFinishSession={focus.finishActiveSession}
        onToggleTaskDone={focus.toggleTaskDone}
        onAppendQuickNote={notes.appendQuickNote}
        onOpenFocusPip={focus.openFocusPip}
        onOpenFocusPage={() => setActivePage('focus')}
        onRecorderPauseResume={recorder.pauseOrResume}
        onRecorderStop={recorder.stopRecording}
        onRecorderBookmark={() => {
          recorder.addBookmark('Momen penting');
        }}
        onRecorderOpenPip={recorder.openDocumentPip}
        onOpenStudioPage={() => setActivePage('studio')}
      />
    </div>
  );
}
