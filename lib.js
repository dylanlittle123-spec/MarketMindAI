// MarketMind AI - pure helper functions (no DOM access), so they can be tested in Node.
(function (root) {
  const L = {};

  /* ---------- safety + formatting ---------- */
  L.esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  L.safeUrl = (u) => (/^https?:\/\//i.test(String(u || "")) ? String(u) : "#");
  const ok = (v) => v !== null && v !== undefined && v !== "" && isFinite(v);
  L.ok = ok;
  L.num = (v, d = 2) => (ok(v) ? Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) : "—");
  L.pct = (v, d = 1) => (ok(v) ? (v > 0 ? "+" : "") + Number(v).toFixed(d) + "%" : "—");
  L.pctPlain = (v, d = 1) => (ok(v) ? Number(v).toFixed(d) + "%" : "—");
  L.usd = (v, d = 2) => (ok(v) ? "$" + L.num(v, d) : "—");
  // Finnhub market cap is in millions of USD.
  L.capFromMillions = (m) => {
    if (!ok(m)) return "—";
    if (m >= 1e6) return "$" + (m / 1e6).toFixed(2) + "T";
    if (m >= 1e3) return "$" + (m / 1e3).toFixed(1) + "B";
    return "$" + m.toFixed(0) + "M";
  };
  L.pick = (obj, keys) => {
    for (const k of keys) if (obj && ok(obj[k])) return Number(obj[k]);
    return null;
  };

  /* ---------- statistics ---------- */
  L.median = (arr) => {
    const a = arr.filter(ok).map(Number).sort((x, y) => x - y);
    if (!a.length) return null;
    const m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  };
  L.yearsBetween = (t0, t1) => (t1 - t0) / 31557600;
  L.cagr = (first, last, years) => (first > 0 && last > 0 && years > 0 ? (Math.pow(last / first, 1 / years) - 1) * 100 : null);
  L.maxDrawdown = (c) => {
    let peak = -Infinity, worst = 0;
    for (const v of c) {
      if (v > peak) peak = v;
      const dd = (v - peak) / peak;
      if (dd < worst) worst = dd;
    }
    return worst * 100;
  };
  L.annualVol = (c, periodsPerYear = 12) => {
    const r = [];
    for (let i = 1; i < c.length; i++) r.push(c[i] / c[i - 1] - 1);
    if (r.length < 2) return null;
    const mean = r.reduce((a, b) => a + b, 0) / r.length;
    const v = r.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (r.length - 1);
    return Math.sqrt(v) * Math.sqrt(periodsPerYear) * 100;
  };
  L.rebase = (c, base = 100) => c.map((v) => (v / c[0]) * base);
  // Calendar-year returns from price points. The first year is skipped (partial); a final non-December year is flagged YTD.
  L.calendarReturns = (t, c) => {
    const lastOfYear = new Map();
    t.forEach((ts, i) => lastOfYear.set(new Date(ts * 1000).getUTCFullYear(), { v: c[i], month: new Date(ts * 1000).getUTCMonth() }));
    const years = [...lastOfYear.keys()].sort((a, b) => a - b);
    const out = [];
    for (let i = 1; i < years.length; i++) {
      const cur = lastOfYear.get(years[i]), prev = lastOfYear.get(years[i - 1]);
      out.push({ year: years[i], ret: (cur.v / prev.v - 1) * 100, ytd: i === years.length - 1 && cur.month < 11 });
    }
    return out;
  };
  L.nearest = (t, x) => {
    let lo = 0, hi = t.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (t[mid] < x) lo = mid; else hi = mid;
    }
    return Math.abs(t[lo] - x) <= Math.abs(t[hi] - x) ? lo : hi;
  };

  /* ---------- headline tagging (transparent keyword rules) ---------- */
  const TAGS = [
    ["Earnings", /earn|revenue|quarter|guidance|outlook|forecast|profit|sales/i],
    ["Analyst", /upgrade|downgrade|price target|analyst|rating|initiates/i],
    ["Deals", /acqui|merger|buyout|partnership|contract|agreement|deal\b|invest(s|ment) in/i],
    ["Legal / regulation", /lawsuit|\bsue|probe|antitrust|regulat|fine[sd]?\b|tariff|\bban\b|sanction|investigation/i],
    ["Product", /launch|unveil|release|new product|approval|\bfda\b|trial|chip|model/i],
    ["Capital return", /dividend|buyback|repurchase|stock split|\bsplit\b/i],
    ["Leadership", /\bceo\b|\bcfo\b|resign|appoint|steps down|names new|chairman/i],
  ];
  L.tagHeadline = (text) => TAGS.filter(([, re]) => re.test(text || "")).map(([n]) => n);

  /* ---------- quantitative signals (educational rules, not advice) ---------- */
  // tone: "Strength" | "Watch" | "Info"
  L.signals = (m, price, peerMedians) => {
    const s = [];
    const g = L.pick(m, ["revenueGrowthTTMYoy", "revenueGrowthQuarterlyYoy"]);
    if (ok(g)) s.push({ tone: g >= 10 ? "Strength" : g < 0 ? "Watch" : "Info", label: "Growth", text: `Revenue grew ${g.toFixed(1)}% over the last twelve months${g >= 10 ? ", a strong pace." : g < 0 ? ", so sales are shrinking." : ", a modest pace."}` });
    const nm = L.pick(m, ["netProfitMarginTTM", "netProfitMarginAnnual"]);
    if (ok(nm)) s.push({ tone: nm >= 15 ? "Strength" : nm < 0 ? "Watch" : "Info", label: "Profitability", text: `Net profit margin is ${nm.toFixed(1)}%${nm >= 15 ? ", which is high." : nm < 0 ? ", so the company loses money." : "."}` });
    const de = L.pick(m, ["totalDebt/totalEquityQuarterly", "totalDebt/totalEquityAnnual"]);
    if (ok(de)) s.push({ tone: de < 0.5 ? "Strength" : de >= 1.5 ? "Watch" : "Info", label: "Debt", text: `Debt-to-equity is ${de.toFixed(2)}${de < 0.5 ? ", a light debt load." : de >= 1.5 ? ", a heavy debt load." : "."}` });
    const pe = L.pick(m, ["peTTM", "peBasicExclExtraTTM", "peNormalizedAnnual"]);
    if (ok(pe) && peerMedians && ok(peerMedians.pe) && peerMedians.pe > 0) {
      const ratio = pe / peerMedians.pe;
      s.push({ tone: ratio <= 0.8 ? "Strength" : ratio >= 1.25 ? "Watch" : "Info", label: "Valuation", text: `P/E of ${pe.toFixed(1)} vs. a peer median of ${peerMedians.pe.toFixed(1)}${ratio <= 0.8 ? ": cheaper than peers (ask why)." : ratio >= 1.25 ? ": a premium to peers, so growth must deliver." : ": in line with peers."}` });
    } else if (ok(pe)) {
      s.push({ tone: "Info", label: "Valuation", text: `P/E is ${pe.toFixed(1)}. Compare it with competitors before judging it.` });
    }
    const hi = L.pick(m, ["52WeekHigh"]), lo = L.pick(m, ["52WeekLow"]);
    if (ok(hi) && ok(lo) && ok(price) && hi > lo) {
      const pos = (price - lo) / (hi - lo);
      s.push({ tone: "Info", label: "52-week range", text: `Trading at ${(pos * 100).toFixed(0)}% of its 52-week range ($${lo.toFixed(2)} to $${hi.toFixed(2)})${pos > 0.9 ? ", near its high." : pos < 0.2 ? ", near its low." : "."}` });
    }
    const beta = L.pick(m, ["beta"]);
    if (ok(beta)) s.push({ tone: beta > 1.3 ? "Watch" : "Info", label: "Volatility", text: `Beta is ${beta.toFixed(2)}${beta > 1.3 ? ", so it tends to swing more than the market." : beta < 0.8 ? ", so it tends to swing less than the market." : ", close to the market."}` });
    return s;
  };

  /* ---------- SVG charts (no external libraries) ---------- */
  const COLORS = ["#72e0d1", "#f0b66c", "#82aaff", "#c9a7ff"];
  L.COLORS = COLORS;

  L.niceTicks = (min, max, count = 4) => {
    if (min === max) { min -= 1; max += 1; }
    const raw = (max - min) / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
    const start = Math.floor(min / step) * step;
    const ticks = [];
    for (let v = start; v <= max + step * 0.999; v += step) ticks.push(Math.round(v / step) * step);
    return ticks;
  };

  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  L.dateLabel = (ts, spanYears) => {
    const d = new Date(ts * 1000);
    return spanYears > 2 ? String(d.getUTCFullYear()) : MON[d.getUTCMonth()] + " '" + String(d.getUTCFullYear()).slice(2);
  };
  L.fullDate = (ts) => {
    const d = new Date(ts * 1000);
    return MON[d.getUTCMonth()] + " " + d.getUTCDate() + ", " + d.getUTCFullYear();
  };

  // series: [{name, t:[], v:[]}]. Returns {svg, meta} where meta lets the page add hover tooltips.
  L.lineChart = (series, opts = {}) => {
    const W = 720, H = opts.h || 300, P = { l: 56, r: 16, t: 14, b: 28 };
    const all = series.flatMap((s) => s.v);
    const tmin = Math.min(...series.map((s) => s.t[0])), tmax = Math.max(...series.map((s) => s.t[s.t.length - 1]));
    const ticks = L.niceTicks(Math.min(...all), Math.max(...all), 4);
    const ymin = ticks[0], ymax = ticks[ticks.length - 1];
    const X = (t) => P.l + ((t - tmin) / (tmax - tmin || 1)) * (W - P.l - P.r);
    const Y = (v) => H - P.b - ((v - ymin) / (ymax - ymin || 1)) * (H - P.t - P.b);
    const fmtY = opts.fmtY || ((v) => L.num(v, v >= 100 ? 0 : 2));
    let g = "";
    ticks.forEach((tk) => { g += `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(tk).toFixed(1)}" y2="${Y(tk).toFixed(1)}" stroke="#24354d" stroke-width="1"/><text x="${P.l - 8}" y="${(Y(tk) + 4).toFixed(1)}" text-anchor="end" fill="#91a3bb" font-size="11">${L.esc(fmtY(tk))}</text>`; });
    const span = L.yearsBetween(tmin, tmax);
    for (let i = 0; i <= 4; i++) {
      const ts = tmin + ((tmax - tmin) * i) / 4;
      g += `<text x="${X(ts).toFixed(1)}" y="${H - 8}" text-anchor="${i === 0 ? "start" : i === 4 ? "end" : "middle"}" fill="#91a3bb" font-size="11">${L.dateLabel(ts, span)}</text>`;
    }
    series.forEach((s, i) => {
      const d = s.t.map((t, j) => (j ? "L" : "M") + X(t).toFixed(1) + " " + Y(s.v[j]).toFixed(1)).join("");
      g += `<path d="${d}" fill="none" stroke="${COLORS[i % COLORS.length]}" stroke-width="2" stroke-linejoin="round"/>`;
    });
    const label = opts.label || "Line chart";
    const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${L.esc(label)}" class="chart-svg" preserveAspectRatio="xMidYMid meet">${g}<line class="hover-line" x1="0" x2="0" y1="${P.t}" y2="${H - P.b}" stroke="#91a3bb" stroke-dasharray="3 3" style="display:none"/></svg>`;
    return { svg, meta: { W, H, P, tmin, tmax, ymin, ymax } };
  };

  // Vertical columns for values that can be negative (e.g., calendar-year returns). Values are labeled, so color is not the only cue.
  L.columnChart = (items, opts = {}) => {
    const W = 720, H = opts.h || 280, P = { l: 48, r: 12, t: 24, b: 30 };
    const vals = items.map((i) => i.value);
    const ticks = L.niceTicks(Math.min(0, ...vals), Math.max(0, ...vals), 4);
    const ymin = ticks[0], ymax = ticks[ticks.length - 1];
    const Y = (v) => H - P.b - ((v - ymin) / (ymax - ymin || 1)) * (H - P.t - P.b);
    const bw = (W - P.l - P.r) / items.length;
    let g = "";
    ticks.forEach((tk) => { g += `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(tk).toFixed(1)}" y2="${Y(tk).toFixed(1)}" stroke="${tk === 0 ? "#5a7090" : "#24354d"}"/><text x="${P.l - 6}" y="${(Y(tk) + 4).toFixed(1)}" text-anchor="end" fill="#91a3bb" font-size="11">${tk}%</text>`; });
    items.forEach((it, i) => {
      const x = P.l + i * bw + bw * 0.18, w = bw * 0.64;
      const y0 = Y(0), y1 = Y(it.value);
      const top = Math.min(y0, y1), h = Math.max(1, Math.abs(y1 - y0));
      g += `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${it.value >= 0 ? "#72e0d1" : "#f0b66c"}"/>`;
      g += `<text x="${(x + w / 2).toFixed(1)}" y="${(it.value >= 0 ? top - 5 : top + h + 13).toFixed(1)}" text-anchor="middle" fill="#c5d2e2" font-size="10.5">${it.value.toFixed(0)}%</text>`;
      g += `<text x="${(x + w / 2).toFixed(1)}" y="${H - 9}" text-anchor="middle" fill="#91a3bb" font-size="11">${L.esc(it.label)}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${L.esc(opts.label || "Column chart")}" class="chart-svg">${g}</svg>`;
  };

  // Horizontal bars for holdings weights.
  L.hbarChart = (items, opts = {}) => {
    const W = 720, row = 34, P = { l: 190, r: 60, t: 6, b: 6 };
    const H = P.t + P.b + row * items.length;
    const max = Math.max(...items.map((i) => i.value), 1);
    let g = "";
    items.forEach((it, i) => {
      const y = P.t + i * row, w = ((W - P.l - P.r) * it.value) / max;
      const name = it.label.length > 28 ? it.label.slice(0, 27) + "…" : it.label;
      g += `<text x="${P.l - 10}" y="${y + 21}" text-anchor="end" fill="#c5d2e2" font-size="12">${L.esc(name)}</text><rect x="${P.l}" y="${y + 6}" width="${w.toFixed(1)}" height="20" rx="3" fill="${COLORS[0]}"/><text x="${(P.l + w + 7).toFixed(1)}" y="${y + 21}" fill="#c5d2e2" font-size="12">${it.value.toFixed(1)}%</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${L.esc(opts.label || "Bar chart")}" class="chart-svg">${g}</svg>`;
  };

  if (typeof module !== "undefined" && module.exports) module.exports = L;
  else root.MM = L;
})(typeof window !== "undefined" ? window : globalThis);
