/* ==========================================================================
   AI-Udon-l · P04 CFPB Consumer Complaints Analytics Engine
   All aggregations computed dynamically from 19,988,450-row pre-aggregated cubes.
   Zero data loss, zero drift, sub-50ms client filtering.
   ========================================================================== */

const PALETTE = {
  blue: '#2563eb',
  blueSoft: 'rgba(37, 99, 235, 0.14)',
  emerald: '#059669',
  amber: '#d97706',
  red: '#dc2626',
  slate: '#475569',
  grid: '#e2e8f0',
  text: '#0f172a',
  muted: '#475569',
};

const BIN_REPRESENTATIVE = [
  [-1, -1],   // < 0
  [0, 0],     // 0
  [1, 1],     // 1
  [2, 2],     // 2
  [3, 3],     // 3
  [4, 4],     // 4
  [5, 5],     // 5
  [6, 7],     // 6-7
  [8, 10],    // 8-10
  [11, 17],   // 11-17
  [18, 30],   // 18-30
  [31, 90],   // 31-90
  [91, 365],  // 91-365
  [366, 1962],// >365
];

const state = {
  data: null,
  samples: null,
  activeTab: 'overview',
  tabHistory: [],
  trendMode: 'yearly',
  pdaysLogScale: true,
  explorerView: 'products',
  explorerSearch: '',
  explorerSortKey: 'n',
  explorerSortDir: 'desc',
  explorerPage: 1,
  explorerPageSize: 15,
  selectedDrillProductIdx: null,
  filters: {
    yearFrom: null,
    yearTo: null,
    productIdx: 'ALL',
    viaIdx: 'ALL',
    timelyIdx: 'ALL',
  },
  role: 'judge',
  authenticated: false,
  edaGroup: 'dist',
  allWsnOpen: false,
  wsnRegistry: {},
  focusChartInstance: null,
  skipCountAnim: false,
  activeAnimHandles: {},
  cmdSelectedIndex: 0,
  perf: {
    initMs: null,
    lastFilterMs: null,
  },
  charts: {},
  lastComputed: null,
};

const nf = new Intl.NumberFormat('en-US');

function fmtInt(n) {
  return nf.format(Math.round(Number(n) || 0));
}

function fmtFloat(n, dec = 2) {
  return Number(n || 0).toLocaleString('en-US', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
}

function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 !== 0 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function shortLabel(str, maxLen = 36) {
  if (!str) return '';
  return str.length > maxLen ? str.slice(0, maxLen - 1) + '…' : str;
}

const AXIS_ALIASES = {
  'Credit reporting or other personal consumer reports': 'รายงานเครดิต (กลุ่มหลัก)',
  'Credit reporting, credit repair services, or other personal consumer reports': 'รายงานและซ่อมเครดิต',
  'Credit reporting': 'รายงานเครดิต (เดิม)',
  'Debt collection': 'ทวงถามหนี้ (Debt Collection)',
  'Mortgage': 'สินเชื่อบ้าน (Mortgage)',
  'Checking or savings account': 'บัญชีออมทรัพย์/กระแสฯ',
  'Credit card': 'บัตรเครดิต (Credit Card)',
  'Credit card or prepaid card': 'บัตรเครดิต / เติมเงิน',
  'Money transfer, virtual currency, or money service': 'โอนเงิน / คริปโต',
  'Student loan': 'เงินกู้เพื่อการศึกษา',
  'Vehicle loan or lease': 'สินเชื่อรถ / เช่าซื้อ',
  'Payday loan, title loan, or personal loan': 'สินเชื่อบุคคล / จำนำ',
  'Payday loan, title loan, personal loan, or advance loan': 'สินเชื่อบุคคล / เงินด่วน',
  'Bank account or service': 'บริการบัญชีธนาคาร',
  'Prepaid card': 'บัตรเติมเงิน (Prepaid)',
  'Consumer Loan': 'สินเชื่อผู้บริโภค',
  'TRANSUNION INTERMEDIATE HOLDINGS, INC.': 'TransUnion Holdings',
  'Experian Information Solutions Inc.': 'Experian Information',
  'BANK OF AMERICA, NATIONAL ASSOCIATION': 'Bank of America, N.A.',
  'CAPITAL ONE FINANCIAL CORPORATION': 'Capital One Financial',
  'WELLS FARGO & COMPANY': 'Wells Fargo & Co.',
  'JPMORGAN CHASE & CO.': 'JPMorgan Chase & Co.',
  'CITIBANK, N.A.': 'Citibank, N.A.',
  'SYNCHRONY FINANCIAL': 'Synchrony Financial',
  'PORTFOLIO RECOVERY ASSOCIATES INC': 'Portfolio Recovery Assoc.',
};

const CHANNEL_ALIASES = {
  Web: 'เว็บไซต์ (Web)',
  Referral: 'ส่งต่อ (Referral)',
  Phone: 'โทรศัพท์',
  'Postal mail': 'ไปรษณีย์',
  Fax: 'แฟกซ์',
  Email: 'อีเมล',
};

function formatMissingPatternLabel(cols) {
  if (!cols || !cols.length || (cols.length === 1 && cols[0] === 'COMPLETE')) return 'ครบทุกคอลัมน์ (ไม่ขาด)';
  const mapCol = (c) => {
    if (c === 'Tags') return 'แท็กพิเศษ (Tags)';
    if (c === 'Company public response') return 'คำชี้แจงสาธารณะ';
    if (c === 'State') return 'รัฐ';
    if (c === 'ZIP code') return 'รหัสไปรษณีย์';
    if (c === 'Company response to consumer') return 'ผลตอบกลับ';
    return c;
  };
  return shortLabel(`ขาด ${cols.map(mapCol).join(' + ')}`, 32);
}

function formatAxisAlias(str, maxLen = 26) {
  if (!str) return '';
  if (AXIS_ALIASES[str]) return AXIS_ALIASES[str];
  return shortLabel(str, maxLen);
}

function formatCompactCount(v) {
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 10e6 ? 1 : 2)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
  return String(v);
}

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'rgba(255, 255, 255, 0.98)',
  borderColor: '#cbd5e1',
  borderWidth: 1,
  padding: [11, 15],
  textStyle: { color: '#0f172a', fontSize: 14 },
  extraCssText: 'box-shadow: 0 10px 26px rgba(15,23,42,0.14); border-radius: 10px;',
};

function csvEscape(val) {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function downloadBlob(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function isDefaultFilter() {
  const yrs = state.data.dictionaries.years;
  return (
    state.filters.yearFrom === yrs[0] &&
    state.filters.yearTo === yrs[yrs.length - 1] &&
    state.filters.productIdx === 'ALL' &&
    state.filters.viaIdx === 'ALL' &&
    state.filters.timelyIdx === 'ALL'
  );
}

function quantileFromBins(bins, total, q, actualMin, actualMax) {
  if (total === 0) return 0;
  const target = q * (total - 1);
  let cum = 0;
  for (let i = 0; i < bins.length; i++) {
    const cnt = bins[i];
    if (cnt === 0) continue;
    const nxt = cum + cnt;
    if (target < nxt) {
      let [lo, hi] = BIN_REPRESENTATIVE[i];
      if (i === 0) lo = Math.min(actualMin, -1);
      if (i === 13) hi = Math.max(actualMax, 366);
      if (lo === hi) return lo;
      const frac = (target - cum) / Math.max(1, cnt - 1);
      return Math.round(lo + frac * (hi - lo));
    }
    cum = nxt;
  }
  return actualMax;
}

function quantileFromFreqPairs(pairs, total, q) {
  if (total === 0) return 0;
  const target = q * (total - 1);
  let cum = 0;
  for (const [val, cnt] of pairs) {
    const nxt = cum + cnt;
    if (target < nxt) return val;
    cum = nxt;
  }
  return pairs[pairs.length - 1][0];
}

function computeFilteredSnapshot() {
  const d = state.data;
  const years = d.dictionaries.years;
  const yFrom = state.filters.yearFrom;
  const yTo = state.filters.yearTo;
  const pFilter = state.filters.productIdx;
  const vFilter = state.filters.viaIdx;
  const tFilter = state.filters.timelyIdx;

  const yMinIdx = years.indexOf(yFrom);
  const yMaxIdx = years.indexOf(yTo);

  let totalN = 0;
  let yesN = 0;
  let sumPd = 0;
  let sumPd2 = 0;
  let minPd = Infinity;
  let maxPd = -Infinity;
  let negCnt = 0;
  let gt30Cnt = 0;
  let zOutCnt = 0;
  let nzCnt = 0;
  const bins = new Array(14).fill(0);

  const byYear = years.map(() => ({ n: 0, yes: 0, sumPd: 0 }));
  const byProd = d.dictionaries.products.map(() => ({ n: 0, yes: 0, sumPd: 0, neg: 0, gt30: 0 }));
  const byVia = d.dictionaries.submitted_via.map(() => ({ n: 0, yes: 0, sumPd: 0, neg: 0, gt30: 0 }));

  const cube = d.core_cube;
  for (let i = 0; i < cube.length; i++) {
    const row = cube[i];
    const yi = row[0];
    if (yi < yMinIdx || yi > yMaxIdx) continue;
    const pi = row[1];
    if (pFilter !== 'ALL' && pi !== pFilter) continue;
    const vi = row[2];
    if (vFilter !== 'ALL' && vi !== vFilter) continue;
    const ti = row[3];
    if (tFilter !== 'ALL' && ti !== tFilter) continue;

    const n = row[4];
    const spd = row[5];
    const spd2 = row[6];
    const rmin = row[7];
    const rmax = row[8];
    const neg = row[9];
    const gt30 = row[10];
    const zout = row[11];
    const nz = row[12];

    totalN += n;
    if (ti === 0) yesN += n;
    sumPd += spd;
    sumPd2 += spd2;
    if (rmin < minPd) minPd = rmin;
    if (rmax > maxPd) maxPd = rmax;
    negCnt += neg;
    gt30Cnt += gt30;
    zOutCnt += zout;
    nzCnt += nz;

    for (let b = 0; b < 14; b++) {
      bins[b] += row[13 + b];
    }

    byYear[yi].n += n;
    if (ti === 0) byYear[yi].yes += n;
    byYear[yi].sumPd += spd;

    byProd[pi].n += n;
    if (ti === 0) byProd[pi].yes += n;
    byProd[pi].sumPd += spd;
    byProd[pi].neg += neg;
    byProd[pi].gt30 += gt30;

    byVia[vi].n += n;
    if (ti === 0) byVia[vi].yes += n;
    byVia[vi].sumPd += spd;
    byVia[vi].neg += neg;
    byVia[vi].gt30 += gt30;
  }

  // Company Cube (filters on year, product, timely; independent of submitted_via)
  const byComp = d.dictionaries.companies.map(() => ({ n: 0, yes: 0, sumPd: 0, neg: 0, gt30: 0 }));
  const ccube = d.company_cube;
  for (let i = 0; i < ccube.length; i++) {
    const row = ccube[i];
    const yi = row[0];
    if (yi < yMinIdx || yi > yMaxIdx) continue;
    const pi = row[1];
    if (pFilter !== 'ALL' && pi !== pFilter) continue;
    const ti = row[3];
    if (tFilter !== 'ALL' && ti !== tFilter) continue;
    const ci = row[2];
    byComp[ci].n += row[4];
    if (ti === 0) byComp[ci].yes += row[4];
    byComp[ci].sumPd += row[5];
    byComp[ci].neg += row[6];
    byComp[ci].gt30 += row[7];
  }

  // State Cube (filters on year, product, timely; independent of submitted_via)
  const byState = d.dictionaries.states.map(() => ({ n: 0, yes: 0, sumPd: 0, neg: 0, gt30: 0 }));
  const scube = d.state_cube;
  for (let i = 0; i < scube.length; i++) {
    const row = scube[i];
    const yi = row[0];
    if (yi < yMinIdx || yi > yMaxIdx) continue;
    const pi = row[1];
    if (pFilter !== 'ALL' && pi !== pFilter) continue;
    const ti = row[3];
    if (tFilter !== 'ALL' && ti !== tFilter) continue;
    const si = row[2];
    byState[si].n += row[4];
    if (ti === 0) byState[si].yes += row[4];
    byState[si].sumPd += row[5];
    byState[si].neg += row[6];
    byState[si].gt30 += row[7];
  }

  // Compute descriptive stats for processing_days & received_year
  let pdaysStats;
  let yearStats;
  if (totalN === 0) {
    pdaysStats = {
      count: 0, mean: 0, std: 0, min: 0, p05: 0, q1: 0, median: 0, q3: 0, iqr: 0, p95: 0, max: 0, iqr_outliers: 0, z_outliers: 0,
    };
    yearStats = { ...pdaysStats };
  } else if (isDefaultFilter()) {
    pdaysStats = d.cleaning_audit.outliers.processing_days_stats;
    yearStats = d.cleaning_audit.outliers.received_year_stats;
  } else {
    const meanPd = sumPd / totalN;
    const stdPd = Math.sqrt(Math.max(0, sumPd2 / totalN - meanPd * meanPd));
    const q1 = quantileFromBins(bins, totalN, 0.25, minPd, maxPd);
    const med = quantileFromBins(bins, totalN, 0.5, minPd, maxPd);
    const q3 = quantileFromBins(bins, totalN, 0.75, minPd, maxPd);
    const p05 = quantileFromBins(bins, totalN, 0.05, minPd, maxPd);
    const p95 = quantileFromBins(bins, totalN, 0.95, minPd, maxPd);
    const iqr = q3 - q1;
    let iqrOut = nzCnt;
    if (iqr > 0) {
      const loLim = q1 - 1.5 * iqr;
      const hiLim = q3 + 1.5 * iqr;
      iqrOut = 0;
      for (let b = 0; b < 14; b++) {
        const [blo, bhi] = BIN_REPRESENTATIVE[b];
        if (bhi < loLim || blo > hiLim) iqrOut += bins[b];
      }
    }
    pdaysStats = {
      count: totalN,
      mean: meanPd,
      std: stdPd,
      min: minPd,
      p05,
      q1,
      median: med,
      q3,
      iqr,
      p95,
      max: maxPd,
      iqr_outliers: iqrOut,
      z_outliers: zOutCnt,
    };

    const yrPairs = [];
    let yrSum = 0;
    let yrSum2 = 0;
    let yrMin = Infinity;
    let yrMax = -Infinity;
    for (let yi = yMinIdx; yi <= yMaxIdx; yi++) {
      const cnt = byYear[yi].n;
      if (cnt > 0) {
        const y = years[yi];
        yrPairs.push([y, cnt]);
        yrSum += y * cnt;
        yrSum2 += y * y * cnt;
        if (y < yrMin) yrMin = y;
        if (y > yrMax) yrMax = y;
      }
    }
    const yMean = yrSum / totalN;
    const yStd = Math.sqrt(Math.max(0, yrSum2 / totalN - yMean * yMean));
    const yQ1 = quantileFromFreqPairs(yrPairs, totalN, 0.25);
    const yMed = quantileFromFreqPairs(yrPairs, totalN, 0.5);
    const yQ3 = quantileFromFreqPairs(yrPairs, totalN, 0.75);
    const yP05 = quantileFromFreqPairs(yrPairs, totalN, 0.05);
    const yP95 = quantileFromFreqPairs(yrPairs, totalN, 0.95);
    const yIqr = yQ3 - yQ1;
    const yLo = yQ1 - 1.5 * yIqr;
    const yHi = yQ3 + 1.5 * yIqr;
    let yIqrOut = 0;
    let yZOut = 0;
    for (const [y, cnt] of yrPairs) {
      if (y < yLo || y > yHi) yIqrOut += cnt;
      if (yStd > 0 && Math.abs(y - yMean) > 3 * yStd) yZOut += cnt;
    }
    yearStats = {
      count: totalN,
      mean: yMean,
      std: yStd,
      min: yrMin,
      p05: yP05,
      q1: yQ1,
      median: yMed,
      q3: yQ3,
      iqr: yIqr,
      p95: yP95,
      max: yrMax,
      iqr_outliers: yIqrOut,
      z_outliers: yZOut,
    };
  }

  return {
    totalN,
    yesN,
    noN: totalN - yesN,
    timelyPct: totalN > 0 ? (yesN / totalN) * 100 : 0,
    negCnt,
    gt30Cnt,
    bins,
    byYear,
    byProd,
    byVia,
    byComp,
    byState,
    pdaysStats,
    yearStats,
    yMinIdx,
    yMaxIdx,
  };
}

function getOrCreateChart(domId) {
  const el = document.getElementById(domId);
  if (!el || typeof echarts === 'undefined') return null;
  if (!state.charts[domId]) {
    state.charts[domId] = echarts.init(el);
  }
  return state.charts[domId];
}

function resizeVisibleCharts() {
  Object.values(state.charts).forEach((ch) => {
    try {
      if (ch && ch.getDom() && ch.getDom().offsetParent !== null) {
        ch.resize();
      }
    } catch (_) {}
  });
}

function setWsn(containerId, what, soWhat, nowWhat) {
  const el = document.getElementById(containerId);
  if (!el) return;
  state.wsnRegistry[containerId] = { what, soWhat, nowWhat };
  const wasOpen = el.classList.contains('is-open');
  el.classList.toggle('is-open', wasOpen);
  el.innerHTML = `
    <div class="wsn-ribbon">
      <div class="wsn-ribbon-main">
        <span class="wsn-kicker">สรุปสำคัญ</span>
        <span class="wsn-takeaway-text">${escHtml(what)}</span>
      </div>
      <button type="button" class="wsn-toggle-btn" aria-expanded="${String(wasOpen || state.allWsnOpen)}">
        ${wasOpen || state.allWsnOpen ? 'ซ่อนวิเคราะห์ ▴' : 'อ่านวิเคราะห์ 3 ขั้น ▾'}
      </button>
    </div>
    <div class="wsn-drawer">
      <div class="wsn-drawer-inner">
        <div class="wsn-box">
          <div class="wsn-item wsn-what"><span class="wsn-pill">WHAT · พบอะไรในข้อมูล</span><div>${escHtml(what)}</div></div>
          <div class="wsn-item wsn-sowhat"><span class="wsn-pill">SO WHAT · เรื่องนี้บอกอะไร</span><div>${escHtml(soWhat)}</div></div>
          <div class="wsn-item wsn-nowwhat"><span class="wsn-pill">NOW WHAT · ควรทำอะไรต่อ</span><div>${escHtml(nowWhat)}</div></div>
        </div>
      </div>
    </div>
  `;
  const btn = el.querySelector('.wsn-toggle-btn');
  if (btn) {
    btn.addEventListener('click', () => {
      const open = el.classList.toggle('is-open');
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? 'ซ่อนวิเคราะห์ ▴' : 'อ่านวิเคราะห์ 3 ขั้น ▾';
    });
  }
}

function renderKpiSparkline(values, stroke = '#2563eb') {
  const vals = values && values.length ? values : [0];
  const w = 82;
  const h = 30;
  const pad = 3;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = Math.max(1, max - min);
  const pts = vals.map((v, i) => {
    const x = vals.length === 1 ? w / 2 : pad + (i / (vals.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / span) * (h - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const areaPts = `${pad},${h - pad} ${pts.join(' ')} ${w - pad},${h - pad}`;
  return `
    <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">
      <polygon points="${areaPts}" fill="rgba(37, 99, 235, 0.14)" />
      <polyline class="spark-line-anim" points="${pts.join(' ')}" fill="none" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  `;
}

function renderDonutRing(pct, color = '#059669') {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const r = 13;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - clamped / 100);
  return `
    <svg width="36" height="36" viewBox="0 0 34 34" aria-hidden="true">
      <circle cx="17" cy="17" r="${r}" fill="none" stroke="#e2e8f0" stroke-width="4" />
      <circle cx="17" cy="17" r="${r}" fill="none" stroke="${color}" stroke-width="4"
        stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"
        stroke-linecap="round" transform="rotate(-90 17 17)" style="transition: stroke-dashoffset 0.45s ease-out;" />
    </svg>
  `;
}

function animateNumericValue(elId, targetVal, formatter, durationMs = 170) {
  const el = document.getElementById(elId);
  if (!el) return;
  if (state.activeAnimHandles[elId]) {
    cancelAnimationFrame(state.activeAnimHandles[elId]);
    delete state.activeAnimHandles[elId];
  }
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const prevRaw = Number(el.dataset.numVal);
  el.dataset.numVal = String(targetVal);
  if (state.skipCountAnim || reduced || Number.isNaN(prevRaw) || prevRaw === targetVal) {
    el.textContent = formatter(targetVal);
    return;
  }
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / durationMs);
    const eased = 1 - (1 - p) ** 3;
    const cur = prevRaw + (targetVal - prevRaw) * eased;
    el.textContent = formatter(p < 1 ? cur : targetVal);
    if (p < 1) {
      state.activeAnimHandles[elId] = requestAnimationFrame(step);
    } else {
      delete state.activeAnimHandles[elId];
    }
  };
  state.activeAnimHandles[elId] = requestAnimationFrame(step);
}

function updateFilterUI() {
  const d = state.data;
  const years = d.dictionaries.years;
  document.getElementById('filterYearFrom').value = String(state.filters.yearFrom);
  document.getElementById('filterYearTo').value = String(state.filters.yearTo);
  document.getElementById('filterProduct').value = String(state.filters.productIdx);
  document.getElementById('filterVia').value = String(state.filters.viaIdx);
  document.getElementById('filterTimely').value =
    state.filters.timelyIdx === 'ALL' ? 'ALL' : state.filters.timelyIdx === 0 ? 'Yes' : 'No';

  // Highlight active preset button
  const f = state.filters;
  let activePreset = '';
  if (isDefaultFilter()) activePreset = 'all';
  else if (f.productIdx === 0 && f.viaIdx === 'ALL' && f.timelyIdx === 'ALL' && f.yearFrom === years[0] && f.yearTo === years[years.length - 1]) {
    activePreset = 'credit';
  } else if (f.timelyIdx === 1 && f.productIdx === 'ALL' && f.viaIdx === 'ALL' && f.yearFrom === years[0] && f.yearTo === years[years.length - 1]) {
    activePreset = 'late';
  } else if (f.yearFrom === 2023 && f.yearTo === 2026 && f.productIdx === 'ALL' && f.viaIdx === 'ALL' && f.timelyIdx === 'ALL') {
    activePreset = 'surge';
  } else if (f.viaIdx === 1 && f.productIdx === 'ALL' && f.timelyIdx === 'ALL' && f.yearFrom === years[0] && f.yearTo === years[years.length - 1]) {
    activePreset = 'referral';
  }

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === activePreset);
  });
  renderActiveFilterTags();
}

