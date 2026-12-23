/**
 * Nada lembut Web Audio API & Web Notification untuk Timer Fokus Harian.
 */
export function playGentleFocusChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99]; // C5 - E5 - G5 hangat dan lembut
    const startAt = ctx.currentTime + 0.02;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, startAt + idx * 0.22);

      gain.gain.setValueAtTime(0.0001, startAt + idx * 0.22);
      gain.gain.exponentialRampToValueAtTime(0.11, startAt + idx * 0.22 + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + idx * 0.22 + 0.72);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt + idx * 0.22);
      osc.stop(startAt + idx * 0.22 + 0.76);
    });

    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1800);
  } catch {
    // Abaikan jika browser memblokir autoplay audio
  }
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestFocusNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function sendFocusNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
    });
  } catch {
    // Abaikan jika Notification constructor dibatasi pada beberapa konteks WebView
  }
}
