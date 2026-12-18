import React from 'react';
import type { RecordingRecord } from '../types/briefin';
import { formatDateId, formatTimeMMSS, getModeLabel } from '../utils/exportHelpers';
import { BrandLogo } from './BrandLogo';

interface PrintableMinutesProps {
  recording: RecordingRecord;
}

export const PrintableMinutes: React.FC<PrintableMinutesProps> = ({ recording }) => {
  const speakers = Array.from(new Set((recording.segments || []).map((s) => s.speaker_label)));
  const summary = recording.ai_outputs?.find((o) => o.kind === 'summary')?.result_markdown;
  const actionItems = recording.action_items || [];
  const segments = recording.segments || [];

  return (
    <div className="hidden print-only bg-white p-8 text-[#0D1B2E]">
      <div className="flex items-center justify-between border-b-2 border-[#0D1B2E] pb-4 mb-6">
        <BrandLogo variant="light-surface" />
        <div className="text-right text-xs text-[#475569]">
          <div className="font-bold text-[#0D1B2E] uppercase tracking-wide">Notulen Resmi Rapat</div>
          <div>Dicetak pada {formatDateId(new Date().toISOString())}</div>
        </div>
      </div>

      <h1 className="text-2xl font-bold text-[#0D1B2E]">{recording.title}</h1>
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-[#475569] bg-slate-50 p-3 rounded-lg">
        <div>
          <strong className="text-[#0D1B2E]">Tanggal:</strong> {formatDateId(recording.created_at)}
        </div>
        <div>
          <strong className="text-[#0D1B2E]">Mode:</strong> {getModeLabel(recording.mode)}
        </div>
        <div>
          <strong className="text-[#0D1B2E]">Durasi:</strong> {formatTimeMMSS(recording.duration_sec)}
        </div>
        <div>
          <strong className="text-[#0D1B2E]">Peserta / Pembicara:</strong> {speakers.join(', ') || '-'}
        </div>
      </div>

      {summary && (
        <section className="mt-6">
          <h2 className="text-base font-bold text-[#0D1B2E] border-b border-slate-200 pb-1 mb-2">
            Ringkasan Poin Penting
          </h2>
          <div className="whitespace-pre-wrap text-sm leading-relaxed text-[#1E293B]">
            {summary.replace(/[#*`]/g, '')}
          </div>
        </section>
      )}

      {actionItems.length > 0 && (
        <section className="mt-6">
          <h2 className="text-base font-bold text-[#0D1B2E] border-b border-slate-200 pb-1 mb-2">
            Keputusan & Tindak Lanjut (PIC)
          </h2>
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-300 text-[#0D1B2E]">
                <th className="py-1.5 pr-2">Status</th>
                <th className="py-1.5 pr-2">Tugas</th>
                <th className="py-1.5 pr-2">Penanggung Jawab</th>
                <th className="py-1.5">Tenggat</th>
              </tr>
            </thead>
            <tbody>
              {actionItems.map((it) => (
                <tr key={it.id} className="border-b border-slate-200">
                  <td className="py-1.5 pr-2">{it.is_done ? 'Selesai' : 'Terbuka'}</td>
                  <td className="py-1.5 pr-2 font-medium">{it.task}</td>
                  <td className="py-1.5 pr-2">{it.owner || '-'}</td>
                  <td className="py-1.5">{it.due_date || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {segments.length > 0 && (
        <section className="mt-6">
          <h2 className="text-base font-bold text-[#0D1B2E] border-b border-slate-200 pb-1 mb-2">
            Transkrip Lengkap
          </h2>
          <div className="space-y-2 text-xs leading-relaxed">
            {segments.map((seg) => (
              <div key={seg.id}>
                <span className="font-mono font-semibold text-[#2563EB]">
                  [{formatTimeMMSS(seg.start_sec)}]
                </span>{' '}
                <strong>{seg.speaker_label}:</strong> {seg.content}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
