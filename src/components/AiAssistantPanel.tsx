import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckSquare,
  ListChecks,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type { ActionItem, AiOutputItem, GlossaryTerm, RecordingRecord } from '../types/briefin';
import { ApiClientError, parseApiResponse } from '../utils/storageClient';
import { MarkdownWithTimestamps } from './MarkdownWithTimestamps';

type AiTab = 'summary' | 'simple_explain' | 'action_items' | 'qa';

interface AiAssistantPanelProps {
  recording: RecordingRecord;
  glossary: GlossaryTerm[];
  pendingSelectionText: string | null;
  onClearPendingSelection: () => void;
  onJumpToTime: (seconds: number) => void;
  onSaveAiOutput: (output: AiOutputItem) => Promise<void>;
  onUpdateActionItems: (items: ActionItem[]) => Promise<void>;
}

const TEMPLATES = [
  { id: 'rapat_kantor', label: 'Rapat Kantor' },
  { id: 'zoom_klien', label: 'Zoom Klien' },
  { id: 'daily_standup', label: 'Daily Standup' },
  { id: 'catatan_kuliah', label: 'Catatan Kuliah' },
];

export const AiAssistantPanel: React.FC<AiAssistantPanelProps> = ({
  recording,
  glossary,
  pendingSelectionText,
  onClearPendingSelection,
  onJumpToTime,
  onSaveAiOutput,
  onUpdateActionItems,
}) => {
  const [activeTab, setActiveTab] = useState<AiTab>('summary');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryCountdown, setRetryCountdown] = useState<number>(0);

  const [qaInput, setQaInput] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState<string>('');
  const [newTaskText, setNewTaskText] = useState('');
  const [newTaskOwner, setNewTaskOwner] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');

  const segments = recording.segments || [];
  const aiOutputs = recording.ai_outputs || [];
  const actionItems = recording.action_items || [];

  const summaryOut = aiOutputs.find((o) => o.kind === 'summary');
  const simpleOut = aiOutputs.find((o) => o.kind === 'simple_explain');
  const qaHistory = aiOutputs.filter((o) => o.kind === 'qa' || o.kind === 'custom').reverse();

  useEffect(() => {
    if (retryCountdown <= 0) return;
    const t = window.setTimeout(() => setRetryCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [retryCountdown]);

  // Triggered automatically when user selects transcript text and clicks "Jelaskan Bagian Ini"
  useEffect(() => {
    if (!pendingSelectionText) return;
    setActiveTab('qa');
    runAnalysis('explain_selection', { selectedText: pendingSelectionText });
    onClearPendingSelection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSelectionText]);

  const runAnalysis = async (
    mode: 'summary' | 'simple_explain' | 'action_items' | 'qa' | 'explain_selection' | 'custom',
    extra?: { question?: string; selectedText?: string; template?: string; customPrompt?: string }
  ) => {
    if (segments.length === 0) {
      setErrorMsg('Transkrip belum tersedia. Selesaikan transkripsi terlebih dahulu sebelum meminta analisis AI.');
      return;
    }

    setErrorMsg(null);
    setIsLoading(true);
    try {
      const chatHistory = qaHistory.flatMap((item) => [
        ...(item.prompt_used ? [{ role: 'user' as const, text: item.prompt_used }] : []),
        { role: 'assistant' as const, text: item.result_markdown },
      ]);

      const res = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          title: recording.title,
          segments,
          glossary,
          question: extra?.question,
          selectedText: extra?.selectedText,
          template: extra?.template,
          customPrompt: extra?.customPrompt,
          chatHistory,
        }),
      });
      const data = await parseApiResponse<{
        ok?: boolean;
        markdown: string;
        actionItems?: Array<{ task: string; owner?: string; due_date?: string }>;
        error?: string;
        detail?: string;
        retryAfterSec?: number;
      }>(res, 'Gagal memproses analisis AI.');

      const kindMap: Record<typeof mode, AiOutputItem['kind']> = {
        summary: 'summary',
        simple_explain: 'simple_explain',
        action_items: 'summary',
        qa: 'qa',
        explain_selection: 'qa',
        custom: 'custom',
      };

      if (mode === 'action_items' && Array.isArray(data.actionItems)) {
        const mappedItems: ActionItem[] = data.actionItems.map(
          (it: { task: string; owner?: string; due_date?: string }) => ({
            id: crypto.randomUUID(),
            recording_id: recording.id,
            task: it.task,
            owner: it.owner || 'Belum ditentukan',
            due_date: it.due_date || 'Belum ditentukan',
            is_done: 0,
          })
        );
        await onUpdateActionItems([...actionItems, ...mappedItems]);
      }

      const promptLabel =
        mode === 'explain_selection'
          ? `Jelaskan bagian: "${(extra?.selectedText || '').slice(0, 140)}"`
          : extra?.question || extra?.customPrompt || (extra?.template ? `Template: ${extra.template}` : undefined);

      const newOutput: AiOutputItem = {
        id: crypto.randomUUID(),
        recording_id: recording.id,
        kind: mode === 'action_items' ? 'custom' : kindMap[mode],
        prompt_used: mode === 'action_items' ? 'Ekstraksi Keputusan & Tugas' : promptLabel,
        result_markdown: data.markdown,
        created_at: new Date().toISOString(),
      };
      await onSaveAiOutput(newOutput);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 429 && err.retryAfterSec) {
        setRetryCountdown(Number(err.retryAfterSec));
      }
      setErrorMsg(err instanceof Error ? err.message : 'Terjadi kendala saat menghubungi Briefin AI.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleQaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = qaInput.trim();
    if (!text) return;
    setQaInput('');
    if (selectedTemplate) {
      await runAnalysis('custom', { template: selectedTemplate, customPrompt: text });
    } else {
      await runAnalysis('qa', { question: text });
    }
  };

  const handleToggleTask = async (id: string) => {
    const next = actionItems.map((it) => (it.id === id ? { ...it, is_done: it.is_done ? 0 : 1 } : it));
    await onUpdateActionItems(next);
  };

  const handleDeleteTask = async (id: string) => {
    const next = actionItems.filter((it) => it.id !== id);
    await onUpdateActionItems(next);
  };

  const handleAddManualTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskText.trim()) return;
    const newItem: ActionItem = {
      id: crypto.randomUUID(),
      recording_id: recording.id,
      task: newTaskText.trim(),
      owner: newTaskOwner.trim() || 'Belum ditentukan',
      due_date: newTaskDue.trim() || 'Belum ditentukan',
      is_done: 0,
    };
    await onUpdateActionItems([...actionItems, newItem]);
    setNewTaskText('');
    setNewTaskOwner('');
    setNewTaskDue('');
  };

  return (
    <aside className="neu-card p-5 md:p-6 flex flex-col">
      <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#0D1B2E]/8">
        <div>
          <h3 className="text-lg font-bold text-[#0D1B2E]">Asisten AI Briefin</h3>
          <p className="text-xs text-[#475569]">Ringkas, jelaskan ulang, atau tanya langsung ke isi rapat.</p>
        </div>
      </div>

      {/* 4 Tabs */}
      <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2">
        {[
          { id: 'summary', label: 'Ringkas Poin', icon: Sparkles },
          { id: 'simple_explain', label: 'Bahasa Mudah', icon: BookOpen },
          { id: 'action_items', label: 'Keputusan & Tugas', icon: ListChecks },
          { id: 'qa', label: 'Tanya & Kustom', icon: MessageSquare },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as AiTab)}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition whitespace-nowrap ${
                active
                  ? 'bg-[#2563EB] text-white shadow-sm'
                  : 'neu-inset text-[#475569] hover:text-[#0D1B2E]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Error Banner (Quota / Network) */}
      {errorMsg && (
        <div className="mt-4 rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 space-y-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          {retryCountdown > 0 && (
            <div className="font-mono-tabular text-[11px] font-semibold text-amber-700">
              Saran tunggu: {retryCountdown} detik sebelum mencoba ulang.
            </div>
          )}
        </div>
      )}

      {/* Tab Content */}
      <div className="mt-5 flex-1">
        {activeTab === 'summary' && (
          <div className="space-y-4">
            <button
              type="button"
              disabled={isLoading || segments.length === 0}
              onClick={() => runAnalysis('summary')}
              className="neu-btn-primary w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {summaryOut ? 'Perbarui Ringkasan AI' : 'Ringkas Poin Penting'}
            </button>

            {summaryOut ? (
              <div className="rounded-2xl neu-inset p-4">
                <MarkdownWithTimestamps content={summaryOut.result_markdown} onJumpToTime={onJumpToTime} />
              </div>
            ) : (
              <div className="rounded-2xl neu-inset p-5 text-center text-xs text-[#475569]">
                Baca atau perbaiki transkrip di sebelah, lalu klik tombol di atas untuk membuat ringkasan eksekutif dengan timestamp.
              </div>
            )}
          </div>
        )}

        {activeTab === 'simple_explain' && (
          <div className="space-y-4">
            <button
              type="button"
              disabled={isLoading || segments.length === 0}
              onClick={() => runAnalysis('simple_explain')}
              className="neu-btn-primary w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <BookOpen className="h-4 w-4" />}
              {simpleOut ? 'Jelaskan Ulang' : 'Jelaskan dengan Bahasa Mudah'}
            </button>

            {simpleOut ? (
              <div className="rounded-2xl neu-inset p-4">
                <MarkdownWithTimestamps content={simpleOut.result_markdown} onJumpToTime={onJumpToTime} />
              </div>
            ) : (
              <div className="rounded-2xl neu-inset p-5 text-center text-xs text-[#475569]">
                Cocok untuk rapat penuh istilah teknis atau campur bahasa Inggris—AI akan menerjemahkannya dengan analogi sederhana.
              </div>
            )}
          </div>
        )}

        {activeTab === 'action_items' && (
          <div className="space-y-4">
            <button
              type="button"
              disabled={isLoading || segments.length === 0}
              onClick={() => runAnalysis('action_items')}
              className="neu-btn-primary w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
            >
              {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ListChecks className="h-4 w-4" />}
              Ekstrak Keputusan & Tugas AI
            </button>

            {/* Checklist Tugas Interaktif */}
            <div className="space-y-2.5">
              {actionItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-3 rounded-2xl bg-[#EEF2F7] p-3.5 transition"
                >
                  <button
                    type="button"
                    onClick={() => handleToggleTask(item.id)}
                    className="mt-0.5 text-[#2563EB] shrink-0"
                    aria-label="Tandai selesai"
                  >
                    {item.is_done ? <CheckSquare className="h-5 w-5" /> : <Square className="h-5 w-5 text-[#64748B]" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <p
                      className={`text-sm font-medium ${
                        item.is_done ? 'line-through text-[#64748B]' : 'text-[#0D1B2E]'
                      }`}
                    >
                      {item.task}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                      <span>PIC: {item.owner || 'Belum ditentukan'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Tenggat: {item.due_date || 'Belum ditentukan'}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteTask(item.id)}
                    className="text-[#64748B] hover:text-red-600 p-1"
                    aria-label="Hapus tugas"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            {/* Tambah Tugas Manual */}
            <form onSubmit={handleAddManualTask} className="rounded-2xl neu-inset p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-[#0D1B2E]">Tambah Tugas Manual</div>
              <input
                type="text"
                value={newTaskText}
                onChange={(e) => setNewTaskText(e.target.value)}
                placeholder="Deskripsi tugas..."
                className="w-full rounded-xl bg-white px-3 py-2 text-xs text-[#0D1B2E] focus:outline-none focus:ring-1 focus:ring-[#2563EB]"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newTaskOwner}
                  onChange={(e) => setNewTaskOwner(e.target.value)}
                  placeholder="PIC (mis: Andi)"
                  className="rounded-xl bg-white px-3 py-2 text-xs text-[#0D1B2E] focus:outline-none"
                />
                <input
                  type="text"
                  value={newTaskDue}
                  onChange={(e) => setNewTaskDue(e.target.value)}
                  placeholder="Tenggat (mis: Jumat)"
                  className="rounded-xl bg-white px-3 py-2 text-xs text-[#0D1B2E] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="neu-btn-soft inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-[#0D1B2E]"
              >
                <Plus className="h-3.5 w-3.5 text-[#2563EB]" />
                Tambah ke Daftar
              </button>
            </form>

            {aiOutputs.find((o) => o.prompt_used === 'Ekstraksi Keputusan & Tugas') && (
              <div className="rounded-2xl neu-inset p-4">
                <MarkdownWithTimestamps
                  content={aiOutputs.find((o) => o.prompt_used === 'Ekstraksi Keputusan & Tugas')!.result_markdown}
                  onJumpToTime={onJumpToTime}
                />
              </div>
            )}
          </div>
        )}

        {activeTab === 'qa' && (
          <div className="space-y-4">
            {/* Template Cepat */}
            <div>
              <div className="text-xs font-semibold text-[#0D1B2E] mb-2">Template Format Cepat</div>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    disabled={isLoading || segments.length === 0}
                    onClick={() => {
                      setSelectedTemplate(tpl.id);
                      runAnalysis('custom', {
                        template: tpl.id,
                        customPrompt: `Susun catatan rapat memakai format ${tpl.label}.`,
                      });
                    }}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      selectedTemplate === tpl.id
                        ? 'bg-[#0D1B2E] text-white'
                        : 'neu-btn-soft text-[#0D1B2E]'
                    }`}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Form Tanya Jawab */}
            <form onSubmit={handleQaSubmit} className="space-y-2">
              <textarea
                rows={2}
                value={qaInput}
                onChange={(e) => setQaInput(e.target.value)}
                placeholder="Tanya isi rapat (mis: Tadi soal harga dan deadline disepakati gimana?)"
                className="w-full rounded-2xl p-3.5 text-sm text-[#0D1B2E] neu-inset placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
              />
              <button
                type="submit"
                disabled={isLoading || !qaInput.trim() || segments.length === 0}
                className="neu-btn-primary w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-full px-5 py-2 text-xs font-semibold disabled:opacity-50"
              >
                {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Kirim ke Asisten Briefin
              </button>
            </form>

            {/* Riwayat Tanya Jawab & Penjelasan Seleksi */}
            <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
              {qaHistory.map((item) => (
                <div key={item.id} className="rounded-2xl neu-inset p-4 space-y-2">
                  {item.prompt_used && (
                    <div className="text-xs font-bold text-[#0D1B2E] border-b border-[#0D1B2E]/10 pb-1.5">
                      {item.prompt_used}
                    </div>
                  )}
                  <MarkdownWithTimestamps content={item.result_markdown} onJumpToTime={onJumpToTime} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
