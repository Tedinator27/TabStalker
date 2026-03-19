import { formatTime, getTodayKey } from '../utils.js';
import {
  getTimeData,
  getTodayData,
  getActiveSession,
  getConfigs,
  setSiteLimit,
  removeSiteLimit,
  setDefaultLimit,
  getLimitForDomain,
} from '../storage.js';

// ─── Elements ───
const todayTotalEl = document.getElementById('today-total');
const todayCompareEl = document.getElementById('today-compare');
const avgDailyEl = document.getElementById('avg-daily');
const siteCountEl = document.getElementById('site-count');
const breachCountEl = document.getElementById('breach-count');
const breachWidget = document.getElementById('breach-widget');
const topSiteEl = document.getElementById('top-site');
const topSiteTimeEl = document.getElementById('top-site-time');
const topSiteBarEl = document.getElementById('top-site-bar');
const topSiteSubEl = document.getElementById('top-site-sub');
const leaderboardEl = document.getElementById('leaderboard');
const searchInput = document.getElementById('search-input');
const defaultLimitInput = document.getElementById('default-limit-input');
const setDefaultBtn = document.getElementById('set-default-btn');
const siteTableBody = document.getElementById('site-table-body');
const tableEmpty = document.getElementById('table-empty');
const trendFilter = document.getElementById('trend-filter');
const periodSelector = document.getElementById('period-selector');
const footerTime = document.getElementById('footer-time');

let todayChart = null;
let trendChart = null;
let currentPeriodDays = 30;

// ─── Chart.js Dark Theme ───
Chart.defaults.color = '#7a7fa0';
Chart.defaults.borderColor = 'rgba(255, 255, 255, 0.05)';
Chart.defaults.font.family = "'Inter', -apple-system, BlinkMacSystemFont, sans-serif";

// ─── Helpers ───

function getYesterdayKey() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function updateFooterClock() {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, '0');
  const m = String(now.getMinutes()).padStart(2, '0');
  footerTime.textContent = `${h}:${m}`;
}

// ─── Init ───

async function init() {
  updateFooterClock();
  setInterval(updateFooterClock, 30000);

  const { defaultLimitMs } = await getConfigs();
  defaultLimitInput.value = Math.round(defaultLimitMs / 60000);

  await renderStatCards();
  await renderTodayChart();
  await renderLeaderboard();
  await renderFocusSite();
  await populateTrendFilter();
  await renderTrendChart('all', currentPeriodDays);
  await renderSiteTable();
}

// ─── Stat Cards ───

async function renderStatCards() {
  const todayData = await getTodayData();
  const session = await getActiveSession();
  const timeData = await getTimeData();
  const { siteConfigs, defaultLimitMs } = await getConfigs();

  // Today's total
  let todayTotal = 0;
  const todayDomains = new Set(Object.keys(todayData));
  for (const [domain, ms] of Object.entries(todayData)) {
    todayTotal += ms;
    if (session && session.domain === domain) {
      todayTotal += Date.now() - session.startTime;
    }
  }
  if (session && !todayDomains.has(session.domain)) {
    todayTotal += Date.now() - session.startTime;
    todayDomains.add(session.domain);
  }
  todayTotalEl.textContent = formatTime(todayTotal);
  siteCountEl.textContent = String(todayDomains.size);

  // Compare vs yesterday
  const ydayKey = getYesterdayKey();
  const ydayData = timeData[ydayKey] || {};
  const ydayTotal = Object.values(ydayData).reduce((s, v) => s + v, 0);
  if (ydayTotal > 0) {
    const diff = todayTotal - ydayTotal;
    const pct = Math.round(Math.abs(diff) / ydayTotal * 100);
    const arrow = diff > 0 ? '\u25B2' : diff < 0 ? '\u25BC' : '';
    const cls = diff > 0 ? 'up' : diff < 0 ? 'down' : 'neutral';
    todayCompareEl.className = `kpi-compare ${cls}`;
    todayCompareEl.textContent = `${arrow} ${pct}% vs yesterday`;
  } else {
    todayCompareEl.className = 'kpi-compare neutral';
    todayCompareEl.textContent = '';
  }

  // Average daily
  const dayTotals = [];
  for (const dayData of Object.values(timeData)) {
    dayTotals.push(Object.values(dayData).reduce((s, v) => s + v, 0));
  }
  if (dayTotals.length > 0) {
    avgDailyEl.textContent = formatTime(dayTotals.reduce((a, b) => a + b, 0) / dayTotals.length);
  }

  // Breach count
  let breaches = 0;
  for (const dayData of Object.values(timeData)) {
    for (const [domain, ms] of Object.entries(dayData)) {
      const limit = (domain in siteConfigs) ? siteConfigs[domain].limitMs : defaultLimitMs;
      if (limit !== null && ms >= limit) breaches++;
    }
  }
  breachCountEl.textContent = String(breaches);
  breachWidget.classList.toggle('alert', breaches > 0);
}

