/**
 * Perbaikan metadata durasi berkas WebM hasil MediaRecorder di sisi klien.
 * MediaRecorder sering menulis durasi sebagai tak terhingga / kosong sehingga seek bar menampilkan Infinity.
 * Utilitas ini mencari atau menyisipkan elemen EBML Duration (0x4489) pada Segment -> Info
 * dan juga menyediakan fallback pengukuran durasi via AudioContext.
 */

function readVint(bytes: Uint8Array, offset: number): { value: number; length: number } | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset];
  if (first === 0) return null;
  let mask = 0x80;
  let length = 1;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length++;
  }
  if (length > 8 || offset + length > bytes.length) return null;
  let value = first & ~mask;
  for (let i = 1; i < length; i++) {
    value = value * 256 + bytes[offset + i];
  }
  return { value, length };
}

function readElementId(bytes: Uint8Array, offset: number): { id: number; length: number } | null {
  if (offset >= bytes.length) return null;
  const first = bytes[offset];
  if (first === 0) return null;
  let mask = 0x80;
  let length = 1;
  while (length <= 4 && (first & mask) === 0) {
    mask >>= 1;
    length++;
  }
  if (length > 4 || offset + length > bytes.length) return null;
  let id = 0;
  for (let i = 0; i < length; i++) {
    id = id * 256 + bytes[offset + i];
  }
  return { id, length };
}

function encodeFloat64BE(val: number): Uint8Array {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setFloat64(0, val, false);
  return new Uint8Array(buf);
}

function encodeVintSize8(size: number): Uint8Array {
  const out = new Uint8Array(8);
  let remaining = size;
  for (let i = 7; i >= 0; i--) {
    out[i] = remaining & 0xff;
    remaining = Math.floor(remaining / 256);
  }
  out[0] |= 0x01; // 8-byte VINT marker
  return out;
}

