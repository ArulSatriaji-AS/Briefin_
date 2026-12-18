import React, { useRef, useState } from 'react';
import {
  BookMarked,
  Cloud,
  Download,
  HardDrive,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AppSettings, GlossaryTerm, HealthStatus } from '../types/briefin';
import { exportLocalBackupJson, importLocalBackupJson } from '../utils/indexedDb';
import { triggerFileDownload } from '../utils/exportHelpers';

interface SettingsViewProps {
  health: HealthStatus;
  settings: AppSettings;
  glossary: GlossaryTerm[];
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onAddGlossary: (term: GlossaryTerm) => Promise<void>;
  onRemoveGlossary: (id: string) => Promise<void>;
  onRefreshHealth: () => Promise<void>;
  onDataRestored: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  health,
  settings,
  glossary,
  onUpdateSettings,
  onAddGlossary,
  onRemoveGlossary,
  onRefreshHealth,
  onDataRestored,
}) => {
  const [termInput, setTermInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleAddTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!termInput.trim()) return;
    await onAddGlossary({
      id: crypto.randomUUID(),
      term: termInput.trim(),
      note: noteInput.trim(),
    });
    setTermInput('');
    setNoteInput('');
  };

  const handleExportBackup = async () => {
    const json = await exportLocalBackupJson();
    const dateStr = new Date().toISOString().slice(0, 10);
    triggerFileDownload(`briefin-backup-${dateStr}.json`, json, 'application/json');
    setBackupNotice('Cadangan data lokal JSON berhasil diunduh.');
    setTimeout(() => setBackupNotice(null), 3000);
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const count = await importLocalBackupJson(text);
      await onDataRestored();
      setBackupNotice(`Berhasil memulihkan ${count} rekaman dari cadangan JSON.`);
    } catch {
      setBackupNotice('Berkas cadangan JSON tidak valid.');
    } finally {
      e.target.value = '';
      setTimeout(() => setBackupNotice(null), 4000);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0D1B2E] tracking-tight">Pengaturan & Glosarium</h1>
        <p className="mt-1 text-sm text-[#475569]">
          Kelola kamus istilah kustom, preferensi audio, status penyimpanan cloud/lokal, dan cadangan data.
        </p>
      </div>

      {/* Status Koneksi & Penyimpanan */}
      <section className="neu-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-11 w-11 items-center justify-center rounded-2xl ${
                health.storageMode === 'cloud' ? 'bg-[#2563EB]/12 text-[#2563EB]' : 'bg-[#0D1B2E]/10 text-[#0D1B2E]'
              }`}
            >
              {health.storageMode === 'cloud' ? <Cloud className="h-5 w-5" /> : <HardDrive className="h-5 w-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-[#0D1B2E]">Status Penyimpanan</h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    health.storageMode === 'cloud'
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#0D1B2E] text-white'
                  }`}
                >
                  {health.storageMode === 'cloud' ? 'Cloud Terhubung' : 'Lokal'}
                </span>
              </div>
              <p className="text-xs text-[#475569] mt-0.5">{health.message}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onRefreshHealth}
            className="neu-btn-soft inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-[#0D1B2E]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#2563EB]" />
            Periksa Koneksi
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-3 pt-2 border-t border-[#0D1B2E]/8 text-xs">
          <div className="neu-inset rounded-xl p-3">
            <div className="text-[#475569]">Database Turso (libSQL)</div>
            <div className="mt-1 font-bold text-[#0D1B2E]">
              {health.tursoConnected ? 'Terhubung' : 'Fallback IndexedDB Lokal'}
            </div>
          </div>
          <div className="neu-inset rounded-xl p-3">
            <div className="text-[#475569]">Penyimpanan Audio (Vercel Blob)</div>
            <div className="mt-1 font-bold text-[#0D1B2E]">
              {health.blobConfigured ? 'Aktif (URL Cloud)' : 'Cache Audio Perangkat'}
            </div>
          </div>
          <div className="neu-inset rounded-xl p-3">
            <div className="text-[#475569]">Mesin AI Transkripsi & Ringkas</div>
            <div className="mt-1 font-bold text-[#0D1B2E]">
              {health.geminiConfigured ? `Siap (${health.geminiModel})` : 'Menunggu GEMINI_API_KEY di Server'}
            </div>
          </div>
        </div>
      </section>

      {/* Manajemen Glosarium Istilah Kustom */}
      <section className="neu-card p-6 space-y-4">
        <div className="flex items-start gap-3">
          <BookMarked className="h-5 w-5 text-[#2563EB] mt-0.5" />
          <div>
            <h2 className="text-base font-bold text-[#0D1B2E]">Glosarium / Kamus Istilah Kustom</h2>
            <p className="text-xs text-[#475569]">
              Tambahkan nama produk, merek, singkatan, atau istilah internal tim agar AI tidak salah eja saat mentranskripsi.
            </p>
          </div>
        </div>

        <form onSubmit={handleAddTerm} className="grid gap-3 sm:grid-cols-12">
          <input
            type="text"
            value={termInput}
            onChange={(e) => setTermInput(e.target.value)}
            placeholder="Istilah / Nama (mis: Briefin, Turso, Q3)"
            className="sm:col-span-4 rounded-xl px-4 py-2.5 text-sm text-[#0D1B2E] neu-inset placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
          />
          <input
            type="text"
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="Keterangan singkat (opsional, mis: Nama aplikasi rapat)"
            className="sm:col-span-6 rounded-xl px-4 py-2.5 text-sm text-[#0D1B2E] neu-inset placeholder:text-[#64748B] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30"
          />
          <button
            type="submit"
            className="sm:col-span-2 neu-btn-primary inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold"
          >
            <Plus className="h-4 w-4" />
            Tambah
          </button>
        </form>

        {glossary.length === 0 ? (
          <div className="rounded-2xl neu-inset p-5 text-center text-xs text-[#475569]">
            Belum ada istilah khusus. Contoh: tambahkan nama perusahaan atau klien Anda di atas.
          </div>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {glossary.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-[#EEF2F7] px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#0D1B2E] truncate">{item.term}</div>
                  {item.note && <div className="text-xs text-[#475569] truncate">{item.note}</div>}
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveGlossary(item.id)}
                  className="p-1.5 text-[#64748B] hover:text-red-600 shrink-0"
                  aria-label={`Hapus ${item.term}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Preferensi Penyimpanan & Perekaman */}
      <section className="neu-card p-6 space-y-4">
        <h2 className="text-base font-bold text-[#0D1B2E]">Preferensi Perekaman & Audio</h2>

        <div className="space-y-3">
          {[
            {
              key: 'saveAudioToCloud' as const,
              title: 'Unggah File Audio ke Cloud (Vercel Blob)',
              desc: 'Jika token Vercel Blob tersedia, simpan tautan audio permanen agar dapat diakses lintas perangkat.',
            },
            {
              key: 'keepLocalAudioCache' as const,
              title: 'Simpan Cache Audio Offline di Perangkat',
              desc: 'Menyimpan salinan audio di IndexedDB agar pemutaran tetap instan meski tanpa koneksi internet.',
            },
            {
              key: 'farFieldMicDefault' as const,
              title: 'Aktifkan Mode Rapat Ramai / Jarak Jauh Secara Bawaan',
              desc: 'Mematikan filter peredam bising agresif untuk mode tatap muka agar suara dari jarak jauh tetap tertangkap.',
            },
            {
              key: 'requireConsentChecklist' as const,
              title: 'Tampilkan Pengingat Persetujuan Peserta',
              desc: 'Menampilkan kotak centang etika perekaman sebelum tombol Mulai Rekam aktif.',
            },
          ].map((pref) => {
            const checked = settings[pref.key];
            return (
              <div
                key={pref.key}
                className="flex items-center justify-between gap-4 rounded-2xl neu-inset p-4"
              >
                <div>
                  <div className="text-sm font-semibold text-[#0D1B2E]">{pref.title}</div>
                  <p className="text-xs text-[#475569] mt-0.5">{pref.desc}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={checked}
                  onClick={() => onUpdateSettings({ ...settings, [pref.key]: !checked })}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                    checked ? 'bg-[#2563EB]' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                      checked ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Ekspor & Pulihkan Backup JSON */}
      <section className="neu-card p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-[#0D1B2E]">Cadangan & Pemulihan Data Lokal (JSON)</h2>
          <p className="text-xs text-[#475569] mt-0.5">
            Ekspor seluruh riwayat transkrip, ringkasan AI, daftar tugas, dan glosarium Anda ke berkas JSON.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportBackup}
            className="neu-btn-primary inline-flex min-h-[42px] items-center gap-2 rounded-full px-5 py-2 text-xs font-semibold"
          >
            <Download className="h-4 w-4" />
            Unduh Backup JSON
          </button>

          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportBackup}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="neu-btn-soft inline-flex min-h-[42px] items-center gap-2 rounded-full px-5 py-2 text-xs font-semibold text-[#0D1B2E]"
          >
            <Upload className="h-4 w-4 text-[#2563EB]" />
            Pulihkan dari JSON
          </button>
        </div>

        {backupNotice && (
          <div className="rounded-xl bg-[#2563EB]/10 px-4 py-2.5 text-xs font-semibold text-[#2563EB]">
            {backupNotice}
          </div>
        )}
      </section>
    </div>
  );
};
