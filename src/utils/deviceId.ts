const DEVICE_ID_KEY = 'itex_device_id';
const DEVICE_INSTALLED_KEY = 'itex_device_installed_at';

function generateCryptoDeviceId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `dev-${crypto.randomUUID()}`;
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(24);
      crypto.getRandomValues(bytes);
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `dev-${hex}`;
    }
  } catch {
    // ignore crypto restrictions
  }
  return '';
}

/**
 * Returns the persistent high-entropy identifier for this browser/device.
 * Used by the server (hashed with SHA-256) to recognize signed-in chat devices
 * until the user explicitly signs out.
 */
export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY)?.trim() || '';
    if (existing.length >= 24) {
      return existing;
    }
    const generated = generateCryptoDeviceId();
    if (!generated) return existing;
    window.localStorage.setItem(DEVICE_ID_KEY, generated);
    if (!window.localStorage.getItem(DEVICE_INSTALLED_KEY)) {
      window.localStorage.setItem(DEVICE_INSTALLED_KEY, new Date().toISOString());
    }
    return generated;
  } catch {
    return '';
  }
}