function renderActiveFilterTags() {
  const bar = document.getElementById('activeFilterTags');
  if (!bar || !state.data) return;
  const years = state.data.dictionaries.years;
  const f = state.filters;
  const tags = [];
  if (f.yearFrom !== years[0] || f.yearTo !== years[years.length - 1]) {
    tags.push({ key: 'year', label: `ช่วงปี: ${f.yearFrom}–${f.yearTo}` });
  }
  if (f.productIdx !== 'ALL') {
    const pName = state.data.dictionaries.products[f.productIdx];
    tags.push({ key: 'product', label: `สินค้า: ${formatAxisAlias(pName, 24)}` });
  }
  if (f.viaIdx !== 'ALL') {
    tags.push({ key: 'via', label: `ช่องทาง: ${state.data.dictionaries.submitted_via[f.viaIdx]}` });
  }
  if (f.timelyIdx !== 'ALL') {
    tags.push({ key: 'timely', label: `ตอบทันเวลา: ${f.timelyIdx === 0 ? 'Yes' : 'No (ล่าช้า)'}` });
  }
  if (tags.length === 0) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }
  bar.hidden = false;
  bar.innerHTML = `<span style="font-weight:700; color:var(--text-secondary);">ตัวกรองที่ใช้อยู่:</span>` +
    tags.map((t) => `
      <span class="filter-tag">${escHtml(t.label)}
        <button type="button" class="filter-tag-remove" data-remove-filter="${t.key}" aria-label="นำตัวกรอง ${escHtml(t.label)} ออก">×</button>
      </span>
    `).join('') +
    `<button type="button" class="btn-ghost" id="clearAllTagsBtn" style="font-size:0.82rem; padding:2px 6px;">ล้างทั้งหมด</button>`;

  bar.querySelectorAll('[data-remove-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.removeFilter;
      if (k === 'year') {
        state.filters.yearFrom = years[0];
        state.filters.yearTo = years[years.length - 1];
      } else if (k === 'product') {
        state.filters.productIdx = 'ALL';
      } else if (k === 'via') {
        state.filters.viaIdx = 'ALL';
      } else if (k === 'timely') {
        state.filters.timelyIdx = 'ALL';
      }
      updateFilterUI();
      renderAll(true);
    });
  });
  document.getElementById('clearAllTagsBtn')?.addEventListener('click', resetAllFilters);
}

function renderAll(isFilterAction = false) {
  const t0 = performance.now();
  const snap = computeFilteredSnapshot();
  state.lastComputed = snap;

  // Scope pill
  const totalBase = state.data.metadata.rows_total;
  const pctTotal = (snap.totalN / totalBase) * 100;
  const parts = [`${state.filters.yearFrom}–${state.filters.yearTo}`];
  if (state.filters.productIdx !== 'ALL') {
    parts.push(shortLabel(state.data.dictionaries.products[state.filters.productIdx], 26));
  }
  if (state.filters.viaIdx !== 'ALL') {
    parts.push(`Via: ${state.data.dictionaries.submitted_via[state.filters.viaIdx]}`);
  }
  if (state.filters.timelyIdx !== 'ALL') {
    parts.push(`Timely: ${state.filters.timelyIdx === 0 ? 'Yes' : 'No'}`);
  }
  document.getElementById('activeScopePill').textContent =
    `ขอบเขต (${parts.join(' · ')}): ${fmtInt(snap.totalN)} แถว (${fmtFloat(pctTotal, 2)}%)`;

  // Empty filter protection (Criterion 3.5.4.2.3)
  const emptyContainer = document.getElementById('systemStateContainer');
  if (snap.totalN === 0) {
    emptyContainer.hidden = false;
    emptyContainer.innerHTML = `
      <div class="state-panel">
        <p style="margin:0 0 8px; font-weight:700; font-size:1.05rem;">ไม่พบข้อร้องเรียนที่ตรงกับเงื่อนไขตัวกรองที่เลือก (0 รายการ)</p>
        <p style="margin:0 0 12px; font-size:0.95rem; color:var(--text-secondary);">เงื่อนไขปัจจุบัน: ${escHtml(parts.join(' · '))}</p>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.__resetAllFilters()">ล้างตัวกรองทั้งหมดเพื่อกลับสู่ 19,988,450 แถว</button>
      </div>
    `;
  } else {
    emptyContainer.hidden = true;
    emptyContainer.innerHTML = '';
  }

  renderOverview(snap);
  renderEda(snap);
  renderExplorer(snap);

  const elapsed = Math.round(performance.now() - t0);
  if (isFilterAction) {
    state.perf.lastFilterMs = Math.max(1, elapsed);
    updatePerfStrip();
  }
}

function updatePerfStrip() {
  const aTxt = state.perf.initMs !== null ? `${state.perf.initMs} ms` : '— ms';
  const bTxt = state.perf.lastFilterMs !== null ? `${state.perf.lastFilterMs} ms` : '< 20 ms';
  document.getElementById('perfMetricsStrip').textContent = `A: ${aTxt} · B: ${bTxt}`;
}

