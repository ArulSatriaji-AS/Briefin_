export type RecordingMode = 'online' | 'in_person' | 'upload';
export type RecordingStatus = 'recording' | 'transcribing' | 'ready' | 'error';
export type BookmarkCategory = 'keputusan' | 'angka' | 'tugas' | 'catatan';
export type AiOutputKind = 'summary' | 'simple_explain' | 'qa' | 'custom';

export interface TranscriptSegment {
  id: string;
  recording_id: string;
  seq: number;
  start_sec: number;
  end_sec: number;
  speaker_label: string;
  content: string;
}

export interface BookmarkItem {
  id: string;
  recording_id: string;
  timestamp_sec: number;
  label: string;
  category: BookmarkCategory;
}

export interface AiOutputItem {
  id: string;
  recording_id: string;
  kind: AiOutputKind;
  prompt_used?: string;
  result_markdown: string;
  created_at: string;
}

export interface ActionItem {
  id: string;
  recording_id: string;
  task: string;
  owner: string;
  due_date: string;
  is_done: number;
}

export interface GlossaryTerm {
  id: string;
  term: string;
  note: string;
}

export interface RecordingRecord {
  id: string;
  title: string;
  mode: RecordingMode;
  duration_sec: number;
  audio_url: string | null;
  audio_size: number;
  mime_type: string;
  status: RecordingStatus;
  tags: string[];
  is_audio_deleted: number;
  created_at: string;
  updated_at: string;
  summary_preview?: string;
  segments?: TranscriptSegment[];
  bookmarks?: BookmarkItem[];
  ai_outputs?: AiOutputItem[];
  action_items?: ActionItem[];
}

export interface HealthStatus {
  ok: boolean;
  storageMode: 'cloud' | 'local';
  tursoConnected: boolean;
  blobConfigured: boolean;
  geminiConfigured: boolean;
  geminiModel: string;
  message: string;
}

export interface AppSettings {
  saveAudioToCloud: boolean;
  keepLocalAudioCache: boolean;
  farFieldMicDefault: boolean;
  requireConsentChecklist: boolean;
}
