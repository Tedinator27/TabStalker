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
const dateDisplay = document.getElementById('date-display');
const searchInput = document.getElementById('search-input');
const defaultLimitInput = document.getElementById('default-limit-input');
const setDefaultBtn = document.getElementById('set-default-btn');
const siteTableBody = document.getElementById('site-table-body');
const trendFilter = document.getElementById('trend-filter');
const avgDailyEl = document.getElementById('avg-daily');
const topSiteEl = document.getElementById('top-site');
const breachCountEl = document.getElementById('breach-count');

let todayChart = null;
let trendChart = null;

// ─── Init ───

async function init() {
  const today = new Date();
  dateDisplay.textContent = today.toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });

  const { defaultLimitMs } = await getConfigs();
  defaultLimitInput.value = Math.round(defaultLimitMs / 60000);

  await renderTodayChart();
  await renderSiteTable();
  await populateTrendFilter();
  await renderTrendChart('all');
  await renderSummary();
}

// ─── Today's Chart ───

async function renderTodayChart() {
  const todayData = await getTodayData();
  const session = await getActiveSession();

  // Build entries with totals
  const entries = [];
  for (const [domain, ms] of Object.entries(todayData)) {
    let total = ms;
    if (session && session.domain === domain) {
      total += Date.now() - session.startTime;
    }
    entries.push({ domain, total });
  }
  entries.sort((a, b) => b.total - a.total);

  const labels = entries.map(e => e.domain);
  const data = entries.map(e => Math.round(e.total / 60000)); // minutes

  // Color based on limit percentage
  const colors = await Promise.all(entries.map(async (e) => {
    const limit = await getLimitForDomain(e.domain);
    if (limit === null) return '#a0aec0'; // gray — no limit
    const pct = e.total / limit;
    if (pct >= 1) return '#e53e3e'; // red
    if (pct >= 0.5) return '#d69e2e'; // yellow
    return '#38a169'; // green
  }));

  const ctx = document.getElementById('today-chart').getContext('2d');
  if (todayChart) todayChart.destroy();

  todayChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Minutes',
        data,
        backgroundColor: colors,
        borderRadius: 4,
      }],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => formatTime(ctx.raw * 60000),
          },
        },
      },
      scales: {
        x: { title: { display: true, text: 'Minutes' }, beginAtZero: true },
        y: { ticks: { font: { size: 12 } } },
      },
    },
  });
}

// ─── Site Table ───

/**
 * Create a table cell (<td>) with text content.
 */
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

  // Collect all known domains (from today's data + configs)
  const domains = new Set([...Object.keys(todayData), ...Object.keys(siteConfigs)]);
  const rows = [];

  for (const domain of domains) {
    if (filter && !domain.includes(filter.toLowerCase())) continue;

    let total = todayData[domain] || 0;
    if (session && session.domain === domain) {
      total += Date.now() - session.startTime;
    }

    const limit = (domain in siteConfigs) ? siteConfigs[domain].limitMs : defaultLimitMs;
    let statusText, statusClass;

    if (limit === null) {
      statusText = 'Unlimited';
      statusClass = '';
    } else {
      const pct = Math.round((total / limit) * 100);
      if (pct >= 100) {
        statusText = `${pct}% — Over!`;
        statusClass = 'status-over';
      } else if (pct >= 50) {
        statusText = `${pct}%`;
        statusClass = 'status-warn';
      } else {
        statusText = `${pct}%`;
        statusClass = 'status-ok';
      }
    }

    rows.push({ domain, total, limit, statusText, statusClass });
  }

  rows.sort((a, b) => b.total - a.total);
  siteTableBody.replaceChildren(); // Clear safely

  for (const row of rows) {
    const tr = document.createElement('tr');
    const limitMinutes = row.limit !== null ? Math.round(row.limit / 60000) : '';

    // Domain cell
    tr.appendChild(createCell(row.domain));

    // Today's time cell
    tr.appendChild(createCell(formatTime(row.total)));

    // Limit input cell
    const limitTd = document.createElement('td');
    const limitInputEl = document.createElement('input');
    limitInputEl.type = 'number';
    limitInputEl.className = 'inline-edit';
    limitInputEl.value = limitMinutes;
    limitInputEl.min = '1';
    limitInputEl.dataset.domain = row.domain;
    limitTd.appendChild(limitInputEl);
    tr.appendChild(limitTd);

    // Status cell
    tr.appendChild(createCell(row.statusText, row.statusClass));

    // Actions cell
    const actionsTd = document.createElement('td');

    const saveBtn = document.createElement('button');
    saveBtn.className = 'btn-sm btn-save';
    saveBtn.dataset.domain = row.domain;
    saveBtn.textContent = 'Save';

    const removeBtn = document.createElement('button');
    removeBtn.className = 'btn-sm btn-remove';
    removeBtn.dataset.domain = row.domain;
    removeBtn.textContent = 'Remove';

    actionsTd.appendChild(saveBtn);
    actionsTd.appendChild(document.createTextNode(' '));
    actionsTd.appendChild(removeBtn);
    tr.appendChild(actionsTd);

    siteTableBody.appendChild(tr);
  }
}

// ─── Trends ───