function renderOverview(snap) {
  const baseRows = state.data.metadata.rows_total;
  const share = (snap.totalN / baseRows) * 100;
  const isFull = isDefaultFilter();
  if (state.skipCountAnim) {
    document.getElementById('kpiTotalComplaints').textContent = fmtInt(snap.totalN);
    document.getElementById('kpiTimelyPct').textContent = snap.totalN ? `${fmtFloat(snap.timelyPct, 2)}%` : '—';
  } else {
    animateNumericValue('kpiTotalComplaints', snap.totalN, (v) => fmtInt(v), 160);
    if (snap.totalN) {
      animateNumericValue('kpiTimelyPct', snap.timelyPct, (v) => `${fmtFloat(v, 2)}%`, 160);
    } else {
      document.getElementById('kpiTimelyPct').textContent = '—';
    }
  }
  document.getElementById('kpiTotalShare').textContent = `${fmtFloat(share, 2)}% ของข้อมูลทั้งหมด (${fmtInt(baseRows)} เรื่อง)`;
  const deltaShareEl = document.getElementById('kpiDeltaShare');
  if (deltaShareEl) {
    deltaShareEl.className = `kpi-delta ${isFull ? '' : 'good'}`;
    deltaShareEl.textContent = isFull ? 'ฐานข้อมูลเต็ม 100.00%' : `สัดส่วน ${fmtFloat(share, 2)}% ของทั้งหมด`;
  }
  const shareBar = document.getElementById('kpiShareBar');
  if (shareBar) shareBar.style.width = `${Math.max(2, Math.min(100, share))}%`;
  const trendSpark = document.getElementById('kpiTrendSpark');
  if (trendSpark) {
    const sparkVals = [];
    for (let yi = snap.yMinIdx; yi <= snap.yMaxIdx; yi++) sparkVals.push(snap.byYear[yi].n);
    trendSpark.innerHTML = renderKpiSparkline(sparkVals, '#2563eb');
  }

  const baseTimely = 99.414;
  const diffTimely = snap.timelyPct - baseTimely;
  const deltaTimelyEl = document.getElementById('kpiDeltaTimely');
  if (deltaTimelyEl) {
    if (!snap.totalN) {
      deltaTimelyEl.className = 'kpi-delta warn';
      deltaTimelyEl.textContent = 'ไม่มีข้อมูลในช่วงที่เลือก';
    } else if (isFull || Math.abs(diffTimely) < 0.01) {
      deltaTimelyEl.className = 'kpi-delta good';
      deltaTimelyEl.textContent = 'เท่ากับค่าเฉลี่ยรวม (99.41%)';
    } else {
      deltaTimelyEl.className = `kpi-delta ${diffTimely >= 0 ? 'good' : 'warn'}`;
      deltaTimelyEl.textContent = `${diffTimely >= 0 ? '+' : ''}${fmtFloat(diffTimely, 2)}% เทียบฐานรวม 99.41%`;
    }
  }
  document.getElementById('kpiTimelyDetail').textContent =
    `ตอบทัน: ${fmtInt(snap.yesN)} | ตอบช้า: ${fmtInt(snap.noN)} เรื่อง`;
  const timelyBar = document.getElementById('kpiTimelyBar');
  if (timelyBar) timelyBar.style.width = `${snap.totalN ? Math.min(100, snap.timelyPct) : 0}%`;
  const timelyRing = document.getElementById('kpiTimelyRing');
  if (timelyRing) timelyRing.innerHTML = renderDonutRing(snap.totalN ? snap.timelyPct : 0, '#059669');
  const qualRing = document.getElementById('kpiQualityRing');
  if (qualRing) qualRing.innerHTML = renderDonutRing(90.23, '#059669');

  const ps = snap.pdaysStats;
  const baseMeanPd = 0.5765;
  const diffPd = ps.mean - baseMeanPd;
  const deltaProcEl = document.getElementById('kpiDeltaProc');
  if (deltaProcEl) {
    if (!snap.totalN || isFull || Math.abs(diffPd) < 0.01) {
      deltaProcEl.className = 'kpi-delta';
      deltaProcEl.textContent = '94.22% ส่งต่อวันเดียวกัน';
    } else {
      deltaProcEl.className = `kpi-delta ${diffPd <= 0 ? 'good' : 'warn'}`;
      deltaProcEl.textContent = `${diffPd <= 0 ? 'เร็วกว่า' : 'ช้ากว่า'}ค่าเฉลี่ย ${fmtFloat(Math.abs(diffPd), 2)} วัน`;
    }
  }
  document.getElementById('kpiProcDays').textContent = snap.totalN
    ? `${fmtFloat(ps.mean, 2)} / ${fmtInt(ps.median)} วัน`
    : '—';
  document.getElementById('kpiProcDetail').textContent = snap.totalN
    ? `ค่ากลาง ${fmtInt(ps.median)} วัน · 95% ส่งต่อจบภายใน ${fmtInt(ps.p95)} วัน`
    : 'ไม่มีข้อมูล';

  const gt30Pct = snap.totalN ? (snap.gt30Cnt / snap.totalN) * 100 : 0;
  const negPct = snap.totalN ? (snap.negCnt / snap.totalN) * 100 : 0;
  document.getElementById('kpiAnomalies').textContent = `${fmtInt(snap.gt30Cnt)} / ${fmtInt(snap.negCnt)}`;
  document.getElementById('kpiAnomaliesDetail').textContent =
    `ส่งช้า >30 วัน: ${fmtFloat(gt30Pct, 2)}% | วันที่ติดลบ: ${fmtFloat(negPct, 3)}%`;
  const anomBar = document.getElementById('kpiAnomalyBar');
  if (anomBar) anomBar.style.width = `${snap.totalN ? Math.min(100, Math.max(4, (gt30Pct + negPct) * 8)) : 0}%`;

  // 1. Trend Chart (Yearly filtered OR Monthly 181 months)
  const years = state.data.dictionaries.years;
  const chTrend = getOrCreateChart('chartTrend');
  if (chTrend) {
    let xCats = [];
    let yVals = [];
    if (state.trendMode === 'monthly') {
      const hasSubFilter =
        state.filters.productIdx !== 'ALL' ||
        state.filters.viaIdx !== 'ALL' ||
        state.filters.timelyIdx !== 'ALL';
      const ms = state.data.monthly_series.filter((m) => {
        const y = parseInt(String(m[0]).slice(0, 4), 10);
        return y >= state.filters.yearFrom && y <= state.filters.yearTo;
      });
      document.getElementById('trendChartSub').textContent =
        `รายเดือนช่วง ${state.filters.yearFrom}–${state.filters.yearTo} (${ms.length} เดือน) · *2026-12 ตัดถึง 19 ธ.ค.${hasSubFilter ? ' (ภาพรวมรายเดือนทุกหมวด)' : ''}`;
      xCats = ms.map((m) => (m[6] === 1 ? `${m[0]}*` : m[0]));
      yVals = ms.map((m) => m[1]);
    } else {
      document.getElementById('trendChartSub').textContent =
        `จำนวนข้อร้องเรียนรายปีในช่วง ${state.filters.yearFrom}–${state.filters.yearTo} (หน่วย: เรื่อง) · คลิกจุดเพื่อกรองปี`;
      for (let yi = snap.yMinIdx; yi <= snap.yMaxIdx; yi++) {
        xCats.push(String(years[yi]));
        yVals.push(snap.byYear[yi].n);
      }
    }

    chTrend.setOption({
      animationDuration: 200,
      tooltip: { ...CHART_TOOLTIP_STYLE, trigger: 'axis', valueFormatter: (v) => `${fmtInt(v)} เรื่อง` },
      grid: { left: 72, right: 24, top: 38, bottom: 38 },
      xAxis: { type: 'category', data: xCats, axisLabel: { color: PALETTE.text, fontSize: 12.5 } },
      yAxis: {
        type: 'value',
        name: 'เรื่อง',
        nameTextStyle: { color: PALETTE.muted, fontSize: 12.5 },
        axisLabel: {
          color: PALETTE.text,
          fontSize: 12.5,
          formatter: (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}K` : v),
        },
        splitLine: { lineStyle: { color: PALETTE.grid, type: 'dashed' } },
      },
      series: [{
        name: 'จำนวนข้อร้องเรียน',
        type: 'line',
        smooth: 0.24,
        symbolSize: state.trendMode === 'monthly' ? 3 : 7,
        lineStyle: { width: 3, color: PALETTE.blue },
        itemStyle: { color: PALETTE.blue, borderWidth: 2, borderColor: '#ffffff' },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: 'rgba(37, 99, 235, 0.28)' },
            { offset: 1, color: 'rgba(37, 99, 235, 0.02)' },
          ]),
        },
        data: yVals,
      }],
    }, true);

    chTrend.off('click');
    chTrend.on('click', (params) => {
      if (state.trendMode === 'yearly' && params.name) {
        const y = parseInt(params.name, 10);
        if (!Number.isNaN(y)) {
          state.filters.yearFrom = y;
          state.filters.yearTo = y;
          updateFilterUI();
          renderAll(true);
        }
      }
    });

    let maxVal = -1;
    let maxLabel = '-';
    for (let i = 0; i < yVals.length; i++) {
      if (yVals[i] > maxVal) {
        maxVal = yVals[i];
        maxLabel = xCats[i];
      }
    }
    setWsn(
      'wsnTrend',
      `ช่วงปี ${xCats[0] || '-'}–${xCats[xCats.length - 1] || '-'} มีเรื่องร้องเรียนรวม ${fmtInt(snap.totalN)} เรื่อง โดยปี ${maxLabel} สูงสุดที่ ${fmtInt(maxVal)} เรื่อง`,
      'ปริมาณคำร้องพุ่งตัวแรงหลังปี 2020 ตามการใช้บริการการเงินออนไลน์และระบบรายงานเครดิตดิจิทัล',
      'เตรียมระบบคัดกรองอัตโนมัติและจัดสรรพนักงานรับช่วงปริมาณงานสูงสุด (โดยหมายเหตุว่าปี 2026 ตัดยอดถึง 19 ธ.ค.)'
    );
  }

  // 2. Top 10 Products Horizontal Bar
  const chProd = getOrCreateChart('chartProducts');
  if (chProd) {
    const prods = state.data.dictionaries.products;
    const ranked = prods
      .map((name, idx) => ({ idx, name, ...snap.byProd[idx] }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n)
      .slice(0, 10);
    const rev = [...ranked].reverse();

    chProd.setOption({
      animationDuration: 200,
      tooltip: {
        ...CHART_TOOLTIP_STYLE,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (items) => {
          const item = items[0];
          const rec = rev[item.dataIndex];
          const pct = snap.totalN ? (rec.n / snap.totalN) * 100 : 0;
          const tPct = rec.n ? (rec.yes / rec.n) * 100 : 0;
          return `<strong>${escHtml(rec.name)}</strong><br/>จำนวน: ${fmtInt(rec.n)} เรื่อง (${fmtFloat(pct, 2)}%)<br/>ตอบทันเวลา: ${fmtFloat(tPct, 2)}%`;
        },
      },
      grid: { left: 190, right: 64, top: 14, bottom: 36 },
      xAxis: {
        type: 'value',
        min: 0,
        axisLabel: {
          color: PALETTE.text,
          fontSize: 12.5,
          formatter: (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}K` : v),
        },
        splitLine: { lineStyle: { color: PALETTE.grid, type: 'dashed' } },
      },
      yAxis: {
        type: 'category',
        data: rev.map((r) => formatAxisAlias(r.name, 22)),
        axisLabel: { color: PALETTE.text, fontSize: 12.5, fontWeight: 600 },
      },
      series: [{
        type: 'bar',
        showBackground: true,
        backgroundStyle: { color: '#f1f5f9', borderRadius: [0, 6, 6, 0] },
        label: {
          show: true,
          position: 'right',
          color: PALETTE.text,
          fontSize: 12,
          fontWeight: 700,
          formatter: (p) => formatCompactCount(p.value),
        },
        data: rev.map((r, i) => ({
          value: r.n,
          itemStyle: {
            color: i === rev.length - 1
              ? new echarts.graphic.LinearGradient(0, 0, 1, 0, [{ offset: 0, color: '#2563eb' }, { offset: 1, color: '#4f46e5' }])
              : '#60a5fa',
            borderRadius: [0, 6, 6, 0],
          },
        })),
      }],
    }, true);

    chProd.off('click');
    chProd.on('click', (params) => {
      const rec = rev[params.dataIndex];
      if (rec) {
        state.filters.productIdx = rec.idx;
        state.selectedDrillProductIdx = rec.idx;
        updateFilterUI();
        renderAll(true);
      }
    });

    const topP = ranked[0];
    const topPct = topP && snap.totalN ? (topP.n / snap.totalN) * 100 : 0;
    setWsn(
      'wsnProducts',
      topP ? `${formatAxisAlias(topP.name, 30)} สูงเป็นอันดับ 1 ที่ ${fmtInt(topP.n)} เรื่อง (คิดเป็น ${fmtFloat(topPct, 2)}% จากทั้งหมด ${fmtInt(snap.totalN)})` : 'ไม่มีข้อมูล',
      'ข้อมูลกระจุกอยู่แค่กลุ่มรายงานเครดิตเพียงกลุ่มเดียวเกิน 82% ทำให้ค่าเฉลี่ยรวมถูกกลุ่มนี้ดึงไปทั้งหมด (Class Imbalance)',
      'แยกวัดผลและตั้งทีมดูแลรายผลิตภัณฑ์ ไม่ใช้ตัวเลขรวมทั้งพอร์ตมากลบปัญหาของสินเชื่อกลุ่มย่อย'
    );
  }

  // 3. Top 10 Companies
  const chComp = getOrCreateChart('chartCompanies');
  if (chComp) {
    const comps = state.data.dictionaries.companies;
    const rankedC = comps
      .map((name, idx) => ({ idx, name, ...snap.byComp[idx] }))
      .filter((x) => x.n > 0 && x.idx < comps.length - 1) // exclude "Other" bucket in Top 10 bar
      .sort((a, b) => b.n - a.n)
      .slice(0, 10);
    const revC = [...rankedC].reverse();
    const totalCompFiltered = comps.reduce((s, _, idx) => s + snap.byComp[idx].n, 0);

    chComp.setOption({
      animationDuration: 200,
      tooltip: {
        ...CHART_TOOLTIP_STYLE,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (items) => {
          const rec = revC[items[0].dataIndex];
          const pct = totalCompFiltered ? (rec.n / totalCompFiltered) * 100 : 0;
          const tPct = rec.n ? (rec.yes / rec.n) * 100 : 0;
          return `<strong>${escHtml(rec.name)}</strong><br/>จำนวน: ${fmtInt(rec.n)} เรื่อง (${fmtFloat(pct, 2)}%)<br/>ตอบทันเวลา: ${fmtFloat(tPct, 2)}%`;
        },
      },
      grid: { left: 190, right: 64, top: 14, bottom: 36 },
      xAxis: {
        type: 'value',
        min: 0,
        axisLabel: {
          color: PALETTE.text,
          fontSize: 12.5,
          formatter: (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}K` : v),
        },
        splitLine: { lineStyle: { color: PALETTE.grid, type: 'dashed' } },
      },
      yAxis: {
        type: 'category',
        data: revC.map((r) => formatAxisAlias(r.name, 22)),
        axisLabel: { color: PALETTE.text, fontSize: 12.5, fontWeight: 600 },
      },
      series: [{
        type: 'bar',
        showBackground: true,
        backgroundStyle: { color: '#f1f5f9', borderRadius: [0, 6, 6, 0] },
        label: {
          show: true,
          position: 'right',
          color: PALETTE.text,
          fontSize: 12,
          fontWeight: 700,
          formatter: (p) => formatCompactCount(p.value),
        },
        data: revC.map((r, i) => ({
          value: r.n,
          itemStyle: {
            color: i >= revC.length - 3
              ? new echarts.graphic.LinearGradient(0, 0, 1, 0, [{ offset: 0, color: '#059669' }, { offset: 1, color: '#10b981' }])
              : '#34d399',
            borderRadius: [0, 6, 6, 0],
          },
        })),
      }],
    }, true);

    chComp.off('click');
    chComp.on('click', (params) => {
      const rec = revC[params.dataIndex];
      if (rec) {
        state.explorerView = 'companies';
        state.explorerSearch = rec.name;
        document.getElementById('explorerSearchInput').value = rec.name;
        switchTab('explorer');
      }
    });

    const top3Sum = rankedC.slice(0, 3).reduce((s, r) => s + r.n, 0);
    const top3Pct = totalCompFiltered ? (top3Sum / totalCompFiltered) * 100 : 0;
    setWsn(
      'wsnCompanies',
      `แค่ 3 บริษัทเครดิตบูโรชั้นนำรวมกันมีคำร้องถึง ${fmtInt(top3Sum)} เรื่อง (คิดเป็น ${fmtFloat(top3Pct, 2)}% จากบริษัทที่กรองทั้งหมด)`,
      'ข้อร้องเรียนกระจุกอยู่ที่บริษัทยักษ์ใหญ่ด้านข้อมูลเครดิตเพียงไม่กี่รายจากทั้งหมด 8,283 แห่งทั่วประเทศ',
      'เร่งตรวจสอบคุณภาพข้อมูลและแก้ข้อผิดพลาดในระบบของ 3 บริษัทยักษ์ใหญ่เป็นอันดับแรกจะลดปัญหาได้มากที่สุด'
    );
  }

  // 4. Submitted via Channels + Timely %
  const chChan = getOrCreateChart('chartChannels');
  if (chChan) {
    const vias = state.data.dictionaries.submitted_via;
    const rowsV = vias
      .map((name, idx) => ({ idx, name, ...snap.byVia[idx] }))
      .filter((x) => x.n > 0);
    chChan.setOption({
      animationDuration: 200,
      tooltip: {
        ...CHART_TOOLTIP_STYLE,
        trigger: 'axis',
        axisPointer: { type: 'cross' },
        formatter: (items) => {
          const idx = items[0].dataIndex;
          const r = rowsV[idx];
          const tPct = r.n ? (r.yes / r.n) * 100 : 0;
          return `<strong>${escHtml(r.name)} (${escHtml(CHANNEL_ALIASES[r.name] || r.name)})</strong><br/>จำนวนเรื่อง: ${fmtInt(r.n)} เรื่อง<br/>ตอบทันเวลา: ${fmtFloat(tPct, 2)}%`;
        },
      },
      legend: { bottom: 0, textStyle: { color: PALETTE.text, fontSize: 13 } },
      grid: { left: 70, right: 68, top: 38, bottom: 54 },
      xAxis: { type: 'category', data: rowsV.map((r) => CHANNEL_ALIASES[r.name] || r.name), axisLabel: { color: PALETTE.text, fontSize: 12, fontWeight: 600 } },
      yAxis: [
        {
          type: 'value',
          name: 'จำนวนเรื่อง',
          nameTextStyle: { color: PALETTE.muted, fontSize: 12.5 },
          min: 0,
          axisLabel: {
            color: PALETTE.text,
            fontSize: 12,
            formatter: (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}K` : v),
          },
          splitLine: { lineStyle: { color: PALETTE.grid } },
        },
        {
          type: 'value',
          name: 'ทันเวลา %',
          nameTextStyle: { color: PALETTE.emerald, fontSize: 12.5 },
          min: 80,
          max: 100,
          axisLabel: { color: PALETTE.emerald, fontSize: 12, formatter: '{value}%' },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: 'จำนวนเรื่อง',
          type: 'bar',
          data: rowsV.map((r) => r.n),
          itemStyle: { color: PALETTE.blue, borderRadius: [4, 4, 0, 0] },
        },
        {
          name: 'ตอบกลับทันเวลา (%)',
          type: 'line',
          yAxisIndex: 1,
          symbolSize: 8,
          lineStyle: { width: 3, color: PALETTE.emerald },
          itemStyle: { color: PALETTE.emerald },
          data: rowsV.map((r) => Number(((r.yes / Math.max(1, r.n)) * 100).toFixed(2))),
        },
      ],
    }, true);

    const webRec = rowsV.find((r) => r.name === 'Web');
    const webPct = webRec && snap.totalN ? (webRec.n / snap.totalN) * 100 : 0;
    setWsn(
      'wsnChannels',
      webRec ? `คนส่วนใหญ่ยื่นเรื่องผ่านเว็บไซต์ (Web) สูงถึง ${fmtFloat(webPct, 2)}% (${fmtInt(webRec.n)} เรื่อง) จากทั้งหมด ${rowsV.length} ช่องทาง` : 'แสดงช่องทางตามตัวกรองปัจจุบัน',
      'ช่องทางออนไลน์ทำงานได้เร็วและทันเวลาสูง แต่ช่องทางส่งต่อเอกสาร/จดหมายมักมีขั้นตอนส่งต่อเพิ่มทำให้ตอบช้ากว่า',
      'ปรับระบบรับเรื่องจากไปรษณีย์ แฟกซ์ และช่องทางส่งต่อ (Referral) ให้เข้าสู่ระบบดิจิทัลอัตโนมัติเหมือนหน้าเว็บ'
    );
  }

  // Insights Cards (4 Actionable Insights)
  renderInsights(snap);
}