// ─── Leaderboard ───

async function renderLeaderboard() {
  const todayData = await getTodayData();
  const session = await getActiveSession();

  const entries = [];
  for (const [domain, ms] of Object.entries(todayData)) {
    let total = ms;
    if (session && session.domain === domain) {
      total += Date.now() - session.startTime;
    }
    entries.push({ domain, total });
  }
  entries.sort((a, b) => b.total - a.total);
  const top = entries.slice(0, 8);
  const maxMs = top.length > 0 ? top[0].total : 1;

  leaderboardEl.replaceChildren();
  top.forEach((e, i) => {
    const row = document.createElement('div');
    row.className = 'lb-row';

    const rank = document.createElement('div');
    rank.className = `lb-rank ${i < 3 ? `lb-rank-${i + 1}` : 'lb-rank-default'}`;
    rank.textContent = String(i + 1);

    const domain = document.createElement('div');
    domain.className = 'lb-domain';
    domain.textContent = e.domain;

    const barWrap = document.createElement('div');
    barWrap.className = 'lb-bar-wrap';
    const bar = document.createElement('div');
    bar.className = 'lb-bar';
    bar.style.width = `${Math.round((e.total / maxMs) * 100)}%`;
    barWrap.appendChild(bar);

    const time = document.createElement('div');
    time.className = 'lb-time';
    time.textContent = formatTime(e.total);

    row.appendChild(rank);
    row.appendChild(domain);
    row.appendChild(barWrap);
    row.appendChild(time);
    leaderboardEl.appendChild(row);
  });
}

// ─── Focus / Most Visited Site ───

async function renderFocusSite() {
  const timeData = await getTimeData();
  const domainTotals = {};
  let grandTotal = 0;

  for (const dayData of Object.values(timeData)) {
    for (const [domain, ms] of Object.entries(dayData)) {
      domainTotals[domain] = (domainTotals[domain] || 0) + ms;
      grandTotal += ms;
    }
  }

  let topDomain = '—';
  let topMs = 0;
  for (const [domain, ms] of Object.entries(domainTotals)) {
    if (ms > topMs) { topMs = ms; topDomain = domain; }
  }

  topSiteEl.textContent = topDomain;
  topSiteTimeEl.textContent = formatTime(topMs);
  const pct = grandTotal > 0 ? Math.round((topMs / grandTotal) * 100) : 0;
  topSiteBarEl.style.width = `${pct}%`;
  topSiteSubEl.textContent = `${pct}% of total screen time`;
}

// ─── Today's Chart ───

async function renderTodayChart() {
  const todayData = await getTodayData();
  const session = await getActiveSession();

  const entries = [];
  for (const [domain, ms] of Object.entries(todayData)) {
    let total = ms;
    if (session && session.domain === domain) total += Date.now() - session.startTime;
    entries.push({ domain, total });
  }
  entries.sort((a, b) => b.total - a.total);

  const labels = entries.map(e => e.domain);
  const data = entries.map(e => Math.round(e.total / 60000));

  const colors = await Promise.all(entries.map(async (e) => {
    const limit = await getLimitForDomain(e.domain);
    if (limit === null) return '#7a7fa0';
    const pct = e.total / limit;
    if (pct >= 1) return '#ff5252';
    if (pct >= 0.5) return '#ffd600';
    return '#00bcd4';
  }));

  const ctx = document.getElementById('today-chart').getContext('2d');
  if (todayChart) todayChart.destroy();

  todayChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{ data, backgroundColor: colors, borderRadius: 3, maxBarThickness: 24 }],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#161934',
          titleColor: '#fff',
          bodyColor: '#c8cce0',
          borderColor: '#2e3358',
          borderWidth: 1,
          padding: 8,
          cornerRadius: 4,
          callbacks: { label: (ctx) => ` ${formatTime(ctx.raw * 60000)}` },
        },
      },
      scales: {
        x: {
          grid: { color: 'rgba(255,255,255,0.04)' },
          ticks: { font: { size: 10, weight: 500 } },
          beginAtZero: true,
        },
        y: {
          grid: { display: false },
          ticks: { font: { size: 11, weight: 600 }, color: '#c8cce0' },
        },
      },
    },
  });
}

