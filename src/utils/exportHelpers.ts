import type { RecordingMode, RecordingRecord } from '../types/briefin';

export function formatTimeMMSS(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDateId(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function getModeLabel(mode: RecordingMode): string {
  if (mode === 'online') return 'Rapat Online';
  if (mode === 'in_person') return 'Tatap Muka';
  return 'Upload Audio';
}

export function buildWhatsAppExport(recording: RecordingRecord): string {
  const latestSummary = recording.ai_outputs?.find((o) => o.kind === 'summary')?.result_markdown;
  const speakers = Array.from(new Set((recording.segments || []).map((s) => s.speaker_label)));
  const items = recording.action_items || [];

  const lines: string[] = [
    `*NOTULEN RAPAT — ${recording.title.toUpperCase()}*`,
    `Tanggal: ${formatDateId(recording.created_at)}`,
    `Mode: ${getModeLabel(recording.mode)} | Durasi: ${formatTimeMMSS(recording.duration_sec)}`,
  ];

  if (speakers.length > 0) {
    lines.push(`Peserta/Pembicara: ${speakers.join(', ')}`);
  }

  if (latestSummary) {
    lines.push('', '*RINGKASAN POIN PENTING:*', latestSummary.replace(/###\s*/g, '*').replace(/\*\*/g, '*'));
  }

  if (items.length > 0) {
    lines.push('', '*TINDAK LANJUT (ACTION ITEMS):*');
    items.forEach((it) => {
      const check = it.is_done ? '[Selesai]' : '[ ]';
      lines.push(`• ${check} ${it.task} — PIC: ${it.owner || 'Tim'} (${it.due_date || 'Segera'})`);
    });
  }

  if (!latestSummary && recording.segments && recording.segments.length > 0) {
    lines.push('', '*CUPLIKAN TRANSKRIP:*');
    recording.segments.slice(0, 6).forEach((s) => {
      lines.push(`• [${formatTimeMMSS(s.start_sec)}] *${s.speaker_label}*: ${s.content}`);
    });
  }

  lines.push('', '_Dicatat dengan Briefin — Rekam Jernih, Paham Cepat_');
  return lines.join('\n');
}

export function buildMarkdownExport(recording: RecordingRecord): string {
  const speakers = Array.from(new Set((recording.segments || []).map((s) => s.speaker_label)));
  const summary = recording.ai_outputs?.find((o) => o.kind === 'summary')?.result_markdown;
  const simple = recording.ai_outputs?.find((o) => o.kind === 'simple_explain')?.result_markdown;
  const items = recording.action_items || [];
  const bookmarks = recording.bookmarks || [];

  const sections: string[] = [
    `# ${recording.title}`,
    `- **Tanggal**: ${formatDateId(recording.created_at)}`,
    `- **Mode**: ${getModeLabel(recording.mode)}`,
    `- **Durasi**: ${formatTimeMMSS(recording.duration_sec)}`,
    `- **Pembicara**: ${speakers.length > 0 ? speakers.join(', ') : '-'}`,
  ];

  if (summary) {
    sections.push('', '## Ringkasan Poin Penting', summary);
  }
  if (simple) {
    sections.push('', '## Penjelasan Bahasa Mudah', simple);
  }
  if (items.length > 0) {
    sections.push(
      '',
      '## Keputusan & Tugas (Action Items)',
      ...items.map(
        (it) =>
          `- [${it.is_done ? 'x' : ' '}] **${it.task}** — PIC: ${it.owner || '-'} | Tenggat: ${it.due_date || '-'}`
      )
    );
  }
  if (bookmarks.length > 0) {
    sections.push(
      '',
      '## Momen Penting (Bookmark)',
      ...bookmarks.map(
        (bm) => `- [${formatTimeMMSS(bm.timestamp_sec)}] (${bm.category}) ${bm.label || 'Ditandai'}`
      )
    );
  }
  if (recording.segments && recording.segments.length > 0) {
    sections.push(
      '',
      '## Transkrip Lengkap',
      ...recording.segments.map(
        (s) => `**[${formatTimeMMSS(s.start_sec)}] ${s.speaker_label}:** ${s.content}`
      )
    );
  }

  return sections.join('\n');
}

export function buildPlainTextExport(recording: RecordingRecord): string {
  const speakers = Array.from(new Set((recording.segments || []).map((s) => s.speaker_label)));
  const summary = recording.ai_outputs?.find((o) => o.kind === 'summary')?.result_markdown;
  const items = recording.action_items || [];

  const lines: string[] = [
    `NOTULEN RAPAT: ${recording.title}`,
    `Tanggal : ${formatDateId(recording.created_at)}`,
    `Mode    : ${getModeLabel(recording.mode)}`,
    `Durasi  : ${formatTimeMMSS(recording.duration_sec)}`,
    `Peserta : ${speakers.join(', ') || '-'}`,
    '------------------------------------------------------------',
  ];

  if (summary) {
    lines.push('', 'RINGKASAN:', summary.replace(/[#*`]/g, ''));
  }

  if (items.length > 0) {
    lines.push(
      '',
      'DAFTAR TUGAS:',
      ...items.map(
        (it, idx) =>
          `${idx + 1}. [${it.is_done ? 'SELESAI' : 'BELUM'}] ${it.task} (PIC: ${it.owner || '-'}, Tenggat: ${it.due_date || '-'})`
      )
    );
  }

  if (recording.segments && recording.segments.length > 0) {
    lines.push(
      '',
      'TRANSKRIP UTUH:',
      ...recording.segments.map(
        (s) => `[${formatTimeMMSS(s.start_sec)}] ${s.speaker_label}: ${s.content}`
      )
    );
  }

  return lines.join('\n');
}

export function triggerFileDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
