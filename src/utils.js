/**
 * Extract domain from a URL string.
 * Strips "www." prefix. Returns null for non-trackable URLs.
 */
export function extractDomain(url) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

/**
 * Check if a URL is trackable (http/https only).
 */
export function isTrackable(url) {
  return extractDomain(url) !== null;
}

/**
 * Get today's date key in YYYY-MM-DD format (local time).
 */
export function getTodayKey() {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Format milliseconds into a human-readable string.
 * e.g., 3661000 → "1h 1m", 45000 → "<1m"
 */
export function formatTime(ms) {
  if (ms < 1000) return '0m';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (minutes === 0) return '<1m';
  return `${minutes}m`;
}