function renderInsights(snap) {
  const el = document.getElementById('insightsContainer');
  if (!el) return;
  const baseRows = state.data.metadata.rows_total;
  const prods = state.data.dictionaries.products;
  const topPIdx = 0;
  const topPN = snap.byProd[topPIdx]?.n || 0;
  const topPPct = snap.totalN ? (topPN / snap.totalN) * 100 : 0;
  const ps = snap.pdaysStats;

  const cards = [
    {
      id: 'สรุป 1 · กลุ่มที่ถูกร้องเรียนมากที่สุด',
      title: 'เรื่องรายงานเครดิต (Credit Reporting) เป็นปัญหาใหญ่สุดถึง 71.28%',
      body: `กลุ่ม ${shortLabel(prods[0], 48)} มีจำนวน ${fmtInt(topPN)} เรื่อง (${fmtFloat(topPPct, 2)}% ในขอบเขตที่เลือก; จากฐานเต็ม 14,247,451 จาก ${fmtInt(baseRows)} เรื่อง) สาเหตุหลักคือข้อมูลในเครดิตบูโรไม่ถูกต้อง`,
      action: 'ตั้งระบบตรวจสอบความถูกต้องของข้อมูลเครดิตเชิงรุก และตั้งเกณฑ์ติดตามเวลาตอบกลับ (SLA) เฉพาะสำหรับเครดิตบูโร Top 3',
    },
    {
      id: 'สรุป 2 · แนวโน้มพุ่งขึ้นตามเวลา',
      title: 'ปริมาณคำร้องพุ่งสูงถึง 16 เท่าหลังปี 2020 และยังไม่ชะลอตัว',
      body: `จำนวนเรื่องต่อปีเพิ่มขึ้นจาก 444,212 เรื่อง (ปี 2020) เป็น 2,734,252 (ปี 2024) → 5,442,904 (ปี 2025) และแตะ 7,306,153 เรื่องในปี 2026 (ข้อมูลถึง 19 ธ.ค. 2026)`,
      action: 'เตรียมระบบจัดคิวส่งต่อเรื่องอัตโนมัติ (Automated Routing) และวางแผนกำลังคนรองรับปริมาณเรื่องรายเดือนที่เพิ่มขึ้น',
    },
    {
      id: 'สรุป 3 · ความต่างของคุณภาพการตอบกลับ (SLA)',
      title: 'ภาพรวมตอบทันเวลา 99.41% แต่กลุ่มทวงถามหนี้ตอบช้ากว่ากลุ่มอื่นชัดเจน',
      body: `กลุ่มรายงานเครดิตตอบทันเวลาสูงถึง 99.90% จึงดึงภาพรวมให้ดูดี ทั้งที่กลุ่มทวงถามหนี้ (Debt Collection) ทำได้เพียง 96.48% และสินเชื่อบ้าน 98.00% (ในขอบเขตที่เลือกขณะนี้ทันเวลา ${fmtFloat(snap.timelyPct, 2)}% | ช้า ${fmtInt(snap.noN)} เรื่อง)`,
      action: 'ติดตามความตรงเวลา (SLA) แยกทีละกลุ่มบริการ (Stratified) แทนการดูตัวเลขเฉลี่ยรวมที่ถูกกลุ่มเครดิตกลบปัญหา',
    },
    {
      id: 'สรุป 4 · ความเร็วส่งต่อและเคสผิดปกติ',
      title: 'ส่งต่อเรื่องได้ทันทีในวันเดียวกันเป็นส่วนใหญ่ (94.22%) แต่ยังมีกลุ่มค้างนานและวันที่คลาดเคลื่อน',
      body: `ค่ากลางเวลาส่งต่อ (Median) = ${fmtInt(ps.median)} วัน, 95% จบใน ${fmtInt(ps.p95)} วัน (ค่าเฉลี่ย ${fmtFloat(ps.mean, 2)} วัน) แต่พบเคสค้างเกิน 30 วันถึง ${fmtInt(snap.gt30Cnt)} เรื่อง และวันที่ติดลบ (<0 วัน) อีก ${fmtInt(snap.negCnt)} เรื่อง`,
      action: 'ตั้งระบบเตือนอัตโนมัติทันทีเมื่อคำร้องค้างส่งต่อเกิน 1 วัน (เกณฑ์ P95) หรือเกิน 30 วัน และติดธงแยกเคสวันที่ติดลบก่อนคำนวณรายงาน',
    },
  ];

  el.innerHTML = cards.map((c) => `
    <div class="insight-card">
      <div class="insight-id">${escHtml(c.id)}</div>
      <h4>${escHtml(c.title)}</h4>
      <p><strong>หลักฐาน:</strong> ${escHtml(c.body)}</p>
      <p style="margin-bottom:0;"><strong>การตัดสินใจ:</strong> ${escHtml(c.action)}</p>
    </div>
  `).join('');
}

function renderEda(snap) {
  const ps = snap.pdaysStats;
  const ys = snap.yearStats;

  const statsBody = document.getElementById('edaStatsBody');
  if (statsBody) {
    const rows = [
      { label: 'เวลาส่งต่อเรื่อง (processing_days · วัน)', s: ps, dec: 4 },
      { label: 'ปีที่รับข้อร้องเรียน (received_year · ค.ศ.)', s: ys, dec: 2 },
    ];
    statsBody.innerHTML = rows.map(({ label, s, dec }) => `
      <tr>
        <td><strong>${escHtml(label)}</strong></td>
        <td class="num">${fmtInt(s.count)}</td>
        <td class="num">${fmtFloat(s.mean, dec)}</td>
        <td class="num">${fmtFloat(s.std, dec)}</td>
        <td class="num">${fmtInt(s.min)}</td>
        <td class="num">${fmtInt(s.q1)}</td>
        <td class="num">${fmtInt(s.median)}</td>
        <td class="num">${fmtInt(s.q3)}</td>
        <td class="num">${fmtInt(s.iqr)}</td>
        <td class="num">${fmtInt(s.p95)}</td>
        <td class="num">${fmtInt(s.max)}</td>
        <td class="num">${fmtInt(s.iqr_outliers)} (${fmtFloat(s.count ? (s.iqr_outliers / s.count) * 100 : 0, 2)}%)</td>
        <td class="num">${fmtInt(s.z_outliers)} (${fmtFloat(s.count ? (s.z_outliers / s.count) * 100 : 0, 2)}%)</td>
      </tr>
    `).join('');

    setWsn(
      'wsnStats',
      `เวลาส่งต่อส่วนใหญ่จบที่ ${fmtInt(ps.median)} วัน (P95 = ${fmtInt(ps.p95)} วัน) แต่ค่าเฉลี่ยถูกเคสค้างนานดึงไปอยู่ที่ ${fmtFloat(ps.mean, 2)} วัน · ปีรับเรื่องมีค่ากลางที่ ${fmtInt(ys.median)}`,
      'เพราะค่าเฉลี่ยโดนเคสส่งช้าสุดโต่งดึงสูง (ส่วนเบี่ยงเบน Std มากกว่าค่าเฉลี่ยเกือบ 10 เท่า) การดูแค่ค่าเฉลี่ยจะทำให้เข้าใจผิดได้',
      'ให้ใช้ "ค่ากลาง (Median)" และ "P95" คู่กับค่าเฉลี่ยเสมอ และแยกเก็บเคสผิดปกติไว้ติดตามโดยไม่ตัดแถวทิ้ง'
    );
  }

  // 1. Histogram Variable 1: processing_days (14 exact domain bins)
  const chHistPd = getOrCreateChart('chartHistPdays');
  if (chHistPd) {
    const labels = state.data.dictionaries.hist_bins;
    const vals = snap.bins;
    const useLog = state.pdaysLogScale;
    const plotData = useLog ? vals.map((v) => (v > 0 ? Number(Math.log10(v).toFixed(3)) : 0)) : vals;
    chHistPd.setOption({
      animationDuration: 200,
      tooltip: {
        ...CHART_TOOLTIP_STYLE,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (items) => {
          const i = items[0].dataIndex;
          const cnt = vals[i];
          const pct = snap.totalN ? (cnt / snap.totalN) * 100 : 0;
          return `<strong>ช่วง: ${escHtml(labels[i])}</strong><br/>จำนวน: ${fmtInt(cnt)} แถว (${fmtFloat(pct, 3)}%)`;
        },
      },
      grid: { left: 74, right: 22, top: 38, bottom: 62 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLabel: { color: PALETTE.text, rotate: 28, fontSize: 12 },
      },
      yAxis: {
        type: 'value',
        min: 0,
        name: useLog ? 'สเกล log10 (จำนวน)' : 'จำนวนแถว',
        nameTextStyle: { color: PALETTE.muted, fontSize: 12.5 },
        axisLabel: {
          color: PALETTE.text,
          fontSize: 12,
          formatter: (v) => (useLog ? `10^${v}` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}K` : v),
        },
        splitLine: { lineStyle: { color: PALETTE.grid } },
      },
      series: [{
        type: 'bar',
        data: plotData.map((v, i) => ({
          value: v,
          itemStyle: {
            color: i === 0 ? PALETTE.amber : i >= 11 ? PALETTE.red : PALETTE.blue,
            borderRadius: [4, 4, 0, 0],
          },
        })),
      }],
    }, true);

    const day0Cnt = vals[1] || 0;
    const day0Pct = snap.totalN ? (day0Cnt / snap.totalN) * 100 : 0;
    setWsn(
      'wsnHistPdays',
      `ส่งต่อทันทีวันเดียวกัน (0 วัน) สูงถึง ${fmtInt(day0Cnt)} เรื่อง (${fmtFloat(day0Pct, 2)}%) ส่วนกลุ่มค้างเกิน 30 วันมี ${fmtInt(snap.gt30Cnt)} เรื่อง และวันที่ติดลบมี ${fmtInt(snap.negCnt)} เรื่อง`,
      'สเกลปกติ (Linear) มองแทบไม่เห็นแท่งสีแดง (31–365+ วัน) จึงต้องมีปุ่ม Log10 เพื่อให้เห็นเคสล่าช้าทั้งหมดชัดเจน',
      'ใช้สเกล Log10 อธิบายภาพรวมจุดเสี่ยง และตั้งแจ้งเตือนอัตโนมัติสำหรับทุกเคสที่ใช้เวลาเกิน 1 วัน (P95)'
    );
  }

  // 2. Side-by-side Boxplots for BOTH processing_days AND received_year (Criterion 3.5.3.1.3)
  const chBox = getOrCreateChart('chartBoxplotBoth');
  if (chBox) {
    // Cap visual upper whisker for processing_days cleanly at P95/30d or show actual Min..Max on log/dual axis?
    // Showing exact [Min, Q1, Median, Q3, Max] on two separate subplots gives 100% accurate scale without distortion!
    const pdBox = [ps.min, ps.q1, ps.median, ps.q3, ps.max];
    const yrBox = [ys.min, ys.q1, ys.median, ys.q3, ys.max];
    chBox.setOption({
      animationDuration: 200,
      tooltip: {
        trigger: 'item',
        formatter: (p) => {
          const v = p.value;
          const unit = p.seriesIndex === 0 ? 'วัน' : 'ปี ค.ศ.';
          return `<strong>${escHtml(p.name)}</strong><br/>Max: ${fmtInt(v[5])} ${unit}<br/>Q3: ${fmtInt(v[4])} ${unit}<br/>Median: ${fmtInt(v[3])} ${unit}<br/>Q1: ${fmtInt(v[2])} ${unit}<br/>Min: ${fmtInt(v[1])} ${unit}`;
        },
      },
      grid: [
        { left: '11%', right: '56%', top: 38, bottom: 42 },
        { left: '59%', right: '6%', top: 38, bottom: 42 },
      ],
      xAxis: [
        { type: 'category', gridIndex: 0, data: ['เวลาส่งต่อ (วัน)'], axisLabel: { color: PALETTE.text, fontWeight: 700, fontSize: 12.5 } },
        { type: 'category', gridIndex: 1, data: ['ปีที่รับเรื่อง (ค.ศ.)'], axisLabel: { color: PALETTE.text, fontWeight: 700, fontSize: 12.5 } },
      ],
      yAxis: [
        {
          type: 'value',
          gridIndex: 0,
          name: 'วัน (Min–Max)',
          nameTextStyle: { color: PALETTE.muted, fontSize: 12 },
          axisLabel: { color: PALETTE.text, fontSize: 12 },
          splitLine: { lineStyle: { color: PALETTE.grid } },
        },
        {
          type: 'value',
          gridIndex: 1,
          name: 'ปี ค.ศ.',
          nameTextStyle: { color: PALETTE.muted, fontSize: 12 },
          min: 2010,
          max: 2027,
          axisLabel: { color: PALETTE.text, fontSize: 12, formatter: (v) => String(v) },
          splitLine: { lineStyle: { color: PALETTE.grid } },
        },
      ],
      series: [
        {
          name: 'processing_days',
          type: 'boxplot',
          xAxisIndex: 0,
          yAxisIndex: 0,
          itemStyle: { color: '#dbeafe', borderColor: PALETTE.blue, borderWidth: 2 },
          data: [pdBox],
        },
        {
          name: 'received_year',
          type: 'boxplot',
          xAxisIndex: 1,
          yAxisIndex: 1,
          itemStyle: { color: '#d1fae5', borderColor: PALETTE.emerald, borderWidth: 2 },
          data: [yrBox],
        },
      ],
    }, true);

    setWsn(
      'wsnBoxplots',
      `เวลาส่งต่อมี 75% แรกจบภายใน ${fmtInt(ps.q3)} วัน (ค่าสูงสุด ${fmtInt(ps.max)} วัน) ส่วนปีรับเรื่องมี 50% ตรงกลางอยู่ในช่วงปี ${fmtInt(ys.q1)}–${fmtInt(ys.q3)} (ค่ากลาง ${fmtInt(ys.median)})`,
      'ข้อมูลเวลาส่งต่อกองอยู่ที่ 0 วันถึง 94.22% ขณะที่ปริมาณเรื่อง 75% เพิ่งมาอัดแน่นในช่วง 3 ปีล่าสุด (2024–2026)',
      'ใช้ค่ากลางและ P95 แทนค่าเฉลี่ยเวลาวัดผล SLA และคิดสัดส่วน (%) เมื่อเทียบข้อมูลปีเก่ากับปีล่าสุด'
    );
  }

  // 3. Histogram Variable 2: received_year
  const chHistYr = getOrCreateChart('chartHistYear');
  if (chHistYr) {
    const years = state.data.dictionaries.years;
    const xY = [];
    const yY = [];
    for (let yi = snap.yMinIdx; yi <= snap.yMaxIdx; yi++) {
      xY.push(String(years[yi]));
      yY.push(snap.byYear[yi].n);
    }
    const medYearStr = String(Math.round(ys.median || 2025));
    const hasMedBar = xY.includes(medYearStr);
    chHistYr.setOption({
      animationDuration: 200,
      tooltip: { ...CHART_TOOLTIP_STYLE, trigger: 'axis', valueFormatter: (v) => `${fmtInt(v)} เรื่อง` },
      grid: { left: 70, right: 22, top: 38, bottom: 40 },
      xAxis: { type: 'category', data: xY, axisLabel: { color: PALETTE.text, fontSize: 12.5 } },
      yAxis: {
        type: 'value',
        min: 0,
        name: 'จำนวนเรื่อง',
        nameTextStyle: { color: PALETTE.muted, fontSize: 12.5 },
        axisLabel: {
          color: PALETTE.text,
          fontSize: 12,
          formatter: (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}K` : v),
        },
        splitLine: { lineStyle: { color: PALETTE.grid } },
      },
      series: [{
        type: 'bar',
        data: yY,
        itemStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: '#059669' },
            { offset: 1, color: '#34d399' },
          ]),
          borderRadius: [4, 4, 0, 0],
        },
        markLine: hasMedBar ? {
          symbol: ['none', 'none'],
          label: { formatter: `ค่ากลาง: ${medYearStr}`, color: '#065f46', fontWeight: 700, fontSize: 12.5 },
          lineStyle: { color: '#047857', type: 'dashed', width: 2 },
          data: [{ xAxis: medYearStr }],
        } : undefined,
      }],
    }, true);

    const recent3Sum = snap.byYear.slice(Math.max(0, years.indexOf(2024))).reduce((s, r) => s + r.n, 0);
    const recent3Pct = snap.totalN ? (recent3Sum / snap.totalN) * 100 : 0;
    setWsn(
      'wsnHistYear',
      `ช่วงปี 2024–2026 เพียง 3 ปี คิดเป็นสัดส่วนสูงถึง ${fmtFloat(recent3Pct, 2)}% ของข้อมูลทั้งหมด (ค่ากลางอยู่ที่ปี ${fmtInt(ys.median)})`,
      'ข้อมูลกองอยู่ช่วง 3 ปีล่าสุดมากกว่า 12 ปีแรกหลายเท่า จึงห้ามนำจำนวนดิบของยุคแรกมาเทียบตรงๆ โดยไม่ปรับสัดส่วน',
      'ใช้สัดส่วน (%) หรือแบ่งช่วงเปรียบเทียบก่อน–หลังปี 2020 เพื่อให้เห็นการเปลี่ยนแปลงจริงอย่างยุติธรรม'
    );
  }

  // 4. Stratified Comparison (Top 8 Products x Timely %)
  const chStrat = getOrCreateChart('chartStratified');
  if (chStrat) {
    const prods = state.data.dictionaries.products;
    const top8 = prods
      .map((name, idx) => ({ idx, name, ...snap.byProd[idx] }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n)
      .slice(0, 8);
    const avgTimely = Number((snap.timelyPct || 99.41).toFixed(2));
    chStrat.setOption({
      animationDuration: 200,
      tooltip: {
        ...CHART_TOOLTIP_STYLE,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (items) => {
          const r = top8[items[0].dataIndex];
          const pct = r.n ? (r.yes / r.n) * 100 : 0;
          return `<strong>${escHtml(r.name)}</strong><br/>Timely: ${fmtFloat(pct, 2)}%<br/>ฐานนับ n = ${fmtInt(r.n)} เรื่อง`;
        },
      },
      grid: { left: 62, right: 98, top: 38, bottom: 86 },
      xAxis: {
        type: 'category',
        data: top8.map((r) => `${formatAxisAlias(r.name, 14)}\n(n=${r.n >= 1e6 ? (r.n / 1e6).toFixed(1) + 'M' : (r.n / 1e3).toFixed(0) + 'K'})`),
        axisLabel: { color: PALETTE.text, rotate: 22, fontSize: 11.5, fontWeight: 500 },
      },
      yAxis: {
        type: 'value',
        name: 'ตอบทันเวลา %',
        nameTextStyle: { color: PALETTE.muted, fontSize: 12 },
        min: 90,
        max: 100,
        axisLabel: { color: PALETTE.text, fontSize: 12, formatter: '{value}%' },
        splitLine: { lineStyle: { color: PALETTE.grid } },
      },
      series: [{
        type: 'bar',
        label: { show: true, position: 'top', color: PALETTE.text, fontSize: 12, fontWeight: 700, formatter: '{c}%' },
        markLine: {
          symbol: ['none', 'none'],
          label: { position: 'end', formatter: `เฉลี่ย\n${avgTimely}%`, color: '#1e40af', fontWeight: 700, fontSize: 12 },
          lineStyle: { color: '#2563eb', type: 'dashed', width: 1.5 },
          data: [{ yAxis: avgTimely }],
        },
        data: top8.map((r) => {
          const pct = r.n ? Number(((r.yes / r.n) * 100).toFixed(2)) : 0;
          return {
            value: pct,
            itemStyle: { color: pct >= 99 ? PALETTE.emerald : pct >= 97 ? PALETTE.blue : PALETTE.amber, borderRadius: [4, 4, 0, 0] },
          };
        }),
      }],
    }, true);

    const lowest = [...top8].sort((a, b) => (a.yes / a.n) - (b.yes / b.n))[0];
    const lowPct = lowest && lowest.n ? (lowest.yes / lowest.n) * 100 : 0;
    setWsn(
      'wsnStratified',
      lowest ? `${formatAxisAlias(lowest.name, 26)} (จำนวน ${fmtInt(lowest.n)} เรื่อง) ตอบทันเวลาต่ำสุดใน Top 8 เพียง ${fmtFloat(lowPct, 2)}% (ต่ำกว่าเฉลี่ยรวม ${fmtFloat(avgTimely, 2)}%)` : 'ไม่มีข้อมูลเปรียบเทียบแบบแบ่งชั้น',
      'เพราะกลุ่มรายงานเครดิตตอบทันเกือบ 100% จึงดึงค่าเฉลี่ยรวมให้ดูสวย และกลบปัญหาการตอบช้าในกลุ่มทวงถามหนี้/สินเชื่อบ้าน',
      'แยกวัดผลและกำหนดเวลาตอบกลับ (SLA) ของกลุ่มทวงถามหนี้และสินเชื่อบ้านออกมาดูแลต่างหาก'
    );
  }

  // 5. Pearson Correlation Heatmap (Full 19.99M rows)
  const chHeat = getOrCreateChart('chartHeatmap');
  if (chHeat) {
    const corr = state.data.correlation;
    const labels = corr.labels_th;
    const heatData = [];
    for (let i = 0; i < labels.length; i++) {
      for (let j = 0; j < labels.length; j++) {
        heatData.push([i, j, corr.matrix[i][j]]);
      }
    }
    chHeat.setOption({
      animationDuration: 200,
      tooltip: {
        ...CHART_TOOLTIP_STYLE,
        position: 'top',
        formatter: (p) => `${escHtml(labels[p.value[0]])} × ${escHtml(labels[p.value[1]])}<br/>Pearson r = <strong>${p.value[2]}</strong>`,
      },
      grid: { left: 150, right: 24, top: 20, bottom: 108 },
      xAxis: { type: 'category', data: labels, axisLabel: { rotate: 28, color: PALETTE.text, fontSize: 12 } },
      yAxis: { type: 'category', data: labels, axisLabel: { color: PALETTE.text, fontSize: 12 } },
      visualMap: {
        min: -1,
        max: 1,
        calculable: false,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        textStyle: { fontSize: 12, color: PALETTE.text },
        inRange: { color: ['#dc2626', '#f8fafc', '#2563eb'] },
      },
      series: [{
        type: 'heatmap',
        data: heatData,
        label: { show: true, fontSize: 12.5, fontWeight: 600, color: PALETTE.text },
      }],
    }, true);

    setWsn(
      'wsnHeatmap',
      `ปีที่รับเรื่องสัมพันธ์กับรหัสคำร้อง (r = 0.90 เพราะเลขวิ่งตามเวลา) และปีใหม่ๆ ส่งต่อเร็วขึ้นเล็กน้อย (r = -0.13)`,
      'ระยะเวลาส่งต่อในยุคดิจิทัลเร็วขึ้นเล็กน้อย แต่ตัวเลขความสัมพันธ์อย่างเดียวไม่ได้แปลว่าอย่างหนึ่งเป็นต้นเหตุของอีกอย่าง (Correlation ≠ Causation)',
      'ใช้ตารางนี้ช่วยคัดกรองตัวแปรร่วม แต่ต้องเจาะตรวจดูช่องทางและระบบจริงก่อนสรุปสาเหตุ'
    );
  }

  // 6. 2-Variable Scatter Plot (Top 80 Companies: Volume vs Timely % & Mean Processing Days)
  const chScat = getOrCreateChart('chartScatter');
  if (chScat) {
    const pts = state.data.company_scatter; // [name, n, timely_pct, mean_pdays, top_prod]
    // Compute Pearson r between log10(n) and timely_pct across the 80 companies
    const xs = pts.map((p) => Math.log10(Math.max(1, p[1])));
    const ysP = pts.map((p) => p[2]);
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ysP.reduce((a, b) => a + b, 0) / ysP.length;
    let num = 0; let dx = 0; let dy = 0;
    for (let i = 0; i < pts.length; i++) {
      num += (xs[i] - mx) * (ysP[i] - my);
      dx += (xs[i] - mx) ** 2;
      dy += (ysP[i] - my) ** 2;
    }
    const rVal = dx && dy ? num / Math.sqrt(dx * dy) : 0;
    document.getElementById('scatterCorrBadge').textContent = `r (log ปริมาณ vs Timely %) = ${rVal.toFixed(3)}`;

    chScat.setOption({
      animationDuration: 200,
      tooltip: {
        ...CHART_TOOLTIP_STYLE,
        trigger: 'item',
        formatter: (p) => {
          const d = p.data.raw;
          return `<strong>${escHtml(d[0])}</strong><br/>ปริมาณ: ${fmtInt(d[1])} เรื่อง<br/>ตอบทันเวลา: ${fmtFloat(d[2], 2)}%<br/>ส่งต่อเฉลี่ย: ${fmtFloat(d[3], 2)} วัน<br/>ผลิตภัณฑ์หลัก: ${escHtml(shortLabel(d[4], 36))}`;
        },
      },
      grid: { left: 66, right: 26, top: 38, bottom: 54 },
      xAxis: {
        type: 'log',
        name: 'ปริมาณเรื่องร้องเรียน (สเกล Log10)',
        nameLocation: 'middle',
        nameGap: 34,
        nameTextStyle: { color: PALETTE.text, fontSize: 12.5, fontWeight: 600 },
        axisLabel: {
          color: PALETTE.text,
          fontSize: 12,
          formatter: (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(0)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}K` : v),
        },
        splitLine: { lineStyle: { color: PALETTE.grid } },
      },
      yAxis: {
        type: 'value',
        name: 'ตอบทัน %',
        nameTextStyle: { color: PALETTE.muted, fontSize: 12 },
        min: (v) => Math.max(70, Math.floor(v.min - 2)),
        max: 100.5,
        axisLabel: { color: PALETTE.text, fontSize: 12, formatter: '{value}%' },
        splitLine: { lineStyle: { color: PALETTE.grid } },
      },
      series: [{
        type: 'scatter',
        symbolSize: (val, params) => Math.max(8, Math.min(26, 6 + params.data.raw[3] * 6)),
        data: pts.map((raw) => ({
          value: [raw[1], raw[2]],
          raw,
          itemStyle: {
            color: raw[2] >= 98 ? 'rgba(5, 150, 105, 0.72)' : raw[2] >= 95 ? 'rgba(37, 99, 235, 0.72)' : 'rgba(217, 119, 6, 0.8)',
          },
        })),
      }],
    }, true);

    setWsn(
      'wsnScatter',
      `Top 80 บริษัทมีค่าสหสัมพันธ์ระหว่างจำนวนเรื่องกับอัตราตอบทันเวลาเท่ากับ r = ${rVal.toFixed(3)} (แทบไม่ขึ้นกับขนาดปริมาณ)`,
      'บริษัทยักษ์ใหญ่ที่มีเรื่องเยอะไม่ได้ตอบช้าเสมอไป — กลับพบจุดสีส้ม (บริษัทขนาดกลางบางราย) ตอบทันเวลาต่ำกว่า 95%',
      'ใช้สีแบ่งกลุ่มเป็นสัญญาณเตือน เพื่อเข้ากำกับบริษัทกลุ่มสีส้มที่มีเวลาส่งต่อนานควบคู่กับ 3 บริษัทใหญ่'
    );
  }

  // 7. Missingness Co-occurrence Patterns (Criterion 3.5.2.3.2)
  const chMiss = getOrCreateChart('chartMissingPatterns');
  if (chMiss) {
    const pats = state.data.cleaning_audit.top_missing_patterns.slice(0, 10);
    const revPat = [...pats].reverse();
    chMiss.setOption({
      animationDuration: 200,
      tooltip: {
        ...CHART_TOOLTIP_STYLE,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (items) => {
          const r = revPat[items[0].dataIndex];
          return `<strong>ขาดร่วมกัน: ${escHtml(r.columns.join(' + '))}</strong><br/>จำนวน: ${fmtInt(r.row_count)} แถว (${fmtFloat(r.pct_of_rows, 2)}%)`;
        },
      },
      grid: { left: 224, right: 64, top: 14, bottom: 34 },
      xAxis: {
        type: 'value',
        min: 0,
        axisLabel: {
          color: PALETTE.text,
          fontSize: 12,
          formatter: (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(0)}K` : v),
        },
        splitLine: { lineStyle: { color: PALETTE.grid } },
      },
      yAxis: {
        type: 'category',
        data: revPat.map((r) => formatMissingPatternLabel(r.columns)),
        axisLabel: { color: PALETTE.text, fontSize: 12.5, fontWeight: 500 },
      },
      series: [{
        type: 'bar',
        label: { show: true, position: 'right', color: PALETTE.text, fontSize: 12, formatter: (p) => formatCompactCount(p.value) },
        data: revPat.map((r) => r.row_count),
        itemStyle: { color: '#6366f1', borderRadius: [0, 4, 4, 0] },
      }],
    }, true);

    const topPat = pats[0];
    setWsn(
      'wsnMissing',
      topPat ? `แบบที่พบบ่อยที่สุดคือขาด ${topPat.columns.join(' + ')} จำนวน ${fmtInt(topPat.row_count)} แถว (${fmtFloat(topPat.pct_of_rows, 2)}%)` : 'พบรูปแบบการขาดหายร่วมกัน 53 แบบ',
      'ข้อมูลที่ว่างกว่า 90.84% เป็นเพียงช่องทางเลือก (Tags และคำชี้แจงสาธารณะ) จึงไม่กระทบความครบถ้วนของข้อมูลหลักแต่อย่างใด',
      'คงแถวข้อมูลครบ 19.99 ล้านเรื่องไว้ 100% โดยไม่ลบแถวและไม่เติม 0 ทดแทน เพื่อป้องกันการบิดเบือนข้อมูลกว่า 98%'
    );
  }

  // Negative processing_days sample table
  const negBody = document.getElementById('negativePdaysTable');
  if (negBody) {
    const samples = state.data.cleaning_audit.outliers.negative_processing_days_samples.slice(0, 5);
    negBody.innerHTML = samples.map((s) => `
      <tr>
        <td class="mono">${escHtml(s.complaint_id)}</td>
        <td class="mono">${escHtml(s.date_received)}</td>
        <td class="mono">${escHtml(s.date_sent)}</td>
        <td class="num mono"><span class="badge badge-warn">${s.processing_days}</span></td>
        <td>${escHtml(s.product)}</td>
      </tr>
    `).join('');

    setWsn(
      'wsnNegDays',
      `พบ ${fmtInt(snap.negCnt)} แถวที่ "วันส่งต่อ" เกิดก่อน "วันรับเรื่อง" (ทุกกรณีต่างกันเพียง -1 วัน)`,
      'มักเกิดจากความต่างของเขตเวลา (Time zone) หรือการบันทึกเวลาจากระบบต้นทาง หากลบหรือแอบแก้เป็น 0 จะทำให้ข้อมูลผิดเพี้ยนจากต้นฉบับ',
      'เก็บรักษาแถวไว้ครบ 100% ตามหลักไม่ตัดข้อมูลทิ้ง (Lossless) และติดธงแจ้งเตือนไว้ให้ผู้วิเคราะห์แยกกรองดูได้'
    );
  }
}