export async function fixWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!blob.type.toLowerCase().includes('webm') || !Number.isFinite(durationMs) || durationMs <= 0) {
    return blob;
  }

  try {
    const arrayBuffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);

    // Search for Segment (0x18538067) -> Info (0x1549A966) -> Duration (0x4489) and TimecodeScale (0x2AD7B1)
    let pos = 0;
    const maxScan = Math.min(bytes.length, 65536);

    let infoHeaderPos = -1;
    let infoSizeOffset = -1;
    let infoSizeLen = 0;
    let infoDataStart = -1;
    let infoDataEnd = -1;
    let timecodeScale = 1000000; // default 1ms per tick

    while (pos < maxScan) {
      const idInfo = readElementId(bytes, pos);
      if (!idInfo) break;
      const sizeInfo = readVint(bytes, pos + idInfo.length);
      if (!sizeInfo) break;

      const dataStart = pos + idInfo.length + sizeInfo.length;

      // EBML Header (0x1A45DFA3) -> skip its body
      if (idInfo.id === 0x1a45dfa3) {
        pos = dataStart + sizeInfo.value;
        continue;
      }

      // Segment (0x18538067) -> descend into children
      if (idInfo.id === 0x18538067) {
        pos = dataStart;
        continue;
      }

      // Info (0x1549a966)
      if (idInfo.id === 0x1549a966) {
        infoHeaderPos = pos;
        infoSizeOffset = pos + idInfo.length;
        infoSizeLen = sizeInfo.length;
        infoDataStart = dataStart;
        infoDataEnd = Math.min(bytes.length, dataStart + sizeInfo.value);
        break;
      }

      // Unknown or other top-level element
      if (sizeInfo.value === 0x00ffffffffffffff || sizeInfo.value < 0) {
        break;
      }
      pos = dataStart + sizeInfo.value;
    }

    if (infoHeaderPos === -1 || infoDataStart === -1) {
      return blob;
    }

    // Scan inside Info element for TimecodeScale (0x2AD7B1) and Duration (0x4489)
    let durationDataOffset = -1;
    let durationDataLen = 0;
    let innerPos = infoDataStart;

    while (innerPos < infoDataEnd) {
      const el = readElementId(bytes, innerPos);
      if (!el) break;
      const sz = readVint(bytes, innerPos + el.length);
      if (!sz) break;
      const elDataStart = innerPos + el.length + sz.length;

      if (el.id === 0x2ad7b1 && sz.value > 0 && sz.value <= 8) {
        let scale = 0;
        for (let i = 0; i < sz.value; i++) {
          scale = scale * 256 + bytes[elDataStart + i];
        }
        if (scale > 0) timecodeScale = scale;
      } else if (el.id === 0x4489) {
        durationDataOffset = elDataStart;
        durationDataLen = sz.value;
      }

      innerPos = elDataStart + sz.value;
    }

    const durationTicks = (durationMs * 1000000) / timecodeScale;

    // Case 1: Duration element already exists (4 or 8 bytes) -> patch in place!
    if (durationDataOffset !== -1 && (durationDataLen === 8 || durationDataLen === 4)) {
      const patched = new Uint8Array(bytes);
      const view = new DataView(patched.buffer);
      if (durationDataLen === 8) {
        view.setFloat64(durationDataOffset, durationTicks, false);
      } else {
        view.setFloat32(durationDataOffset, durationTicks, false);
      }
      return new Blob([patched], { type: blob.type || 'audio/webm' });
    }

    // Case 2: Duration element missing -> insert 11-byte Duration element [0x44, 0x89, 0x88, ...8-byte float64]
    const durationEl = new Uint8Array(11);
    durationEl[0] = 0x44;
    durationEl[1] = 0x89;
    durationEl[2] = 0x88; // VINT size = 8
    durationEl.set(encodeFloat64BE(durationTicks), 3);

    const existingInfoBody = bytes.slice(infoDataStart, infoDataEnd);
    const newInfoBodyLen = existingInfoBody.length + durationEl.length;
    const newInfoSizeBytes = encodeVintSize8(newInfoBodyLen);

    const prefix = bytes.slice(0, infoSizeOffset);
    const suffix = bytes.slice(infoDataEnd);

    const combined = new Uint8Array(
      prefix.length + newInfoSizeBytes.length + existingInfoBody.length + durationEl.length + suffix.length
    );
    let cursor = 0;
    combined.set(prefix, cursor);
    cursor += prefix.length;
    combined.set(newInfoSizeBytes, cursor);
    cursor += newInfoSizeBytes.length;
    combined.set(existingInfoBody, cursor);
    cursor += existingInfoBody.length;
    combined.set(durationEl, cursor);
    cursor += durationEl.length;
    combined.set(suffix, cursor);

    return new Blob([combined], { type: blob.type || 'audio/webm' });
  } catch (err) {
    console.warn('[WebM Fixer] Gagal memperbaiki header WebM, memakai blob asli:', err);
    return blob;
  }
}

export async function resolveAccurateAudioDuration(blob: Blob, fallbackDurationSec = 0): Promise<number> {
  // 1. Try HTMLAudioElement metadata first
  const htmlDuration = await new Promise<number>((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    const clean = (val: number) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(val) && val > 0 ? val : 0);
    };
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        clean(audio.duration);
      } else {
        clean(0);
      }
    };
    audio.onerror = () => clean(0);
    audio.src = url;
  });

  if (htmlDuration > 0) {
    return htmlDuration;
  }

  // 2. Fallback: decodeAudioData via Web Audio API (when file is reasonably sized)
  if (blob.size > 0 && blob.size <= 45 * 1024 * 1024) {
    try {
      const ctx = new AudioContext();
      const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
      const dur = decoded.duration;
      await ctx.close();
      if (Number.isFinite(dur) && dur > 0) {
        return dur;
      }
    } catch {
      // Ignore decode failures for partial streams
    }
  }

  return fallbackDurationSec > 0 ? fallbackDurationSec : 0;
}
