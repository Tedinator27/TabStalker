import { getTodayKey } from './utils.js';

// ─── Time Data (chrome.storage.local) ───

/**
 * Get all time data. Returns { "YYYY-MM-DD": { "domain": ms } }
 */
export async function getTimeData() {
  const result = await chrome.storage.local.get('timeData');
  return result.timeData || {};
}

/**
 * Get today's time data. Returns { "domain": ms }
 */
export async function getTodayData() {
  const timeData = await getTimeData();
  return timeData[getTodayKey()] || {};
}

// Serialize storage writes to prevent concurrent read-modify-write races
let writeLock = Promise.resolve();

/**
 * Add milliseconds to a domain's total for today.
 * Serialized through writeLock to prevent data loss from concurrent calls.
 */
export async function addTime(domain, ms) {
  writeLock = writeLock.then(async () => {
    const timeData = await getTimeData();
    const todayKey = getTodayKey();
    if (!timeData[todayKey]) {
      timeData[todayKey] = {};
    }
    timeData[todayKey][domain] = (timeData[todayKey][domain] || 0) + ms;
    await chrome.storage.local.set({ timeData });
  }).catch((err) => {
    console.error('addTime failed:', err);
  });
  return writeLock;
}

// ─── Site Configs (chrome.storage.local) ───

/**
 * Get site configs. Returns { siteConfigs: {...}, defaultLimitMs: number }
 */
export async function getConfigs() {
  const result = await chrome.storage.local.get(['siteConfigs', 'defaultLimitMs']);
  return {
    siteConfigs: result.siteConfigs || {},
    defaultLimitMs: result.defaultLimitMs ?? 3600000, // 60 min default
  };
}

/**
 * Set limit for a specific site. Pass null for unlimited.
 */
export async function setSiteLimit(domain, limitMs) {
  const { siteConfigs } = await getConfigs();
  siteConfigs[domain] = { limitMs };
  await chrome.storage.local.set({ siteConfigs });
}

/**
 * Remove a site's custom config (falls back to default).
 */
export async function removeSiteLimit(domain) {
  const { siteConfigs } = await getConfigs();
  delete siteConfigs[domain];
  await chrome.storage.local.set({ siteConfigs });
}

/**
 * Set the default time limit.
 */
export async function setDefaultLimit(limitMs) {
  await chrome.storage.local.set({ defaultLimitMs: limitMs });
}

/**
 * Get the effective limit for a domain.
 * Returns milliseconds, or null if unlimited.
 */
export async function getLimitForDomain(domain) {
  const { siteConfigs, defaultLimitMs } = await getConfigs();
  if (domain in siteConfigs) {
    return siteConfigs[domain].limitMs; // may be null (unlimited)
  }
  return defaultLimitMs;
}

// ─── Active Session (chrome.storage.session) ───

/**
 * Get the current active session. Returns { domain, startTime } or null.
 */
export async function getActiveSession() {
  const result = await chrome.storage.session.get('activeSession');
  return result.activeSession || null;
}

/**
 * Set the current active session.
 */
export async function setActiveSession(session) {
  await chrome.storage.session.set({ activeSession: session });
}

/**
 * Clear the active session (e.g., when Chrome loses focus).
 */
export async function clearActiveSession() {
  await chrome.storage.session.remove('activeSession');
}

// ─── Notified Today (chrome.storage.session) ───

/**
 * Get the set of domains already notified today.
 */
export async function getNotifiedToday() {
  const result = await chrome.storage.session.get('notifiedToday');
  return result.notifiedToday || {};
}

/**
 * Mark a domain as notified today.
 */
export async function addNotifiedToday(domain) {
  const notified = await getNotifiedToday();
  notified[domain] = true;
  await chrome.storage.session.set({ notifiedToday: notified });
}

/**
 * Clear the notified set (called at midnight).
 */
export async function clearNotifiedToday() {
  await chrome.storage.session.remove('notifiedToday');
}

// ─── Data Cleanup ───

/**
 * Format a Date as YYYY-MM-DD using local time (consistent with getTodayKey).
 */
function formatDateKey(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Remove time data older than 90 days.
 */
export async function cleanupOldData() {
  const timeData = await getTimeData();
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 90);
  const cutoffKey = formatDateKey(cutoff);

  let changed = false;
  for (const dateKey of Object.keys(timeData)) {
    if (dateKey < cutoffKey) {
      delete timeData[dateKey];
      changed = true;
    }
  }
  if (changed) {
    await chrome.storage.local.set({ timeData });
  }
}