// ─── Site Table ───

function createCell(text, className) {
  const td = document.createElement('td');
  td.textContent = text;
  if (className) td.className = className;
  return td;
}

async function renderSiteTable(filter = '') {
  const todayData = await getTodayData();
  const session = await getActiveSession();
  const { siteConfigs, defaultLimitMs } = await getConfigs();

  const domains = new Set([...Object.keys(todayData), ...Object.keys(siteConfigs)]);
  const rows = [];

  for (const domain of domains) {
    if (filter && !domain.includes(filter.toLowerCase())) continue;
    let total = todayData[domain] || 0;
    if (session && session.domain === domain) total += Date.now() - session.startTime;

    const limit = (domain in siteConfigs) ? siteConfigs[domain].limitMs : defaultLimitMs;
    let statusText, statusClass;
    if (limit === null) {
      statusText = 'Unlimited';
      statusClass = '';
    } else {
      const pct = Math.round((total / limit) * 100);
      if (pct >= 100) { statusText = `${pct}% Over`; statusClass = 'status-over'; }
      else if (pct >= 50) { statusText = `${pct}%`; statusClass = 'status-warn'; }
      else { statusText = `${pct}%`; statusClass = 'status-ok'; }
    }
    rows.push({ domain, total, limit, statusText, statusClass });
  }

  rows.sort((a, b) => b.total - a.total);
  siteTableBody.replaceChildren();

  if (rows.length === 0) { tableEmpty.style.display = 'block'; return; }
  tableEmpty.style.display = 'none';

  for (const row of rows) {
    const tr = document.createElement('tr');
    const limitMin = row.limit !== null ? Math.round(row.limit / 60000) : '';

    tr.appendChild(createCell(row.domain, 'td-domain'));
    tr.appendChild(createCell(formatTime(row.total)));

    // Limit input
    const limitTd = document.createElement('td');
    const inp = document.createElement('input');
    inp.type = 'number'; inp.className = 'inline-edit';
    inp.value = limitMin; inp.min = '1'; inp.dataset.domain = row.domain;
    limitTd.appendChild(inp);
    tr.appendChild(limitTd);

    // Status with dot
    const statusTd = document.createElement('td');
    if (row.statusClass) {
      const wrap = document.createElement('span');
      wrap.className = row.statusClass;
      const dot = document.createElement('span');
      dot.className = 'status-dot';
      wrap.appendChild(dot);
      wrap.appendChild(document.createTextNode(` ${row.statusText}`));
      statusTd.appendChild(wrap);
    } else {
      statusTd.textContent = row.statusText;
      statusTd.style.color = '#7a7fa0';
    }
    tr.appendChild(statusTd);

    // Actions
    const actTd = document.createElement('td');
    actTd.style.display = 'flex';
    actTd.style.gap = '4px';
    const saveBtn = document.createElement('button');
    saveBtn.className = 'btn-sm btn-save'; saveBtn.dataset.domain = row.domain; saveBtn.textContent = 'Save';
    const rmBtn = document.createElement('button');
    rmBtn.className = 'btn-sm btn-remove'; rmBtn.dataset.domain = row.domain; rmBtn.textContent = 'Remove';
    actTd.appendChild(saveBtn); actTd.appendChild(rmBtn);
    tr.appendChild(actTd);

    siteTableBody.appendChild(tr);
  }
}

// ─── Trends ───

async function populateTrendFilter() {
  const timeData = await getTimeData();
  const allDomains = new Set();
  for (const dayData of Object.values(timeData)) {
    for (const domain of Object.keys(dayData)) allDomains.add(domain);
  }
  const allOpt = document.createElement('option');
  allOpt.value = 'all'; allOpt.textContent = 'All Sites';
  trendFilter.replaceChildren(allOpt);
  for (const domain of [...allDomains].sort()) {
    const opt = document.createElement('option');
    opt.value = domain; opt.textContent = domain;
    trendFilter.appendChild(opt);
  }
}

