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
const todayTotalEl = document.getElementById('today-total');
const avgDailyEl = document.getElementById('avg-daily');
const topSiteEl = document.getElementById('top-site');
const breachCountEl = document.getElementById('breach-count');
const siteCountEl = document.getElementById('site-count');
const searchInput = document.getElementById('search-input');
const defaultLimitInput = document.getElementById('default-limit-input');
const setDefaultBtn = document.getElementById('set-default-btn');
const siteTableBody = document.getElementById('site-table-body');
const tableEmpty = document.getElementById('table-empty');
const trendFilter = document.getElementById('trend-filter');
const periodSelector = document.getElementById('period-selector');

let todayChart = null;
let trendChart = null;
let currentPeriodDays = 30;

// ─── Chart.js Dark Theme Defaults ───
Chart.defaults.color = '#71717a';
Chart.defaults.borderColor = 'rgba(255, 255, 255, 0.06)';
Chart.defaults.font.family = "'Inter', -apple-system, BlinkMacSystemFont, sans-serif";

// ─── Init ───

async function init() {
  const today = new Date();
  dateDisplay.textContent = today.toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });

  const { defaultLimitMs } = await getConfigs();
  defaultLimitInput.value = Math.round(defaultLimitMs / 60000);

  await renderStatCards();
  await renderTodayChart();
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
  for (const [domain, ms] of Object.entries(todayData)) {
    todayTotal += ms;
    if (session && session.domain === domain) {
      todayTotal += Date.now() - session.startTime;
    }
  }
  // If active domain has no entry yet in todayData
  if (session && !(session.domain in todayData)) {
    todayTotal += Date.now() - session.startTime;
  }
  todayTotalEl.textContent = formatTime(todayTotal);

  // Average daily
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

  // Most visited
  let topDomain = '—';
  let topMs = 0;
  for (const [domain, ms] of Object.entries(domainTotals)) {
    if (ms > topMs) { topMs = ms; topDomain = domain; }
  }
  topSiteEl.textContent = topDomain;

  // Breach count (uses current limits, not historical)
  let breaches = 0;
  for (const [dateKey, dayData] of Object.entries(timeData)) {
    for (const [domain, ms] of Object.entries(dayData)) {
      const limit = (domain in siteConfigs) ? siteConfigs[domain].limitMs : defaultLimitMs;
      if (limit !== null && ms >= limit) breaches++;
    }
  }
  breachCountEl.textContent = String(breaches);
}

// ─── Today's Chart ───