async function populateTrendFilter() {
  const timeData = await getTimeData();
  const allDomains = new Set();
  for (const dayData of Object.values(timeData)) {
    for (const domain of Object.keys(dayData)) {
      allDomains.add(domain);
    }
  }

  // Clear existing options except "All Sites"
  const allOption = document.createElement('option');
  allOption.value = 'all';
  allOption.textContent = 'All Sites';
  trendFilter.replaceChildren(allOption);

  for (const domain of [...allDomains].sort()) {
    const opt = document.createElement('option');
    opt.value = domain;
    opt.textContent = domain;
    trendFilter.appendChild(opt);
  }
}

async function renderTrendChart(filterDomain) {
  const timeData = await getTimeData();
  const session = await getActiveSession();
  const todayKey = getTodayKey();

  // Build sorted date labels for last 30 days
  const labels = [];
  const today = new Date();
  for (let i = 29; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    labels.push(`${year}-${month}-${day}`);
  }

  const data = labels.map((dateKey) => {
    const dayData = timeData[dateKey] || {};
    let total;
    if (filterDomain === 'all') {
      total = Object.values(dayData).reduce((sum, ms) => sum + ms, 0);
      // Add active session time for today
      if (dateKey === todayKey && session) {
        total += Date.now() - session.startTime;
      }
    } else {
      total = dayData[filterDomain] || 0;
      // Add active session time for today if matching domain
      if (dateKey === todayKey && session && session.domain === filterDomain) {
        total += Date.now() - session.startTime;
      }
    }
    return Math.round(total / 60000);
  });

  // Short labels (MM/DD)
  const shortLabels = labels.map((d) => {
    const parts = d.split('-');
    return `${parts[1]}/${parts[2]}`;
  });

  const ctx = document.getElementById('trend-chart').getContext('2d');
  if (trendChart) trendChart.destroy();

  trendChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: shortLabels,
      datasets: [{
        label: filterDomain === 'all' ? 'Total Minutes' : `${filterDomain} (min)`,
        data,
        borderColor: '#4a90d9',
        backgroundColor: 'rgba(74, 144, 217, 0.1)',
        fill: true,
        tension: 0.3,
        pointRadius: 3,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => formatTime(ctx.raw * 60000),
          },
        },
      },
      scales: {
        x: { ticks: { maxRotation: 45, font: { size: 10 } } },
        y: { title: { display: true, text: 'Minutes' }, beginAtZero: true },
      },
    },
  });
}

// ─── Summary Cards ───

async function renderSummary() {
  const timeData = await getTimeData();
  const { siteConfigs, defaultLimitMs } = await getConfigs();

  // Average daily total (over days that have data)
  const dayTotals = [];
  const domainTotals = {};

  for (const [dateKey, dayData] of Object.entries(timeData)) {
    let dayTotal = 0;
    for (const [domain, ms] of Object.entries(dayData)) {
      dayTotal += ms;
      domainTotals[domain] = (domainTotals[domain] || 0) + ms;
    }
    dayTotals.push(dayTotal);
  }

  if (dayTotals.length > 0) {
    const avg = dayTotals.reduce((a, b) => a + b, 0) / dayTotals.length;
    avgDailyEl.textContent = formatTime(avg);
  }

  // Most visited site (by total time)
  let topDomain = '—';
  let topMs = 0;
  for (const [domain, ms] of Object.entries(domainTotals)) {
    if (ms > topMs) {
      topMs = ms;
      topDomain = domain;
    }
  }
  topSiteEl.textContent = topDomain;

  // Breach count: how many times a domain exceeded its limit on a given day
  // Note: uses current limit configs, not historical — limits may have changed
  let breaches = 0;
  for (const [dateKey, dayData] of Object.entries(timeData)) {
    for (const [domain, ms] of Object.entries(dayData)) {
      const limit = (domain in siteConfigs) ? siteConfigs[domain].limitMs : defaultLimitMs;
      if (limit !== null && ms >= limit) {
        breaches++;
      }
    }
  }
  breachCountEl.textContent = String(breaches);
}

// ─── Event Handlers ───

searchInput.addEventListener('input', () => {
  renderSiteTable(searchInput.value);
});

setDefaultBtn.addEventListener('click', async () => {
  const minutes = parseInt(defaultLimitInput.value, 10);
  if (isNaN(minutes) || minutes < 1 || minutes > 1440) return; // max 24 hours
  await setDefaultLimit(minutes * 60000);
  await renderSiteTable(searchInput.value);
  await renderTodayChart();
});

siteTableBody.addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;

  const domain = btn.dataset.domain;

  if (btn.classList.contains('btn-save')) {
    const input = siteTableBody.querySelector(`input[data-domain="${CSS.escape(domain)}"]`);
    const minutes = parseInt(input.value, 10);
    if (isNaN(minutes) || minutes < 1 || minutes > 1440) return; // max 24 hours
    await setSiteLimit(domain, minutes * 60000);
    await renderSiteTable(searchInput.value);
    await renderTodayChart();
  }

  if (btn.classList.contains('btn-remove')) {
    await removeSiteLimit(domain);
    await renderSiteTable(searchInput.value);
    await renderTodayChart();
  }
});

trendFilter.addEventListener('change', () => {
  renderTrendChart(trendFilter.value);
});

// Init
init();
