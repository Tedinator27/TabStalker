import { extractDomain } from './utils.js';
import {
  addTime,
  getActiveSession,
  setActiveSession,
  clearActiveSession,
  getConfigs,
  getTodayData,
  getNotifiedToday,
  addNotifiedToday,
  clearNotifiedToday,
  cleanupOldData,
} from './storage.js';

// ─── Session Flush ───

// Cap session at 4 hours to guard against clock skew / machine sleep
const MAX_SESSION_MS = 4 * 60 * 60 * 1000;

/**
 * Flush the current active session — calculate elapsed time, persist it,
 * and clear the session. Returns the flushed domain or null.
 */
async function flushSession() {
  const session = await getActiveSession();
  if (!session) return null;

  const rawElapsed = Date.now() - session.startTime;
  const elapsed = Math.min(Math.max(rawElapsed, 0), MAX_SESSION_MS);
  if (elapsed > 0) {
    await addTime(session.domain, elapsed);
  }
  await clearActiveSession();
  return session.domain;
}

/**
 * Start tracking a new domain. Flushes any existing session first.
 */
async function startTracking(domain) {
  await flushSession();
  if (domain) {
    await setActiveSession({ domain, startTime: Date.now() });
  }
}

/**
 * Get the domain of the currently active tab in the focused window.
 * Returns null if no trackable tab is active.
 */
async function getActiveDomain() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab && tab.url) {
      return extractDomain(tab.url);
    }
  } catch {
    // tabs.query can fail if no window is focused
  }
  return null;
}

/**
 * Get capped current session elapsed time.
 */
function getCappedElapsed(session) {
  return Math.min(Math.max(Date.now() - session.startTime, 0), MAX_SESSION_MS);
}

// ─── Event Listeners ───

// Tab switched
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    const domain = extractDomain(tab.url);
    await startTracking(domain);
  } catch {
    // Tab may not exist anymore
  }
});

// URL changed in a tab (same-tab navigation)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (!changeInfo.url) return; // Only care about URL changes
  // Only track if this tab is the active tab in the focused window
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (activeTab && activeTab.id === tabId) {
      const domain = extractDomain(changeInfo.url);
      await startTracking(domain);
    }
  } catch {
    // Ignore errors
  }
});

// Window focus changed
chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    // Chrome lost focus entirely — pause tracking
    await flushSession();
  } else {
    // Switched to a different window — track its active tab
    const domain = await getActiveDomain();
    await startTracking(domain);
  }
});

// System idle/locked
chrome.idle.onStateChanged.addListener(async (state) => {
  if (state === 'active') {
    // User came back — resume tracking
    const domain = await getActiveDomain();
    await startTracking(domain);
  } else {
    // idle or locked — pause tracking
    await flushSession();
  }
});

// Set idle detection threshold (60 seconds)
chrome.idle.setDetectionInterval(60);

// ─── Alarms ───

// Get millisecond timestamp for next local midnight
function getNextMidnightMs() {
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return midnight.getTime();
}

// Create alarms on install/startup
function setupAlarms() {
  chrome.alarms.create('checkLimits', { periodInMinutes: 1 });
  chrome.alarms.create('dailyCleanup', {
    when: getNextMidnightMs(),
    periodInMinutes: 1440,
  });
}

chrome.runtime.onInstalled.addListener(setupAlarms);
chrome.runtime.onStartup.addListener(setupAlarms);

// Handle alarms
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'checkLimits') {
    await checkLimits();
  } else if (alarm.name === 'dailyCleanup') {
    await cleanupOldData();
    await clearNotifiedToday();
  }
});

// ─── Limit Checking & Notifications ───

async function checkLimits() {
  const session = await getActiveSession();
  if (!session) return;

  const { siteConfigs, defaultLimitMs } = await getConfigs();
  const limit = (session.domain in siteConfigs)
    ? siteConfigs[session.domain].limitMs
    : defaultLimitMs;
  if (limit === null) return; // Unlimited

  const todayData = await getTodayData();
  const accumulated = todayData[session.domain] || 0;
  const currentElapsed = getCappedElapsed(session);
  const totalTime = accumulated + currentElapsed;

  if (totalTime >= limit) {
    const notified = await getNotifiedToday();
    if (!notified[session.domain]) {
      await sendNotification(session.domain, totalTime);
      await addNotifiedToday(session.domain);
    }
  }

  await updateBadge();
}

async function sendNotification(domain, totalTimeMs) {
  const minutes = Math.floor(totalTimeMs / 60000);
  let timeStr;
  if (minutes >= 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    timeStr = `${h}h ${m}m`;
  } else {
    timeStr = `${minutes}m`;
  }

  // Use extension icon for reliability — external favicon URLs are unreliable in MV3
  const iconUrl = 'icons/icon128.png';

  chrome.notifications.create(`limit-${domain}`, {
    type: 'basic',
    iconUrl,
    title: 'TabStalker — Time Limit Reached',
    message: `You've been on ${domain} for ${timeStr} — that's your limit!`,
    priority: 2,
  });
}

async function updateBadge() {
  const todayData = await getTodayData();
  const session = await getActiveSession();
  const { siteConfigs, defaultLimitMs } = await getConfigs();

  // Count domains over their limit (single config read, no N+1)
  let overLimitCount = 0;
  for (const domain of Object.keys(todayData)) {
    const limit = (domain in siteConfigs) ? siteConfigs[domain].limitMs : defaultLimitMs;
    if (limit === null) continue;

    let total = todayData[domain];
    // Add current session time if this is the active domain (capped)
    if (session && session.domain === domain) {
      total += getCappedElapsed(session);
    }

    if (total >= limit) {
      overLimitCount++;
    }
  }

  if (overLimitCount > 0) {
    await chrome.action.setBadgeText({ text: String(overLimitCount) });
    await chrome.action.setBadgeBackgroundColor({ color: '#e53e3e' });
  } else {
    await chrome.action.setBadgeText({ text: '' });
  }
}

// ─── Service Worker Startup ───
// On startup, resume tracking if there's a persisted session
(async () => {
  const session = await getActiveSession();
  if (session) {
    // Session survived a worker restart — the startTime is still valid
    // because chrome.storage.session persists across worker restarts
    // Just verify we're still on the same domain
    const currentDomain = await getActiveDomain();
    if (currentDomain !== session.domain) {
      await flushSession();
      if (currentDomain) {
        await startTracking(currentDomain);
      }
    }
    // If same domain, keep the existing session (time continues from original startTime)
  } else {
    // No session — start fresh
    const domain = await getActiveDomain();
    if (domain) {
      await startTracking(domain);
    }
  }
})();