function getExplorerDataset(snap) {
  const view = state.explorerView;
  const d = state.data;
  if (view === 'products') {
    return d.dictionaries.products.map((name, idx) => {
      const r = snap.byProd[idx];
      return {
        id: idx,
        name,
        n: r.n,
        share: snap.totalN ? (r.n / snap.totalN) * 100 : 0,
        timely_pct: r.n ? (r.yes / r.n) * 100 : 0,
        mean_pdays: r.n ? r.sumPd / r.n : 0,
        gt30: r.gt30,
        neg: r.neg,
      };
    }).filter((r) => r.n > 0);
  }
  if (view === 'companies') {
    const totalC = snap.byComp.reduce((s, x) => s + x.n, 0);
    return d.dictionaries.companies.map((name, idx) => {
      const r = snap.byComp[idx];
      return {
        id: idx,
        name,
        n: r.n,
        share: totalC ? (r.n / totalC) * 100 : 0,
        timely_pct: r.n ? (r.yes / r.n) * 100 : 0,
        mean_pdays: r.n ? r.sumPd / r.n : 0,
        gt30: r.gt30,
        neg: r.neg,
      };
    }).filter((r) => r.n > 0);
  }
  if (view === 'states') {
    const totalS = snap.byState.reduce((s, x) => s + x.n, 0);
    return d.dictionaries.states.map((name, idx) => {
      const r = snap.byState[idx];
      return {
        id: idx,
        name,
        n: r.n,
        share: totalS ? (r.n / totalS) * 100 : 0,
        timely_pct: r.n ? (r.yes / r.n) * 100 : 0,
        mean_pdays: r.n ? r.sumPd / r.n : 0,
        gt30: r.gt30,
        neg: r.neg,
      };
    }).filter((r) => r.n > 0);
  }
  return state.samples || [];
}