function buildDateLabels(n) {
  const labels = []; const today = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(today); d.setDate(d.getDate() - i);
    labels.push(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`);
  }
  return labels;
}

async function renderTrendChart(filterDomain, numDays) {
  const timeData = await getTimeData();
  const session = await getActiveSession();
  const todayKey = getTodayKey();
  const labels = buildDateLabels(numDays);

  const data = labels.map((dk) => {
    const dd = timeData[dk] || {};
    let total;
    if (filterDomain === 'all') {
      total = Object.values(dd).reduce((s, v) => s + v, 0);
      if (dk === todayKey && session) total += Date.now() - session.startTime;
    } else {
      total = dd[filterDomain] || 0;
      if (dk === todayKey && session && session.domain === filterDomain) total += Date.now() - session.startTime;
    }
    return Math.round(total / 60000);
  });

  const shortLabels = labels.map((d, i) => {
    const p = d.split('-');
    const lbl = `${p[1]}/${p[2]}`;
    if (numDays > 30 && i % 7 !== 0 && i !== labels.length - 1) return '';
    if (numDays <= 30 && numDays > 14 && i % 2 !== 0 && i !== labels.length - 1) return '';
    return lbl;
  });

  const ctx = document.getElementById('trend-chart').getContext('2d');
  if (trendChart) trendChart.destroy();

  const gradient = ctx.createLinearGradient(0, 0, 0, 280);
  gradient.addColorStop(0, 'rgba(0, 188, 212, 0.25)');
  gradient.addColorStop(1, 'rgba(0, 188, 212, 0)');

  trendChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: shortLabels,
      datasets: [{
        data,
        borderColor: '#00bcd4',
        backgroundColor: gradient,
        fill: true,
        tension: 0.35,
        pointRadius: numDays > 14 ? 0 : 3,
        pointHoverRadius: 5,
        pointBackgroundColor: '#00bcd4',
        pointBorderColor: '#232848',
        pointBorderWidth: 2,
        borderWidth: 2,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#161934',
          titleColor: '#fff',
          bodyColor: '#c8cce0',
          borderColor: '#2e3358',
          borderWidth: 1,
          padding: 8,
          cornerRadius: 4,
          callbacks: {
            title: (items) => labels[items[0].dataIndex],
            label: (ctx) => ` ${formatTime(ctx.raw * 60000)}`,
          },
        },
      },
      scales: {
        x: {
          grid: { color: 'rgba(255,255,255,0.04)' },
          ticks: { maxRotation: 0, font: { size: 10, weight: 500 }, autoSkip: false },
        },
        y: {
          grid: { color: 'rgba(255,255,255,0.04)' },
          beginAtZero: true,
          ticks: { font: { size: 10, weight: 500 } },
        },
      },
    },
  });
}

// ─── Event Handlers ───

searchInput.addEventListener('input', () => renderSiteTable(searchInput.value));

setDefaultBtn.addEventListener('click', async () => {
  const min = parseInt(defaultLimitInput.value, 10);
  if (isNaN(min) || min < 1 || min > 1440) return;
  await setDefaultLimit(min * 60000);
  await Promise.all([renderSiteTable(searchInput.value), renderTodayChart(), renderStatCards()]);
});

siteTableBody.addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const domain = btn.dataset.domain;
  if (btn.classList.contains('btn-save')) {
    const input = siteTableBody.querySelector(`input[data-domain="${CSS.escape(domain)}"]`);
    const min = parseInt(input.value, 10);
    if (isNaN(min) || min < 1 || min > 1440) return;
    await setSiteLimit(domain, min * 60000);
  }
  if (btn.classList.contains('btn-remove')) await removeSiteLimit(domain);
  await Promise.all([renderSiteTable(searchInput.value), renderTodayChart(), renderStatCards()]);
});

trendFilter.addEventListener('change', () => renderTrendChart(trendFilter.value, currentPeriodDays));

periodSelector.addEventListener('click', (e) => {
  const btn = e.target.closest('.period-btn');
  if (!btn) return;
  currentPeriodDays = parseInt(btn.dataset.days, 10);
  for (const b of periodSelector.querySelectorAll('.period-btn')) b.classList.toggle('active', b === btn);
  renderTrendChart(trendFilter.value, currentPeriodDays);
});

// Init
init();
