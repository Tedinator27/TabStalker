import { extractDomain, formatTime } from '../utils.js';
import {
  getTodayData,
  getActiveSession,
  getConfigs,
  setSiteLimit,
  removeSiteLimit,
  getLimitForDomain,
} from '../storage.js';

const domainEl = document.getElementById('domain');
const timeEl = document.getElementById('time-today');
const limitInput = document.getElementById('limit-input');
const setLimitBtn = document.getElementById('set-limit-btn');
const clearLimitBtn = document.getElementById('clear-limit-btn');
const limitStatusEl = document.getElementById('limit-status');
const approachingList = document.getElementById('approaching-list');
const noApproaching = document.getElementById('no-approaching');
const dashboardBtn = document.getElementById('dashboard-btn');

let currentDomain = null;

async function init() {
  // Get current tab
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentDomain = tab ? extractDomain(tab.url) : null;

  if (currentDomain) {
    domainEl.textContent = currentDomain;
    await updateCurrentSite();
    await updateApproachingList();
  } else {
    domainEl.textContent = 'Not tracking';
    timeEl.textContent = '—';
  }
}

async function updateCurrentSite() {
  const todayData = await getTodayData();
  const session = await getActiveSession();

  let totalMs = todayData[currentDomain] || 0;
  if (session && session.domain === currentDomain) {
    totalMs += Date.now() - session.startTime;
  }
  timeEl.textContent = `${formatTime(totalMs)} today`;

  // Show current limit
  const limit = await getLimitForDomain(currentDomain);
  if (limit === null) {
    limitStatusEl.textContent = 'No limit set';
    limitStatusEl.className = 'limit-status';
    limitInput.value = '';
  } else {
    const limitMin = Math.round(limit / 60000);
    limitInput.value = limitMin;
    const pct = Math.round((totalMs / limit) * 100);
    if (totalMs >= limit) {
      limitStatusEl.textContent = `Over limit! (${pct}%)`;
      limitStatusEl.className = 'limit-status over';
    } else {
      limitStatusEl.textContent = `${pct}% of ${formatTime(limit)} limit`;
      limitStatusEl.className = 'limit-status';
    }
  }
}

async function updateApproachingList() {
  const todayData = await getTodayData();
  const { siteConfigs, defaultLimitMs } = await getConfigs();
  const session = await getActiveSession();
  const items = [];

  for (const [domain, ms] of Object.entries(todayData)) {
    if (domain === currentDomain) continue; // Already shown above

    const limit = (domain in siteConfigs) ? siteConfigs[domain].limitMs : defaultLimitMs;
    if (limit === null) continue;

    let total = ms;
    if (session && session.domain === domain) {
      total += Date.now() - session.startTime;
    }

    const pct = Math.round((total / limit) * 100);
    if (pct >= 50) {
      items.push({ domain, pct });
    }
  }

  items.sort((a, b) => b.pct - a.pct);
  approachingList.replaceChildren(); // Clear safely

  if (items.length === 0) {
    noApproaching.style.display = 'block';
    return;
  }

  noApproaching.style.display = 'none';
  for (const item of items) {
    const li = document.createElement('li');

    const nameSpan = document.createElement('span');
    nameSpan.className = 'domain-name';
    nameSpan.textContent = item.domain;

    const pctSpan = document.createElement('span');
    pctSpan.className = `domain-pct ${item.pct >= 100 ? 'danger' : 'warn'}`;
    pctSpan.textContent = `${item.pct}%`;

    li.appendChild(nameSpan);
    li.appendChild(pctSpan);
    approachingList.appendChild(li);
  }
}

// ─── Event Handlers ───

setLimitBtn.addEventListener('click', async () => {
  if (!currentDomain) return;
  const minutes = parseInt(limitInput.value, 10);
  if (isNaN(minutes) || minutes < 1 || minutes > 1440) return; // max 24 hours
  await setSiteLimit(currentDomain, minutes * 60000);
  await updateCurrentSite();
});

clearLimitBtn.addEventListener('click', async () => {
  if (!currentDomain) return;
  await removeSiteLimit(currentDomain);
  await updateCurrentSite();
});

dashboardBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('src/dashboard/dashboard.html') });
});

// Init
init();