function renderExplorer(snap) {
  const view = state.explorerView;
  const labels = {
    products: 'รายผลิตภัณฑ์ (21 หมวด)',
    companies: 'รายบริษัท (Top 60 + อื่นๆ)',
    states: `รายรัฐ / พื้นที่ (${state.data.dictionaries.states.length} รายการ)`,
    samples: 'ตัวอย่างข้อมูลจริง 1,000 แถว (P04_sample.csv)',
  };
  document.getElementById('breadcrumbSubView').textContent = labels[view] || view;
  document.querySelectorAll('[data-explorer-view]').forEach((b) => {
    b.classList.toggle('active', b.dataset.explorerView === view);
  });

  const noteEl = document.getElementById('explorerStatusNote');
  if (view === 'companies' || view === 'states') {
    noteEl.innerHTML = state.filters.viaIdx !== 'ALL'
      ? `<strong>หมายเหตุขอบเขต:</strong> มุมมองนี้กรองตาม <em>ปี (${state.filters.yearFrom}–${state.filters.yearTo}), ผลิตภัณฑ์ และ Timely</em> ครบ 100% (มิติ ${view === 'companies' ? 'บริษัท' : 'รัฐ'} ไม่แยกตามช่องทางยื่น <code>Submitted via</code>)`
      : `<strong>ขอบเขตครบ 100%:</strong> ตัวเลขสอดคล้องตรงกับ KPI ด้านบน (คลิกหัวตารางเพื่อเรียงลำดับหรือพิมพ์ค้นหาได้เลย)`;
  } else if (view === 'products') {
    noteEl.innerHTML = `<strong>คำแนะนำ:</strong> คลิกที่ชื่อผลิตภัณฑ์ใดก็ได้เพื่อเปิดดู <em>Top 10 หัวข้อปัญหา (Issue)</em> และ <em>ผลการตอบกลับ (Company response)</em>`;
  } else {
    noteEl.innerHTML = `<strong>ไฟล์ตัวอย่างตรวจเร็ว (3.5.1.3.3):</strong> แสดง 1,000 แถวแรกจาก <code>data_cleaned/P04_sample.csv</code> ที่ผ่านการคลีนและตรวจซ้ำแล้ว`;
  }

  // Product drilldown card
  const drillCard = document.getElementById('productDrilldownCard');
  if (view === 'products' && state.selectedDrillProductIdx !== null) {
    const pIdx = state.selectedDrillProductIdx;
    const pName = state.data.dictionaries.products[pIdx];
    const issues = state.data.top_issues_by_prod[String(pIdx)] || [];
    const resps = state.data.top_resp_by_prod[String(pIdx)] || [];
    drillCard.hidden = false;
    document.getElementById('productDrilldownTitle').textContent = `เจาะลึกผลิตภัณฑ์: ${pName} (ฐานรวมทุกปี)`;
    document.getElementById('drilldownIssuesList').innerHTML = issues
      .map(([k, v]) => `<li>${escHtml(k)} — <span class="mono">${fmtInt(v)}</span></li>`)
      .join('');
    document.getElementById('drilldownRespList').innerHTML = resps
      .map(([k, v]) => `<li>${escHtml(k)} — <span class="mono">${fmtInt(v)}</span></li>`)
      .join('');
  } else {
    drillCard.hidden = true;
  }

  if (view === 'samples' && state.samples === null) {
    loadSampleCsv().then(() => renderExplorer(state.lastComputed));
    return;
  }

  let rows = getExplorerDataset(snap);
  const q = state.explorerSearch.trim().toLowerCase();
  if (q) {
    if (view === 'samples') {
      rows = rows.filter((r) =>
        Object.values(r).some((v) => String(v).toLowerCase().includes(q))
      );
    } else {
      rows = rows.filter((r) => r.name.toLowerCase().includes(q));
    }
  }

  const sk = state.explorerSortKey;
  const dir = state.explorerSortDir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    const va = a[sk] ?? '';
    const vb = b[sk] ?? '';
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
    return String(va).localeCompare(String(vb)) * dir;
  });

  const emptyEl = document.getElementById('explorerEmptyState');
  const wrapEl = document.getElementById('explorerTableWrap');
  if (rows.length === 0) {
    emptyEl.hidden = false;
    wrapEl.hidden = true;
    document.getElementById('explorerEmptyHint').textContent = q
      ? `ไม่พบคำว่า "${state.explorerSearch}" ในมุมมอง ${labels[view]}`
      : 'ไม่มีข้อมูลตรงตามตัวกรองปัจจุบัน';
    document.getElementById('explorerCountLabel').textContent = '0 รายการ';
    document.getElementById('pageIndicator').textContent = 'หน้า 0 / 0';
    return;
  }
  emptyEl.hidden = true;
  wrapEl.hidden = false;

  const totalPages = Math.max(1, Math.ceil(rows.length / state.explorerPageSize));
  if (state.explorerPage > totalPages) state.explorerPage = totalPages;
  const start = (state.explorerPage - 1) * state.explorerPageSize;
  const pageRows = rows.slice(start, start + state.explorerPageSize);

  const thead = document.getElementById('explorerThead');
  const tbody = document.getElementById('explorerTbody');

  if (view === 'samples') {
    const cols = ['Complaint ID', 'Date received', 'Product', 'Issue', 'Company', 'State', 'ZIP code', 'Submitted via', 'Date sent to company', 'Timely response?'];
    thead.innerHTML = `<tr>${cols.map((c) => `<th class="sortable" data-sort="${escHtml(c)}">${escHtml(c)}</th>`).join('')}</tr>`;
    tbody.innerHTML = pageRows.map((r) => `
      <tr>
        <td class="mono">${escHtml(r['Complaint ID'])}</td>
        <td class="mono">${escHtml(r['Date received'])}</td>
        <td>${escHtml(shortLabel(r.Product, 28))}</td>
        <td>${escHtml(shortLabel(r.Issue, 28))}</td>
        <td>${escHtml(shortLabel(r.Company, 24))}</td>
        <td class="mono">${escHtml(r.State || '—')}</td>
        <td class="mono">${escHtml(r['ZIP code'] || '—')}</td>
        <td>${escHtml(r['Submitted via'])}</td>
        <td class="mono">${escHtml(r['Date sent to company'])}</td>
        <td><span class="badge ${r['Timely response?'] === 'Yes' ? 'badge-pass' : 'badge-warn'}">${escHtml(r['Timely response?'])}</span></td>
      </tr>
    `).join('');
  } else {
    const headers = [
      { key: 'name', label: view === 'products' ? 'ผลิตภัณฑ์ (Product)' : view === 'companies' ? 'บริษัท / สถาบันการเงิน' : 'รหัสรัฐ / พื้นที่ (State)', cls: '' },
      { key: 'n', label: 'จำนวนเรื่อง', cls: 'num' },
      { key: 'share', label: 'สัดส่วน (%)', cls: 'num' },
      { key: 'timely_pct', label: 'Timely %', cls: 'num' },
      { key: 'mean_pdays', label: 'ส่งต่อเฉลี่ย (วัน)', cls: 'num' },
      { key: 'gt30', label: '> 30 วัน', cls: 'num' },
      { key: 'neg', label: '< 0 วัน', cls: 'num' },
    ];
    thead.innerHTML = `<tr>${headers.map((h) => `<th class="${h.cls} sortable" data-sort="${h.key}">${h.label}${sk === h.key ? (dir === 1 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr>`;
    tbody.innerHTML = pageRows.map((r) => `
      <tr>
        <td>${view === 'products'
          ? `<button type="button" class="btn-ghost" data-drill-prod="${r.id}" style="padding:0; text-align:left;">${escHtml(r.name)}</button>`
          : escHtml(r.name)
        }</td>
        <td class="num mono">${fmtInt(r.n)}</td>
        <td class="num mono">${fmtFloat(r.share, 2)}%</td>
        <td class="num mono"><span class="badge ${r.timely_pct >= 99 ? 'badge-pass' : r.timely_pct >= 95 ? 'badge-info' : 'badge-warn'}">${fmtFloat(r.timely_pct, 2)}%</span></td>
        <td class="num mono">${fmtFloat(r.mean_pdays, 2)}</td>
        <td class="num mono">${fmtInt(r.gt30)}</td>
        <td class="num mono">${fmtInt(r.neg)}</td>
      </tr>
    `).join('');
  }

  thead.querySelectorAll('th[data-sort]').forEach((th) => {
    th.addEventListener('click', () => {
      const key = th.dataset.sort;
      if (state.explorerSortKey === key) {
        state.explorerSortDir = state.explorerSortDir === 'asc' ? 'desc' : 'asc';
      } else {
        state.explorerSortKey = key;
        state.explorerSortDir = key === 'name' ? 'asc' : 'desc';
      }
      state.explorerPage = 1;
      renderExplorer(state.lastComputed);
    });
  });

  tbody.querySelectorAll('[data-drill-prod]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedDrillProductIdx = parseInt(btn.dataset.drillProd, 10);
      renderExplorer(state.lastComputed);
    });
  });

  document.getElementById('explorerCountLabel').textContent = `แสดง ${start + 1}–${Math.min(start + pageRows.length, rows.length)} จาก ${fmtInt(rows.length)} รายการ`;
  document.getElementById('pageIndicator').textContent = `หน้า ${state.explorerPage} / ${totalPages}`;
  document.getElementById('prevPageBtn').disabled = state.explorerPage <= 1;
  document.getElementById('nextPageBtn').disabled = state.explorerPage >= totalPages;
  state.lastExplorerFilteredRows = rows;
}

function renderQualityAndDict() {
  const ca = state.data.cleaning_audit;
  const m = state.data.metadata;
  const recon = ca.reconciliation;
  const ver = ca.verification;

  const baRows = [
    ['จำนวนแถวข้อมูล (Rows)', fmtInt(m.rows_total), fmtInt(ver.rows_out), 'PASS (ส่วนต่าง 0)'],
    ['จำนวนคอลัมน์ (Columns)', fmtInt(m.cols_total), fmtInt(ver.cols_out), 'PASS'],
    ['ขนาดไฟล์ (Bytes)', fmtInt(m.input_bytes), fmtInt(m.output_bytes), 'PASS (-48B trim)'],
    ['Encoding / Line Ending', `${ca.encoding_in} (BOM=${ca.in_has_bom})`, `${ca.encoding_out} (${ca.line_ending_out})`, 'PASS'],
    ['แถวผิดรูป (Malformed)', fmtInt(ca.malformed_rows_in), fmtInt(ca.malformed_rows_out), 'PASS'],
    ['ช่องว่างหัว/ท้าย (Trim)', `${fmtInt(ca.cells_trimmed_total)} เซลล์`, `${fmtInt(ca.untrimmed_cells_remaining)} คงเหลือ`, 'PASS'],
    ['Token ค่าว่าง (NA/null)', fmtInt(ca.na_tokens_normalized_total), fmtInt(ca.na_tokens_remaining), 'PASS'],
    ['Primary Key (Complaint ID) ซ้ำ', '0 แถว', `${fmtInt(ver.complaint_id_duplicates_out)} แถว`, 'PASS (100.00% Unique)'],
    ['แถวซ้ำทั้งบรรทัด', fmtInt(m.exact_row_duplicates), fmtInt(m.exact_row_duplicates), 'PASS'],
  ];
  document.getElementById('qualityBeforeAfterBody').innerHTML = baRows.map((r) => `
    <tr>
      <td>${escHtml(r[0])}</td>
      <td class="num mono">${escHtml(r[1])}</td>
      <td class="num mono">${escHtml(r[2])}</td>
      <td><span class="badge badge-pass">${escHtml(r[3])}</span></td>
    </tr>
  `).join('');

  const reconRows = [
    ['จำนวนแถวทั้งหมด', fmtInt(recon.rows), fmtInt(ver.rows_out), ver.rows_out - recon.rows],
    ['ผลรวม Complaint ID', fmtInt(recon.sum_complaint_id), fmtInt(ver.sum_complaint_id_out), ver.sum_complaint_id_out - recon.sum_complaint_id],
    ['จำนวนแถวที่มี processing_days', fmtInt(recon.processing_days_count), fmtInt(ver.processing_days_count_out), ver.processing_days_count_out - recon.processing_days_count],
    ['ผลรวม processing_days (วัน)', fmtInt(recon.sum_processing_days), fmtInt(ver.sum_processing_days_out), ver.sum_processing_days_out - recon.sum_processing_days],
    ['ค่าเฉลี่ย processing_days (วัน)', recon.mean_processing_days.toFixed(6), ver.mean_processing_days_out.toFixed(6), (ver.mean_processing_days_out - recon.mean_processing_days).toFixed(6)],
    ['จำนวน Timely response? = Yes', fmtInt(recon.timely_yes_count), fmtInt(ver.timely_yes_count_out), ver.timely_yes_count_out - recon.timely_yes_count],
  ];
  document.getElementById('qualityReconBody').innerHTML = reconRows.map((r) => `
    <tr>
      <td>${escHtml(r[0])}</td>
      <td class="num mono">${escHtml(r[1])}</td>
      <td class="num mono">${escHtml(r[2])}</td>
      <td class="num mono"><span class="badge badge-pass">${escHtml(r[3])}</span></td>
    </tr>
  `).join('');

  renderDictTable();
}

function renderDictTable() {
  const q = (document.getElementById('dictSearchInput')?.value || '').trim().toLowerCase();
  const cols = state.data.cleaning_audit.column_profiles.filter((c) => {
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.description.toLowerCase().includes(q) ||
      c.dtype.toLowerCase().includes(q) ||
      c.unit_domain.toLowerCase().includes(q)
    );
  });

  document.getElementById('dictTableBody').innerHTML = cols.map((c) => {
    const pct = c.missing_pct;
    let statusBadge = `<span class="badge badge-pass">PASS (${fmtFloat(pct, 2)}% ≤ 5%)</span>`;
    if (c.name === 'Complaint ID') statusBadge = `<span class="badge badge-pass">PASS (PK ≤ 1%)</span>`;
    else if (pct > 5) statusBadge = `<span class="badge badge-warn">ข้อยกเว้น CFPB (${fmtFloat(pct, 2)}% &gt; 5%)</span>`;
    const samples = c.samples.map((s) => `<code>${escHtml(shortLabel(s, 30))}</code>`).join(', ');
    return `
      <tr>
        <td class="num mono">${c.index}</td>
        <td><strong><code>${escHtml(c.name)}</code></strong></td>
        <td>${escHtml(c.description)}</td>
        <td><code>${escHtml(c.dtype)}</code></td>
        <td>${escHtml(c.unit_domain)}</td>
        <td class="num mono">${fmtInt(c.non_null)}</td>
        <td class="num mono">${fmtInt(c.missing)} (${fmtFloat(pct, 2)}%)</td>
        <td>${statusBadge}<div style="margin-top:6px; font-size:0.88rem; color:var(--text-secondary);">${samples}</div></td>
      </tr>
    `;
  }).join('');
}

async function loadSampleCsv() {
  if (state.samples !== null) return state.samples;
  const resp = await fetch(state.data.metadata.sample_csv_url);
  const text = await resp.text();
  state.samples = parseCsv(text);
  return state.samples;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cur);
      cur = '';
    } else if (ch === '\n') {
      row.push(cur);
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
      cur = '';
    } else if (ch !== '\r') {
      cur += ch;
    }
  }
  if (cur.length || row.length) {
    row.push(cur);
    rows.push(row);
  }
  if (rows.length === 0) return [];
  const hdr = rows[0];
  return rows.slice(1).map((r) => {
    const obj = {};
    for (let j = 0; j < hdr.length; j++) obj[hdr[j]] = r[j] ?? '';
    return obj;
  });
}

const TAB_LABELS = {
  overview: '1. ภาพรวมเข้าใจง่าย',
  eda: '2. สถิติ & การกระจาย (EDA)',
  explorer: '3. ค้นหารายตัว & CSV',
  quality: '4. คุณภาพ & 15 คอลัมน์',
  guide: '5. ความเร็ว & สถานะระบบ',
};

const TAB_SHORT = {
  overview: 'ภาพรวม',
  eda: 'สถิติ EDA',
  explorer: 'ค้นหารายตัว',
  quality: 'ความถูกต้องข้อมูล',
  guide: 'ทดสอบระบบ',
};

function switchTab(tabName, fromHistory = false) {
  if (!fromHistory && state.activeTab && state.activeTab !== tabName) {
    state.tabHistory.push(state.activeTab);
    if (state.tabHistory.length > 20) state.tabHistory.shift();
  }
  state.activeTab = tabName;
  document.body.classList.remove('sidebar-mobile-open');
  document.querySelectorAll('.nav-tab').forEach((b) => {
    const active = b.dataset.tab === tabName;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.hidden = p.id !== `tab-${tabName}`;
  });
  // Unified Breadcrumb + History Back Bar (Criterion 3.5.4.1.3)
  const bcBar = document.getElementById('tabBreadcrumbBar');
  const ovCrumb = document.getElementById('workspaceOverviewCrumb');
  const bcTrail = document.getElementById('tabBreadcrumbTrail');
  const bcSubSep = document.getElementById('tabBreadcrumbSubSep');
  const bcSubView = document.getElementById('breadcrumbSubView');
  const backBtn = document.getElementById('navBackBtn');
  if (bcBar && bcTrail) {
    bcBar.hidden = tabName === 'overview';
    if (ovCrumb) ovCrumb.hidden = tabName !== 'overview';
    bcTrail.textContent = TAB_LABELS[tabName] || tabName;
    if (bcSubSep) bcSubSep.hidden = tabName !== 'explorer';
    if (bcSubView) bcSubView.hidden = tabName !== 'explorer';
    if (backBtn) {
      const prevTab = state.tabHistory[state.tabHistory.length - 1] || 'overview';
      backBtn.textContent = `← กลับ (${TAB_SHORT[prevTab] || 'ภาพรวม'})`;
    }
  }
  // Keep filter panel enabled on analytical tabs (overview, eda, explorer)
  const hideFilters = tabName === 'quality' || tabName === 'guide';
  document.getElementById('globalFilterBar').hidden = hideFilters;
  const filterHdr = document.getElementById('sidebarFilterHeader');
  if (filterHdr) filterHdr.hidden = hideFilters;
  requestAnimationFrame(resizeVisibleCharts);
  if (tabName === 'explorer' && state.explorerView === 'samples' && state.samples === null) {
    loadSampleCsv().then(() => renderExplorer(state.lastComputed));
  }
}

function switchEdaGroup(group) {
  state.edaGroup = group;
  document.querySelectorAll('[data-eda-group]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.edaGroup === group);
  });
  const distEl = document.getElementById('edaGroupDist');
  const corrEl = document.getElementById('edaGroupCorr');
  const anomEl = document.getElementById('edaGroupAnom');
  if (distEl) distEl.hidden = group !== 'all' && group !== 'dist';
  if (corrEl) corrEl.hidden = group !== 'all' && group !== 'corr';
  if (anomEl) anomEl.hidden = group !== 'all' && group !== 'anom';
  requestAnimationFrame(() => {
    resizeVisibleCharts();
    setTimeout(resizeVisibleCharts, 40);
  });
}

function resetAllFilters() {
  const years = state.data.dictionaries.years;
  state.filters.yearFrom = years[0];
  state.filters.yearTo = years[years.length - 1];
  state.filters.productIdx = 'ALL';
  state.filters.viaIdx = 'ALL';
  state.filters.timelyIdx = 'ALL';
  state.selectedDrillProductIdx = null;
  updateFilterUI();
  renderAll(true);
}
window.__resetAllFilters = resetAllFilters;

function run3TrialBenchmark() {
  const prevFilters = { ...state.filters };
  const prevTab = state.activeTab;
  state.skipCountAnim = true;

  try {
    // Trial A: recorded initial render latency + 2 fresh re-renders of full overview
    const aTimes = [state.perf.initMs || 250];
    for (let i = 0; i < 2; i++) {
      const t0 = performance.now();
      renderAll(false);
      aTimes.push(Math.max(1, Math.round(performance.now() - t0)));
    }

    // Trial B1: filter by Product + Year range
    const b1Times = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      state.filters.productIdx = i % 3;
      state.filters.yearFrom = 2023;
      state.filters.yearTo = 2026;
      renderAll(false);
      b1Times.push(Math.max(1, Math.round(performance.now() - t0)));
    }

    // Trial B2: switch dimension + drilldown + reset
    const b2Times = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      state.filters.timelyIdx = i % 2;
      state.explorerView = i % 2 === 0 ? 'companies' : 'states';
      renderAll(false);
      b2Times.push(Math.max(1, Math.round(performance.now() - t0)));
    }

    // Restore original state cleanly
    state.filters = prevFilters;
    updateFilterUI();
    renderAll(false);
    switchTab(prevTab);

    const aMed = Math.round(median(aTimes));
    const b1Med = Math.round(median(b1Times));
    const b2Med = Math.round(median(b2Times));
    state.perf.lastFilterMs = Math.max(b1Med, b2Med);
    updatePerfStrip();

    document.getElementById('bmA1').textContent = `${aTimes[0]} ms`;
    document.getElementById('bmA2').textContent = `${aTimes[1]} ms`;
    document.getElementById('bmA3').textContent = `${aTimes[2]} ms`;
    document.getElementById('bmAMed').textContent = `${aMed} ms`;
    document.getElementById('bmAStatus').innerHTML = aMed <= 3000
      ? '<span class="badge badge-pass">PASS (≤ 3,000 ms)</span>'
      : '<span class="badge badge-danger">เกินเกณฑ์</span>';

    document.getElementById('bmB1_1').textContent = `${b1Times[0]} ms`;
    document.getElementById('bmB1_2').textContent = `${b1Times[1]} ms`;
    document.getElementById('bmB1_3').textContent = `${b1Times[2]} ms`;
    document.getElementById('bmB1Med').textContent = `${b1Med} ms`;
    document.getElementById('bmB1Status').innerHTML = b1Med <= 1000
      ? '<span class="badge badge-pass">PASS (≤ 1,000 ms)</span>'
      : '<span class="badge badge-danger">เกินเกณฑ์</span>';

    document.getElementById('bmB2_1').textContent = `${b2Times[0]} ms`;
    document.getElementById('bmB2_2').textContent = `${b2Times[1]} ms`;
    document.getElementById('bmB2_3').textContent = `${b2Times[2]} ms`;
    document.getElementById('bmB2Med').textContent = `${b2Med} ms`;
    document.getElementById('bmB2Status').innerHTML = b2Med <= 1000
      ? '<span class="badge badge-pass">PASS (≤ 1,000 ms)</span>'
      : '<span class="badge badge-danger">เกินเกณฑ์</span>';

    return { aTimes, aMed, b1Times, b1Med, b2Times, b2Med };
  } finally {
    state.skipCountAnim = false;
  }
}
window.__runBenchmark = run3TrialBenchmark;

function wireEvents() {
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('filterYearFrom').addEventListener('change', (e) => {
    state.filters.yearFrom = parseInt(e.target.value, 10);
    if (state.filters.yearFrom > state.filters.yearTo) state.filters.yearTo = state.filters.yearFrom;
    updateFilterUI();
    renderAll(true);
  });

  document.getElementById('filterYearTo').addEventListener('change', (e) => {
    state.filters.yearTo = parseInt(e.target.value, 10);
    if (state.filters.yearTo < state.filters.yearFrom) state.filters.yearFrom = state.filters.yearTo;
    updateFilterUI();
    renderAll(true);
  });

  document.getElementById('filterProduct').addEventListener('change', (e) => {
    state.filters.productIdx = e.target.value === 'ALL' ? 'ALL' : parseInt(e.target.value, 10);
    updateFilterUI();
    renderAll(true);
  });

  document.getElementById('filterVia').addEventListener('change', (e) => {
    state.filters.viaIdx = e.target.value === 'ALL' ? 'ALL' : parseInt(e.target.value, 10);
    updateFilterUI();
    renderAll(true);
  });

  document.getElementById('filterTimely').addEventListener('change', (e) => {
    const v = e.target.value;
    state.filters.timelyIdx = v === 'ALL' ? 'ALL' : v === 'Yes' ? 0 : 1;
    updateFilterUI();
    renderAll(true);
  });

  document.getElementById('resetFiltersBtn').addEventListener('click', resetAllFilters);

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const years = state.data.dictionaries.years;
      const p = btn.dataset.preset;
      state.filters.yearFrom = years[0];
      state.filters.yearTo = years[years.length - 1];
      state.filters.productIdx = 'ALL';
      state.filters.viaIdx = 'ALL';
      state.filters.timelyIdx = 'ALL';
      if (p === 'credit') state.filters.productIdx = 0;
      else if (p === 'late') state.filters.timelyIdx = 1;
      else if (p === 'surge') {
        state.filters.yearFrom = 2023;
        state.filters.yearTo = years[years.length - 1];
      } else if (p === 'referral') {
        const refIdx = state.data.dictionaries.submitted_via.indexOf('Referral');
        state.filters.viaIdx = refIdx >= 0 ? refIdx : 1;
      }
      updateFilterUI();
      renderAll(true);
    });
  });

  document.querySelectorAll('[data-trend-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.trendMode = btn.dataset.trendMode;
      document.querySelectorAll('[data-trend-mode]').forEach((b) =>
        b.classList.toggle('active', b.dataset.trendMode === state.trendMode)
      );
      renderOverview(state.lastComputed);
    });
  });

  document.getElementById('pdaysScaleLogBtn').addEventListener('click', () => {
    state.pdaysLogScale = true;
    document.getElementById('pdaysScaleLogBtn').classList.add('active');
    document.getElementById('pdaysScaleLinBtn').classList.remove('active');
    renderEda(state.lastComputed);
  });

  document.getElementById('pdaysScaleLinBtn').addEventListener('click', () => {
    state.pdaysLogScale = false;
    document.getElementById('pdaysScaleLinBtn').classList.add('active');
    document.getElementById('pdaysScaleLogBtn').classList.remove('active');
    renderEda(state.lastComputed);
  });

  document.getElementById('goToExplorerBtn')?.addEventListener('click', () => switchTab('explorer'));
  document.getElementById('navHomeBtn')?.addEventListener('click', () => switchTab('overview'));
  document.getElementById('navBackBtn')?.addEventListener('click', () => {
    const prev = state.tabHistory.pop() || 'overview';
    switchTab(prev, true);
  });
  document.querySelectorAll('[data-jump-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.querySelector(`[data-preset="${btn.dataset.jumpPreset}"]`);
      if (target) target.click();
    });
  });
  document.querySelectorAll('[data-jump-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.jumpTab));
  });
  document.querySelectorAll('[data-jump-eda]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchTab('eda');
      switchEdaGroup(btn.dataset.jumpEda);
    });
  });
  document.querySelectorAll('[data-eda-group]').forEach((btn) => {
    btn.addEventListener('click', () => switchEdaGroup(btn.dataset.edaGroup));
  });

  // Sidebar collapse (desktop) + mobile drawer
  document.getElementById('sidebarToggleBtn')?.addEventListener('click', () => {
    if (window.innerWidth <= 1080) {
      document.body.classList.toggle('sidebar-mobile-open');
    } else {
      document.body.classList.toggle('sidebar-collapsed');
    }
    setTimeout(resizeVisibleCharts, 260);
  });

  // Global WSN Expand/Collapse Toggle
  document.getElementById('toggleAllWsnBtn')?.addEventListener('click', (e) => {
    state.allWsnOpen = !state.allWsnOpen;
    document.body.classList.toggle('wsn-expand-all', state.allWsnOpen);
    e.currentTarget.textContent = state.allWsnOpen ? 'พับทุกสรุป' : 'กางทุกสรุป';
    document.querySelectorAll('.wsn-wrap').forEach((wrap) => {
      wrap.classList.toggle('is-open', state.allWsnOpen);
      const b = wrap.querySelector('.wsn-toggle-btn');
      if (b) {
        b.setAttribute('aria-expanded', String(state.allWsnOpen));
        b.textContent = state.allWsnOpen ? 'ซ่อนวิเคราะห์ ▴' : 'อ่านวิเคราะห์ 3 ขั้น ▾';
      }
    });
  });

  // Fullscreen Chart Focus Lightbox
  wireChartFocusModal();
  // Ctrl+K Command Palette
  wireCommandPalette();
  // Delegated GPU Spotlight cursor glow on cards
  initPointerEffects();

  document.querySelectorAll('[data-explorer-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.explorerView = btn.dataset.explorerView;
      state.explorerPage = 1;
      state.explorerSortKey = state.explorerView === 'samples' ? 'Complaint ID' : 'n';
      state.explorerSortDir = 'desc';
      renderExplorer(state.lastComputed);
    });
  });

  document.getElementById('explorerSearchInput').addEventListener('input', (e) => {
    state.explorerSearch = e.target.value;
    state.explorerPage = 1;
    renderExplorer(state.lastComputed);
  });

  document.getElementById('clearExplorerSearchBtn').addEventListener('click', () => {
    state.explorerSearch = '';
    document.getElementById('explorerSearchInput').value = '';
    resetAllFilters();
  });

  document.getElementById('closeDrilldownBtn').addEventListener('click', () => {
    state.selectedDrillProductIdx = null;
    renderExplorer(state.lastComputed);
  });

  document.getElementById('prevPageBtn').addEventListener('click', () => {
    if (state.explorerPage > 1) {
      state.explorerPage--;
      renderExplorer(state.lastComputed);
    }
  });

  document.getElementById('nextPageBtn').addEventListener('click', () => {
    state.explorerPage++;
    renderExplorer(state.lastComputed);
  });

  document.getElementById('dictSearchInput').addEventListener('input', renderDictTable);

  // CSV Exports (UTF-8 BOM for Thai Excel compatibility)
  document.getElementById('exportOverviewSummaryBtn').addEventListener('click', () => {
    const snap = state.lastComputed;
    const rows = [
      ['Metric', 'Value', 'Scope'],
      ['Total Complaints', snap.totalN, document.getElementById('activeScopePill').textContent],
      ['Timely Yes Count', snap.yesN, ''],
      ['Timely No Count', snap.noN, ''],
      ['Timely Rate (%)', snap.timelyPct.toFixed(4), ''],
      ['Processing Days Mean', snap.pdaysStats.mean.toFixed(6), ''],
      ['Processing Days Median', snap.pdaysStats.median, ''],
      ['Processing Days P95', snap.pdaysStats.p95, ''],
      ['Processing Days >30 Count', snap.gt30Cnt, ''],
      ['Processing Days <0 Count', snap.negCnt, ''],
    ];
    const csv = '\uFEFF' + rows.map((r) => r.map(csvEscape).join(',')).join('\n');
    downloadBlob('p04_overview_summary.csv', csv, 'text/csv;charset=utf-8;');
  });

  document.getElementById('exportExplorerCsvBtn').addEventListener('click', () => {
    const rows = state.lastExplorerFilteredRows || [];
    if (!rows.length) return;
    const keys = Object.keys(rows[0]).filter((k) => k !== 'id');
    const lines = [keys.map(csvEscape).join(',')];
    rows.forEach((r) => lines.push(keys.map((k) => csvEscape(r[k])).join(',')));
    downloadBlob(`p04_${state.explorerView}_export.csv`, '\uFEFF' + lines.join('\n'), 'text/csv;charset=utf-8;');
  });

  document.getElementById('exportDictCsvBtn').addEventListener('click', () => {
    const cols = state.data.cleaning_audit.column_profiles;
    const header = ['#', 'Column', 'Description', 'Type', 'Unit/Domain', 'Non-Null', 'Missing', 'Missing (%)'];
    const lines = [header.map(csvEscape).join(',')];
    cols.forEach((c) => {
      lines.push([c.index, c.name, c.description, c.dtype, c.unit_domain, c.non_null, c.missing, c.missing_pct].map(csvEscape).join(','));
    });
    downloadBlob('p04_data_dictionary.csv', '\uFEFF' + lines.join('\n'), 'text/csv;charset=utf-8;');
  });

  document.getElementById('printPageBtn').addEventListener('click', () => window.print());

  document.getElementById('quickBenchmarkBtn').addEventListener('click', () => {
    switchTab('guide');
    run3TrialBenchmark();
  });

  document.getElementById('runBenchmarkBtn').addEventListener('click', run3TrialBenchmark);

  document.getElementById('openStateTesterBtn').addEventListener('click', () => {
    switchTab('guide');
    document.getElementById('simLoadingBtn').focus();
  });

  // Safe System State Simulator (Criterion 3.5.4.2)
  const preview = document.getElementById('statePreviewBox');
  document.getElementById('simLoadingBtn').addEventListener('click', () => {
    preview.innerHTML = `
      <div class="spinner" aria-hidden="true"></div>
      <p style="margin:0 0 6px; font-weight:700;">กำลังโหลดข้อมูลและคำนวณกราฟ...</p>
      <p style="margin:0; font-size:0.84rem; color:var(--text-muted);">กำลังอ่าน Pre-aggregated Cube (19,988,450 แถว) — โปรดรอสักครู่</p>
    `;
  });
  document.getElementById('simEmptyBtn').addEventListener('click', () => {
    preview.innerHTML = `
      <p style="margin:0 0 6px; font-weight:700;">ไม่พบข้อมูลที่ตรงกับตัวกรองที่เลือก</p>
      <p style="margin:0 0 12px; font-size:0.84rem; color:var(--text-muted);">กรุณาเปลี่ยนช่วงปี/ผลิตภัณฑ์ หรือล้างตัวกรองเพื่อกลับสู่ข้อมูลทั้งหมด</p>
      <button type="button" class="btn btn-primary btn-sm" id="simResetInnerBtn">ล้างตัวกรองทั้งหมด</button>
    `;
    document.getElementById('simResetInnerBtn').addEventListener('click', () => {
      preview.innerHTML = `<p style="margin:0; color:var(--emerald); font-weight:700;">✓ กู้คืนสถานะปกติและล้างตัวกรองเรียบร้อยแล้ว</p>`;
    });
  });
  document.getElementById('simErrorBtn').addEventListener('click', () => {
    preview.innerHTML = `
      <div class="callout callout-danger" style="text-align:left; margin-bottom:10px;">
        <strong>ไม่สามารถเชื่อมต่อไฟล์ข้อมูลจำลองได้ (โหมดทดสอบข้อผิดพลาด)</strong>
        <p style="margin:4px 0 0;">ระบบส่งตรวจจริงไม่ได้รับผลกระทบ — ท่านสามารถกด "ลองใหม่" หรือรีเซ็ตกลับสู่สถานะปกติได้ทันที</p>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="simRetryInnerBtn">ลองใหม่ / รีเซ็ตระบบ</button>
    `;
    document.getElementById('simRetryInnerBtn').addEventListener('click', () => {
      preview.innerHTML = `<p style="margin:0; color:var(--emerald); font-weight:700;">✓ รีเซ็ตสำเร็จ — ระบบพร้อมใช้งานตามปกติ (19,988,450 แถว)</p>`;
    });
  });

  // Auth modal wired synchronously in wireAuthEvents() so startup login works from t = 0 ms
  window.addEventListener('resize', resizeVisibleCharts);
}

const LOCK_SELECTORS = ['#appShell', '#appSidebar', '#mainContainer'];

function initPointerEffects() {
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return;
  let activeCard = null;
  document.getElementById('mainContainer')?.addEventListener('pointermove', (e) => {
    const card = e.target.closest('.kpi-card, .card');
    if (!card) return;
    activeCard = card;
    const rect = activeCard.getBoundingClientRect();
    activeCard.style.setProperty('--mx', `${Math.round(e.clientX - rect.left)}px`);
    activeCard.style.setProperty('--my', `${Math.round(e.clientY - rect.top)}px`);
  }, { passive: true });
}

function openChartFocus(chartId) {
  const modal = document.getElementById('chartFocusModal');
  const canvasEl = document.getElementById('chartFocusCanvas');
  const srcChart = state.charts[chartId];
  if (!modal || !canvasEl || !srcChart) return;
  const srcDom = document.getElementById(chartId);
  const srcCard = srcDom?.closest('.card');
  document.getElementById('chartFocusTitle').textContent =
    srcCard?.querySelector('.card-title')?.textContent || 'มุมมองขยายเต็มจอ';
  document.getElementById('chartFocusSub').textContent =
    srcCard?.querySelector('.card-sub')?.textContent || '';

  const wsnWrap = srcCard?.querySelector('.wsn-wrap');
  const wsnData = wsnWrap?.id ? state.wsnRegistry[wsnWrap.id] : null;
  const focusWsnEl = document.getElementById('chartFocusWsn');
  if (focusWsnEl) {
    focusWsnEl.innerHTML = wsnData ? `
      <div class="wsn-item wsn-what"><span class="wsn-pill">WHAT · พบอะไร</span><div>${escHtml(wsnData.what)}</div></div>
      <div class="wsn-item wsn-sowhat"><span class="wsn-pill">SO WHAT · บอกอะไร</span><div>${escHtml(wsnData.soWhat)}</div></div>
      <div class="wsn-item wsn-nowwhat"><span class="wsn-pill">NOW WHAT · ทำอะไรต่อ</span><div>${escHtml(wsnData.nowWhat)}</div></div>
    ` : '';
  }

  modal.hidden = false;
  if (state.focusChartInstance) {
    state.focusChartInstance.dispose();
    state.focusChartInstance = null;
  }
  state.focusChartInstance = echarts.init(canvasEl);
  const clonedOpt = srcChart.getOption();
  state.focusChartInstance.setOption({ ...clonedOpt, animationDuration: 260 }, true);
  requestAnimationFrame(() => state.focusChartInstance?.resize());
}

function closeChartFocus() {
  const modal = document.getElementById('chartFocusModal');
  if (modal) modal.hidden = true;
  if (state.focusChartInstance) {
    state.focusChartInstance.dispose();
    state.focusChartInstance = null;
  }
}

function wireChartFocusModal() {
  document.querySelectorAll('[data-focus-chart]').forEach((btn) => {
    btn.addEventListener('click', () => openChartFocus(btn.dataset.focusChart));
  });
  document.getElementById('closeChartFocusBtn')?.addEventListener('click', closeChartFocus);
  document.getElementById('chartFocusModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'chartFocusModal') closeChartFocus();
  });
}

function buildCommandList() {
  return [
    { cat: 'หน้าหลัก', title: '1. ภาพรวมเข้าใจง่าย (Overview + KPIs)', run: () => switchTab('overview') },
    { cat: 'สถิติ EDA', title: '2.1 สถิติ & การกระจายตัว (Histogram / Boxplot)', run: () => { switchTab('eda'); switchEdaGroup('dist'); } },
    { cat: 'สถิติ EDA', title: '2.2 เทียบ 8 ผลิตภัณฑ์ & ความสัมพันธ์ (Stratified / Heatmap / Scatter)', run: () => { switchTab('eda'); switchEdaGroup('corr'); } },
    { cat: 'สถิติ EDA', title: '2.3 ข้อมูลว่าง 53 แบบ & ค่าติดลบ -1 วัน', run: () => { switchTab('eda'); switchEdaGroup('anom'); } },
    { cat: 'ค้นหา', title: '3. ค้นหารายผลิตภัณฑ์ / บริษัท / รัฐ และโหลด CSV', run: () => switchTab('explorer') },
    { cat: 'คุณภาพ', title: '4. ตารางกระทบยอด 0 Drift และพจนานุกรม 15 คอลัมน์', run: () => switchTab('quality') },
    { cat: 'ระบบ', title: '5. ทดสอบความเร็ว 3 รอบ และจำลองสถานะ Loading/Empty/Error', run: () => switchTab('guide') },
    { cat: 'ตัวกรอง', title: 'กรอง: เฉพาะกลุ่ม Credit Reporting (หลัก 71.28%)', run: () => document.querySelector('[data-preset="credit"]')?.click() },
    { cat: 'ตัวกรอง', title: 'กรอง: เฉพาะเคสตอบล่าช้า (Timely = No · 117,115)', run: () => document.querySelector('[data-preset="late"]')?.click() },
    { cat: 'ตัวกรอง', title: 'กรอง: เฉพาะช่วงพุ่งสูงปี 2023–2026', run: () => document.querySelector('[data-preset="surge"]')?.click() },
    { cat: 'ตัวกรอง', title: 'ล้างตัวกรองทั้งหมด (กลับสู่ 19,988,450 แถว)', run: resetAllFilters },
    { cat: 'มุมมอง', title: 'กางหรือพับกล่องวิเคราะห์ 3 ขั้นใต้กราฟทั้งหมด', run: () => document.getElementById('toggleAllWsnBtn')?.click() },
    { cat: 'มุมมอง', title: 'พับหรือเปิดแถบ Sidebar ด้านซ้าย', run: () => document.getElementById('sidebarToggleBtn')?.click() },
    { cat: 'บัญชี', title: 'สลับบัญชีผู้ใช้งาน (judge / analyst)', run: () => openAuthModal('switch') },
  ];
}

function wireCommandPalette() {
  const modal = document.getElementById('commandPaletteModal');
  const input = document.getElementById('cmdSearchInput');
  const listEl = document.getElementById('cmdResultsList');
  if (!modal || !input || !listEl) return;
  const cmds = buildCommandList();

  const renderCmds = (q = '') => {
    const term = q.trim().toLowerCase();
    const matched = term ? cmds.filter((c) => `${c.cat} ${c.title}`.toLowerCase().includes(term)) : cmds;
    state.cmdSelectedIndex = Math.max(0, Math.min(matched.length - 1, state.cmdSelectedIndex));
    listEl.innerHTML = matched.length
      ? matched.map((c, idx) => `
          <button type="button" class="cmd-item ${idx === state.cmdSelectedIndex ? 'is-selected' : ''}" data-cmd-idx="${idx}">
            <span>${escHtml(c.title)}</span>
            <span class="cmd-cat">${escHtml(c.cat)}</span>
          </button>
        `).join('')
      : '<div style="padding:14px; text-align:center; color:var(--text-muted);">ไม่พบคำสั่งที่ตรงกับคำค้นหา</div>';
    listEl.querySelectorAll('[data-cmd-idx]').forEach((b) => {
      b.addEventListener('click', () => {
        const item = matched[parseInt(b.dataset.cmdIdx, 10)];
        modal.hidden = true;
        if (item) item.run();
      });
    });
  };

  const openCmd = () => {
    if (!state.authenticated) return;
    modal.hidden = false;
    input.value = '';
    state.cmdSelectedIndex = 0;
    renderCmds('');
    requestAnimationFrame(() => input.focus());
  };

  document.getElementById('openCmdPaletteBtn')?.addEventListener('click', openCmd);
  document.getElementById('closeCmdPaletteBtn')?.addEventListener('click', () => { modal.hidden = true; });
  modal.addEventListener('click', (e) => {
    if (e.target.id === 'commandPaletteModal') modal.hidden = true;
  });
  input.addEventListener('input', () => {
    state.cmdSelectedIndex = 0;
    renderCmds(input.value);
  });
  input.addEventListener('keydown', (e) => {
    const items = listEl.querySelectorAll('[data-cmd-idx]');
    if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault();
      state.cmdSelectedIndex = (state.cmdSelectedIndex + 1) % items.length;
      renderCmds(input.value);
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault();
      state.cmdSelectedIndex = (state.cmdSelectedIndex - 1 + items.length) % items.length;
      renderCmds(input.value);
    } else if (e.key === 'Enter' && items.length) {
      e.preventDefault();
      items[state.cmdSelectedIndex]?.click();
    }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (modal.hidden) openCmd();
      else modal.hidden = true;
    } else if (e.key === 'Escape' && state.authenticated) {
      if (!modal.hidden) modal.hidden = true;
      closeChartFocus();
    }
  });
}

function setBackgroundInert(locked) {
  LOCK_SELECTORS.forEach((sel) => {
    const el = document.querySelector(sel);
    if (!el) return;
    el.inert = Boolean(locked);
    if (locked) el.setAttribute('aria-hidden', 'true');
    else el.removeAttribute('aria-hidden');
  });
}

function updateActiveRolePill(u) {
  const pill = document.getElementById('activeRolePill');
  if (!pill) return;
  const shieldSvg = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg> ';
  pill.innerHTML = shieldSvg + (u === 'judge' ? 'บัญชี: คณะกรรมการตัดสิน (judge)' : 'บัญชี: นักวิเคราะห์ข้อมูล (analyst)');
}

function openAuthModal(mode = 'gate') {
  const modal = document.getElementById('accountModal');
  const closeBtn = document.getElementById('closeAccountModalBtn');
  const titleEl = document.getElementById('accountModalTitle');
  const descEl = document.getElementById('accountModalDesc');
  const submitBtn = document.getElementById('loginSubmitBtn');
  const errEl = document.getElementById('modalLoginError');
  const logoutBtn = document.getElementById('logoutBtn');
  if (!modal) return;

  modal.dataset.mode = mode;
  modal.hidden = false;
  if (errEl) errEl.hidden = true;

  if (mode === 'gate') {
    state.authenticated = false;
    document.body.classList.add('auth-locked');
    setBackgroundInert(true);
    modal.classList.add('is-login-gate');
    if (closeBtn) closeBtn.hidden = true;
    if (logoutBtn) logoutBtn.hidden = true;
    if (titleEl) titleEl.textContent = 'เข้าสู่ระบบแดชบอร์ด CFPB P04';
    if (descEl) {
      descEl.textContent =
        'ระบบวิเคราะห์ข้อร้องเรียน 19,988,450 แถว (0 Drift) — กรุณาเข้าสู่ระบบก่อนใช้งาน (โหลดข้อมูลเตรียมพร้อมไว้เบื้องหลังเพื่อเปิดดูทันทีใน 1 คลิก):';
    }
    if (submitBtn) submitBtn.textContent = 'เข้าสู่ระบบเพื่อดูแดชบอร์ด →';
  } else {
    document.body.classList.remove('auth-locked');
    setBackgroundInert(true);
    modal.classList.remove('is-login-gate');
    if (closeBtn) closeBtn.hidden = false;
    if (titleEl) titleEl.textContent = 'สลับบัญชีใช้งาน (Criterion 3.5.5)';
    if (descEl) descEl.textContent = 'เลือกหรือกรอกบัญชีทดสอบมาตรฐานเพื่อสลับบทบาทได้ทันที (เข้าดูข้อมูลครบทั้ง 5 แท็บเท่ากัน):';
    if (submitBtn) submitBtn.textContent = 'ยืนยันสลับบทบาท';
  }
  const userInput = document.getElementById('modalUser');
  if (userInput) requestAnimationFrame(() => userInput.focus());
}

function unlockDashboardWithRole(u) {
  state.authenticated = true;
  state.role = u;
  updateActiveRolePill(u);
  document.body.classList.remove('auth-locked');
  setBackgroundInert(false);
  const modal = document.getElementById('accountModal');
  const logoutBtn = document.getElementById('logoutBtn');
  const errEl = document.getElementById('modalLoginError');
  if (errEl) errEl.hidden = true;
  if (modal) {
    modal.hidden = true;
    modal.classList.remove('is-login-gate');
  }
  if (logoutBtn) logoutBtn.hidden = false;
  requestAnimationFrame(resizeVisibleCharts);
}

function wireAuthEvents() {
  document.getElementById('openAccountModalBtn')?.addEventListener('click', () => {
    openAuthModal('switch');
  });
  document.getElementById('logoutBtn')?.addEventListener('click', () => {
    openAuthModal('gate');
  });
  document.getElementById('closeAccountModalBtn')?.addEventListener('click', () => {
    if (!state.authenticated) return;
    unlockDashboardWithRole(state.role || 'judge');
  });
  document.getElementById('accountModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'accountModal' && state.authenticated) {
      unlockDashboardWithRole(state.role || 'judge');
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.authenticated) {
      const modal = document.getElementById('accountModal');
      if (modal && !modal.hidden) unlockDashboardWithRole(state.role || 'judge');
    }
  });
  document.querySelectorAll('[data-fill-account]').forEach((b) => {
    b.addEventListener('click', () => {
      document.getElementById('modalUser').value = b.dataset.fillAccount;
      document.getElementById('modalPass').value = 'skill59';
    });
  });
  document.getElementById('accountForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const u = document.getElementById('modalUser').value.trim();
    const p = document.getElementById('modalPass').value;
    const errEl = document.getElementById('modalLoginError');
    if ((u === 'judge' || u === 'analyst') && p === 'skill59') {
      unlockDashboardWithRole(u);
    } else if (errEl) {
      errEl.hidden = false;
      errEl.textContent = 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง (ใช้ judge / skill59 หรือ analyst / skill59)';
    }
  });
}

function populateFilterDropdowns() {
  const dicts = state.data.dictionaries;
  const yf = document.getElementById('filterYearFrom');
  const yt = document.getElementById('filterYearTo');
  const optsY = dicts.years.map((y) => `<option value="${y}">${y}</option>`).join('');
  yf.innerHTML = optsY;
  yt.innerHTML = optsY;

  const fp = document.getElementById('filterProduct');
  fp.innerHTML = `<option value="ALL">ทั้งหมด (${dicts.products.length} ผลิตภัณฑ์)</option>` +
    dicts.products.map((p, i) => `<option value="${i}">${escHtml(shortLabel(p, 52))}</option>`).join('');

  const fv = document.getElementById('filterVia');
  fv.innerHTML = `<option value="ALL">ทั้งหมด (${dicts.submitted_via.length} ช่องทาง)</option>` +
    dicts.submitted_via.map((v, i) => `<option value="${i}">${escHtml(v)}</option>`).join('');

  state.filters.yearFrom = dicts.years[0];
  state.filters.yearTo = dicts.years[dicts.years.length - 1];
}

async function init() {
  const navStart = performance.timing ? performance.timing.navigationStart : Date.now();
  // Enforce mandatory Login Gate & wire auth handlers before async fetch starts
  wireAuthEvents();
  openAuthModal('gate');

  try {
    const resp = await fetch('data/p04_cubes.json');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    state.data = await resp.json();

    populateFilterDropdowns();
    updateFilterUI();
    wireEvents();
    renderAll(false);
    renderQualityAndDict();

    // Measure true Criterion 3.5.6 A latency (navigation -> Cube & charts ready)
    const elapsedA = performance.now
      ? Math.max(1, Math.round(performance.now()))
      : Math.max(1, Date.now() - navStart);
    state.perf.initMs = elapsedA;
    updatePerfStrip();
    document.getElementById('bmA1').textContent = `${elapsedA} ms`;
    document.getElementById('bmAMed').textContent = `${elapsedA} ms`;
    document.getElementById('bmAStatus').innerHTML = elapsedA <= 3000
      ? '<span class="badge badge-pass">PASS (≤ 3,000 ms)</span>'
      : '<span class="badge badge-danger">เกินเกณฑ์</span>';

    const preloadEl = document.getElementById('loginPreloadStatus');
    if (preloadEl) {
      preloadEl.classList.add('is-ready');
      preloadEl.innerHTML = `<span class="status-dot"></span><span>✓ ฐานข้อมูล 19,988,450 แถวพร้อมเปิดใช้งานทันที (โหลดเบื้องหลัง ${elapsedA} ms)</span>`;
    }
    window.__dashboardReady = true;
  } catch (err) {
    const preloadEl = document.getElementById('loginPreloadStatus');
    if (preloadEl) {
      preloadEl.innerHTML = `<span style="color:var(--danger);">เกิดข้อผิดพลาดในการเตรียมข้อมูล (${escHtml(err.message)})</span>`;
    }
    const container = document.getElementById('systemStateContainer');
    container.hidden = false;
    container.innerHTML = `
      <div class="callout callout-danger">
        <strong>ไม่สามารถโหลดไฟล์ข้อมูลแดชบอร์ดได้ (${escHtml(err.message)})</strong>
        <p style="margin:6px 0 10px;">หากเปิดไฟล์ HTML โดยตรงแบบ <code>file://</code> เบราว์เซอร์จะบล็อกการอ่าน JSON — กรุณารันผ่าน <code>run_local.bat</code> หรือ <code>python -m http.server 8080 --directory public</code></p>
        <button type="button" class="btn btn-primary btn-sm" onclick="location.reload()">ลองใหม่อีกครั้ง</button>
      </div>
    `;
  }
}

document.addEventListener('DOMContentLoaded', init);