async function renderTodayChart() {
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

  siteCountEl.textContent = `${entries.length} site${entries.length !== 1 ? 's' : ''}`;

  const labels = entries.map(e => e.domain);
  const data = entries.map(e => Math.round(e.total / 60000));

  const colors = await Promise.all(entries.map(async (e) => {
    const limit = await getLimitForDomain(e.domain);
    if (limit === null) return 'rgba(161, 161, 170, 0.5)';
    const pct = e.total / limit;
    if (pct >= 1) return '#f87171';
    if (pct >= 0.5) return '#fbbf24';
    return '#34d399';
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
        borderRadius: 6,
        borderSkipped: false,
        maxBarThickness: 28,
      }],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#18181b',
          borderColor: 'rgba(255,255,255,0.1)',
          borderWidth: 1,
          titleColor: '#fafafa',
          bodyColor: '#d4d4d8',
          padding: 10,
          cornerRadius: 8,
          titleFont: { weight: 600 },
          callbacks: {
            label: (ctx) => ` ${formatTime(ctx.raw * 60000)}`,
          },
        },
      },
      scales: {
        x: {
          grid: { color: 'rgba(255,255,255,0.04)', drawBorder: false },
          ticks: { font: { size: 11, weight: 500 } },
          title: { display: true, text: 'Minutes', color: '#52525b', font: { size: 11, weight: 500 } },
          beginAtZero: true,
        },
        y: {
          grid: { display: false },
          ticks: { font: { size: 12, weight: 500 }, color: '#a1a1aa' },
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
        statusText = `${pct}% Over`;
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
  siteTableBody.replaceChildren();

  if (rows.length === 0) {
    tableEmpty.style.display = 'block';
    return;
  }
  tableEmpty.style.display = 'none';

  for (const row of rows) {
    const tr = document.createElement('tr');
    const limitMinutes = row.limit !== null ? Math.round(row.limit / 60000) : '';

    // Domain
    const domainTd = createCell(row.domain);
    domainTd.style.fontWeight = '500';
    domainTd.style.color = '#fafafa';
    tr.appendChild(domainTd);

    // Today time
    tr.appendChild(createCell(formatTime(row.total)));

    // Limit input
    const limitTd = document.createElement('td');
    const limitInputEl = document.createElement('input');
    limitInputEl.type = 'number';
    limitInputEl.className = 'inline-edit';
    limitInputEl.value = limitMinutes;
    limitInputEl.min = '1';
    limitInputEl.dataset.domain = row.domain;
    limitTd.appendChild(limitInputEl);
    tr.appendChild(limitTd);

    // Status
    tr.appendChild(createCell(row.statusText, row.statusClass));

    // Actions
    const actionsTd = document.createElement('td');
    actionsTd.style.display = 'flex';
    actionsTd.style.gap = '6px';

    const saveBtn = document.createElement('button');
    saveBtn.className = 'btn-sm btn-save';
    saveBtn.dataset.domain = row.domain;
    saveBtn.textContent = 'Save';

    const removeBtn = document.createElement('button');
    removeBtn.className = 'btn-sm btn-remove';
    removeBtn.dataset.domain = row.domain;
    removeBtn.textContent = 'Remove';

    actionsTd.appendChild(saveBtn);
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

function buildDateLabels(numDays) {
  const labels = [];
  const today = new Date();
  for (let i = numDays - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    labels.push(`${year}-${month}-${day}`);
  }
  return labels;
}

async function renderTrendChart(filterDomain, numDays) {
  const timeData = await getTimeData();
  const session = await getActiveSession();
  const todayKey = getTodayKey();

  const labels = buildDateLabels(numDays);

  const data = labels.map((dateKey) => {
    const dayData = timeData[dateKey] || {};
    let total;
    if (filterDomain === 'all') {
      total = Object.values(dayData).reduce((sum, ms) => sum + ms, 0);
      if (dateKey === todayKey && session) {
        total += Date.now() - session.startTime;
      }
    } else {
      total = dayData[filterDomain] || 0;
      if (dateKey === todayKey && session && session.domain === filterDomain) {
        total += Date.now() - session.startTime;
      }
    }
    return Math.round(total / 60000);
  });

  // Short labels — show fewer for 90 days
  const shortLabels = labels.map((d, i) => {
    const parts = d.split('-');
    const label = `${parts[1]}/${parts[2]}`;
    // For 90 days, only show every 7th label to avoid crowding
    if (numDays > 30 && i % 7 !== 0 && i !== labels.length - 1) return '';
    return label;
  });

  const ctx = document.getElementById('trend-chart').getContext('2d');
  if (trendChart) trendChart.destroy();

  // Gradient fill
  const gradient = ctx.createLinearGradient(0, 0, 0, 340);
  gradient.addColorStop(0, 'rgba(99, 102, 241, 0.2)');
  gradient.addColorStop(1, 'rgba(99, 102, 241, 0)');

  trendChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: shortLabels,
      datasets: [{
        label: filterDomain === 'all' ? 'Total Minutes' : `${filterDomain} (min)`,
        data,
        borderColor: '#818cf8',
        backgroundColor: gradient,
        fill: true,
        tension: 0.4,
        pointRadius: numDays > 30 ? 0 : 3,
        pointHoverRadius: 5,
        pointBackgroundColor: '#818cf8',
        pointBorderColor: '#09090b',
        pointBorderWidth: 2,
        borderWidth: 2,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false,
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#18181b',
          borderColor: 'rgba(255,255,255,0.1)',
          borderWidth: 1,
          titleColor: '#fafafa',
          bodyColor: '#d4d4d8',
          padding: 10,
          cornerRadius: 8,
          titleFont: { weight: 600 },
          callbacks: {
            title: (items) => {
              const idx = items[0].dataIndex;
              return labels[idx];
            },
            label: (ctx) => ` ${formatTime(ctx.raw * 60000)}`,
          },
        },
      },
      scales: {
        x: {
          grid: { color: 'rgba(255,255,255,0.04)', drawBorder: false },
          ticks: {
            maxRotation: 0,
            font: { size: 10, weight: 500 },
            autoSkip: false,
          },
        },
        y: {
          grid: { color: 'rgba(255,255,255,0.04)', drawBorder: false },
          title: { display: true, text: 'Minutes', color: '#52525b', font: { size: 11, weight: 500 } },
          beginAtZero: true,
          ticks: { font: { size: 11, weight: 500 } },
        },
      },
    },
  });
}

// ─── Event Handlers ───

searchInput.addEventListener('input', () => {
  renderSiteTable(searchInput.value);
});

setDefaultBtn.addEventListener('click', async () => {
  const minutes = parseInt(defaultLimitInput.value, 10);
  if (isNaN(minutes) || minutes < 1 || minutes > 1440) return;
  await setDefaultLimit(minutes * 60000);
  await renderSiteTable(searchInput.value);
  await renderTodayChart();
  await renderStatCards();
});

siteTableBody.addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;

  const domain = btn.dataset.domain;

  if (btn.classList.contains('btn-save')) {
    const input = siteTableBody.querySelector(`input[data-domain="${CSS.escape(domain)}"]`);
    const minutes = parseInt(input.value, 10);
    if (isNaN(minutes) || minutes < 1 || minutes > 1440) return;
    await setSiteLimit(domain, minutes * 60000);
    await renderSiteTable(searchInput.value);
    await renderTodayChart();
    await renderStatCards();
  }

  if (btn.classList.contains('btn-remove')) {
    await removeSiteLimit(domain);
    await renderSiteTable(searchInput.value);
    await renderTodayChart();
    await renderStatCards();
  }
});

trendFilter.addEventListener('change', () => {
  renderTrendChart(trendFilter.value, currentPeriodDays);
});

// Period selector (7D / 30D / 90D)
periodSelector.addEventListener('click', (e) => {
  const btn = e.target.closest('.period-btn');
  if (!btn) return;

  const days = parseInt(btn.dataset.days, 10);
  currentPeriodDays = days;

  // Update active state
  for (const b of periodSelector.querySelectorAll('.period-btn')) {
    b.classList.toggle('active', b === btn);
  }

  renderTrendChart(trendFilter.value, days);
});

// Init
init();
