// MarketMind AI - page logic. Pure helpers live in lib.js (window.MM).
(function () {
  "use strict";
  // Cloudflare Worker address. API keys live in the Worker as secrets - never put keys in this file.
  const API_URL = "https://marketmind-api.dylanlittle123.workers.dev";

  const { esc, safeUrl, num, pct, pctPlain, usd, capFromMillions, pick, median, ok } = window.MM;
  const $ = (id) => document.getElementById(id);
  const TICKER_RE = /^[A-Z0-9.\-]{1,10}$/;

  // Remove keys saved by earlier versions of the site.
  try { localStorage.removeItem("mm_finnhub"); localStorage.removeItem("mm_gemini"); } catch (e) {}

  /* ---------------- data service ---------------- */
  const cache = new Map();
  async function api(path, options) {
    if (!API_URL) throw Error("Live data is not set up yet.");
    const isGet = !options || !options.method || options.method === "GET";
    const hit = isGet && cache.get(path);
    if (hit && Date.now() - hit.time < 300000) return hit.data;
    let r;
    try { r = await fetch(API_URL.replace(/\/+$/, "") + path, options); } catch (e) { throw Error("Could not reach the data service."); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(data.error || "Request failed (" + r.status + ").");
    if (isGet) cache.set(path, { time: Date.now(), data });
    return data;
  }
  const q = (t) => "?symbol=" + encodeURIComponent(t);
  const getQuote = async (t) => {
    const d = await api("/quote" + q(t));
    if (!d.c) throw Error("No current quote returned for " + t + ".");
    return { price: d.c, change: d.d, percent: d.dp, high: d.h, low: d.l, previous: d.pc };
  };
  const getChart = (t, range) => api("/chart" + q(t) + "&range=" + range);
  const aiResearch = (ticker, question, mode) => api("/research", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ticker, question, mode }) });

  const toastEl = $("toast");
  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
  }
  function downloadFile(name, mime, content) {
    const url = URL.createObjectURL(new Blob([content], { type: mime + ";charset=utf-8" }));
    const l = document.createElement("a"); l.href = url; l.download = name; document.body.appendChild(l); l.click(); l.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} if (SYNC_KEYS.includes(k)) scheduleSync(); },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };
  const SYNC_KEYS = ["mm_notebook", "mm_rubric", "mm_saved"];
  const acct = { token: store.get("mm_token", ""), user: store.get("mm_user", ""), timer: null, pausing: false };
  const txt = (x) => (typeof x === "string" ? x : x && typeof x === "object" ? Object.values(x).filter((v) => v != null).join(" - ") : String(x == null ? "" : x));
  const arr = (x) => (Array.isArray(x) ? x.map(txt).filter(Boolean) : []);

  /* ---------------- starter companies ---------------- */
  const stocks = [
    ["AAPL", "Apple", "Technology"], ["MSFT", "Microsoft", "Technology"], ["NVDA", "NVIDIA", "Semiconductors"], ["GOOGL", "Alphabet", "Communication"],
    ["AMZN", "Amazon", "Consumer"], ["META", "Meta Platforms", "Communication"], ["TSLA", "Tesla", "Automotive"], ["AVGO", "Broadcom", "Semiconductors"],
    ["AMD", "Advanced Micro Devices", "Semiconductors"], ["QCOM", "Qualcomm", "Semiconductors"], ["INTC", "Intel", "Semiconductors"], ["MU", "Micron", "Semiconductors"],
    ["ADBE", "Adobe", "Software"], ["INTU", "Intuit", "Software"], ["PANW", "Palo Alto Networks", "Software"], ["CRWD", "CrowdStrike", "Software"],
    ["COST", "Costco", "Consumer"], ["PEP", "PepsiCo", "Consumer"], ["SBUX", "Starbucks", "Consumer"], ["BKNG", "Booking Holdings", "Consumer"],
    ["NFLX", "Netflix", "Communication"], ["TMUS", "T-Mobile US", "Communication"], ["TTWO", "Take-Two Interactive", "Gaming"],
    ["AMGN", "Amgen", "Healthcare"], ["GILD", "Gilead Sciences", "Healthcare"], ["VRTX", "Vertex Pharmaceuticals", "Healthcare"], ["ISRG", "Intuitive Surgical", "Healthcare"],
    ["LLY", "Eli Lilly", "Healthcare"], ["JNJ", "Johnson & Johnson", "Healthcare"], ["UNH", "UnitedHealth", "Healthcare"],
    ["HON", "Honeywell", "Industrial"], ["CAT", "Caterpillar", "Industrial"], ["PLD", "Prologis", "Industrial"],
    ["BRK.B", "Berkshire Hathaway", "Finance"], ["JPM", "JPMorgan Chase", "Finance"], ["V", "Visa", "Finance"],
    ["XOM", "Exxon Mobil", "Energy"], ["CVX", "Chevron", "Energy"], ["WMT", "Walmart", "Consumer"], ["DIS", "Walt Disney", "Communication"],
  ].map(([ticker, name, sector]) => ({ ticker, name, sector }));

  const safeId = (s) => s.replace(/[^a-z0-9]/gi, "");
  const priceText = {}; // ticker -> {price, line, percent, up}
  const NYSE = new Set(["LLY", "JNJ", "UNH", "CAT", "PLD", "BRK.B", "JPM", "V", "XOM", "CVX", "DIS"]);
  stocks.forEach((s) => { s.exchange = NYSE.has(s.ticker) ? "NYSE" : "NASDAQ"; });
  let exchange = "NASDAQ", selected = "NVDA", previewRun = 0;

  /* ---------------- tabs ---------------- */
  const tabs = $("tabs"), glide = tabs.querySelector(".tab-glide");
  function moveGlide() {
    const on = tabs.querySelector("a.on"); if (!on) return;
    glide.style.width = on.offsetWidth + "px"; glide.style.transform = `translateX(${on.offsetLeft}px)`;
  }
  function showView(id) {
    const name = id === "research" ? "analyze" : document.querySelector(`[data-view="${id}"]`) ? id : "markets";
    document.querySelectorAll(".view").forEach((v) => { v.hidden = v.dataset.view !== name; });
    tabs.querySelectorAll("a").forEach((x) => { const on = x.dataset.tab === name; x.classList.toggle("on", on); if (on) x.setAttribute("aria-current", "page"); else x.removeAttribute("aria-current"); });
    moveGlide();
    if (id === "research") $("research").scrollIntoView(); else window.scrollTo(0, 0);
  }
  function go(id) { if (location.hash === "#" + id) showView(id); else location.hash = id; }
  window.addEventListener("hashchange", () => showView(location.hash.slice(1)));
  window.addEventListener("resize", moveGlide);
  if (document.fonts) document.fonts.ready.then(moveGlide);

  /* ---------------- stock browser ---------------- */
  const saved = new Set(store.get("mm_saved", []));
  function sectorList() { return [...new Set(stocks.map((s) => s.sector))].sort(); }
  const inExchange = (s) => exchange === "all" || (exchange === "saved" ? saved.has(s.ticker) : s.exchange === exchange || s.exchange === "Added");
  function fillSectorFilter() {
    const current = $("sectorFilter").value || "all";
    const pool = stocks.filter(inExchange);
    const names = sectorList().filter((n) => pool.some((s) => s.sector === n));
    const value = names.includes(current) ? current : "all";
    $("sectorFilter").innerHTML = '<option value="all">All sectors</option>' + sectorList().map((s) => `<option>${esc(s)}</option>`).join("");
    $("sectorFilter").value = value;
    $("sectorBar").innerHTML = ["all", ...names].map((n) => `<button data-sector="${esc(n)}" class="${n === value ? "on" : ""}" aria-pressed="${n === value}">${n === "all" ? "All sectors" : esc(n)} <em>${n === "all" ? pool.length : pool.filter((s) => s.sector === n).length}</em></button>`).join("");
  }
  const moveClass = (p) => (p ? (p.up ? "up" : "down") : "");
  function visibleStocks() {
    const query = $("stockSearch").value.trim().toLowerCase(), sector = $("sectorFilter").value, sort = $("sortBy").value;
    const list = stocks.filter((s) => inExchange(s) && (s.ticker.toLowerCase().includes(query) || s.name.toLowerCase().includes(query)) && (sector === "all" || s.sector === sector));
    if (sort === "ticker" || sort === "name") list.sort((x, y) => x[sort].localeCompare(y[sort]));
    if (sort === "move") { const m = (s) => (priceText[s.ticker] ? Math.abs(priceText[s.ticker].percent) : -1); list.sort((x, y) => m(y) - m(x)); }
    return list;
  }
  function renderStocks() {
    const list = visibleStocks();
    if (list.length && !list.some((s) => s.ticker === selected)) selected = list[0].ticker;
    $("stockGrid").innerHTML = list.map((s) => {
      const p = priceText[s.ticker], on = s.ticker === selected;
      return `<article class="stock-card${on ? " on" : ""}" tabindex="${on ? 0 : -1}" role="option" aria-selected="${on}" data-ticker="${esc(s.ticker)}"><span class="ticker">${esc(s.ticker)}</span><span class="company">${esc(s.name)}</span><span class="sector">${esc(s.sector)}</span><span class="quote" id="price-${safeId(s.ticker)}">${p ? esc(p.price) : ""}</span><span class="quote-note ${moveClass(p)}">${p ? esc(p.line) : ""}</span></article>`;
    }).join("") || `<p class="none">${exchange === "saved" && !saved.size ? "Nothing saved yet. Pick a stock and press Save." : "No companies match. Clear the filter or add the ticker below."}</p>`;
    renderPreview();
  }
  function sparkline(values) {
    const min = Math.min(...values), span = Math.max(...values) - min || 1;
    const pts = values.map((v, i) => `${((i / (values.length - 1 || 1)) * 300).toFixed(1)},${(80 - ((v - min) / span) * 72).toFixed(1)}`).join(" ");
    return `<svg viewBox="0 0 300 88" preserveAspectRatio="none" role="img" aria-label="One month price trend" class="spark ${values[values.length - 1] >= values[0] ? "rise" : "fall"}"><polyline points="${pts}" pathLength="1"/></svg>`;
  }
  let previewTimer, previewShown = "";
  function renderPreview() {
    const box = $("preview"), s = stocks.find((x) => x.ticker === selected);
    box.hidden = !s || !visibleStocks().length;
    if (box.hidden) { previewShown = ""; return; }
    const p = priceText[s.ticker], key = s.ticker + saved.has(s.ticker) + (p ? p.price + p.line : "");
    if (key === previewShown) return;
    previewShown = key;
    box.innerHTML = `<div class="pv-id"><h3>${esc(s.ticker)}</h3><p>${esc(s.name)}<br><span>${esc(s.sector)}${s.exchange === "Added" ? "" : ", " + (s.exchange === "NASDAQ" ? "Nasdaq" : "NYSE")}</span></p></div>
      <div class="pv-price"><strong>${p ? esc(p.price) : "…"}</strong><span class="${moveClass(p)}">${p ? esc(p.line) + " today" : ""}</span></div>
      <div class="pv-chart" id="pvChart"></div>
      <button class="btn primary full" data-act="analyze">Analyze ${esc(s.ticker)}</button>
      <div class="pv-actions"><button class="btn ghost" data-act="news">News</button><button class="btn ghost" data-act="compare">Compare</button><button class="btn ghost" data-act="save" aria-pressed="${saved.has(s.ticker)}">${saved.has(s.ticker) ? "Saved ✓" : "Save"}</button></div>`;
    // wait a moment so arrowing through the list does not fire a request per row
    clearTimeout(previewTimer);
    const run = ++previewRun;
    previewTimer = setTimeout(async () => {
      if (!priceText[s.ticker]) await loadCardQuote(s.ticker);
      try {
        const d = await getChart(s.ticker, "1mo");
        if (run === previewRun && $("pvChart") && d.c && d.c.length > 1) $("pvChart").innerHTML = sparkline(d.c) + "<small>Past month</small>";
      } catch (e) { if (run === previewRun && $("pvChart")) $("pvChart").innerHTML = "<small>Price history is unavailable right now.</small>"; }
      if (run === previewRun && !priceText[s.ticker]) { const el = box.querySelector(".pv-price strong"); if (el) el.textContent = "Price unavailable"; }
    }, 250);
  }
  function selectStock(t, focus) {
    selected = t;
    document.querySelectorAll(".stock-card").forEach((c) => { const on = c.dataset.ticker === t; c.classList.toggle("on", on); c.setAttribute("aria-selected", on); c.tabIndex = on ? 0 : -1; if (on && focus) c.focus(); });
    renderPreview();
  }
  function openStock(t) {
    $("anTicker").value = t; $("researchTicker").value = t; $("newsTicker").value = t;
    go("analyze");
    analyze(t);
  }
  $("stockGrid").addEventListener("click", (e) => { const c = e.target.closest(".stock-card"); if (c) selectStock(c.dataset.ticker); });
  $("stockGrid").addEventListener("dblclick", (e) => { const c = e.target.closest(".stock-card"); if (c) openStock(c.dataset.ticker); });
  $("stockGrid").addEventListener("keydown", (e) => {
    const c = e.target.closest(".stock-card"); if (!c) return;
    if (e.key === "Enter") { e.preventDefault(); openStock(c.dataset.ticker); return; }
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (!step) return;
    e.preventDefault();
    const next = step > 0 ? c.nextElementSibling : c.previousElementSibling;
    if (next) selectStock(next.dataset.ticker, true);
  });
  $("preview").addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const act = b.dataset.act, t = selected;
    if (act === "analyze") openStock(t);
    if (act === "news") { $("newsTicker").value = t; go("news"); loadNews("company"); }
    if (act === "compare") {
      const ids = ["compareA", "compareB", "compareC"];
      const rest = ids.map((i) => $(i).value.trim().toUpperCase()).filter((v) => v && v !== t);
      [t, ...rest].slice(0, 3).forEach((v, i) => { $(ids[i]).value = v; });
      go("tools"); toast(t + " added to comparison.");
    }
    if (act === "save") { if (saved.has(t)) saved.delete(t); else saved.add(t); store.set("mm_saved", [...saved]); fillSectorFilter(); renderStocks(); }
  });
  function pressSeg(el, b) { el.querySelectorAll("button").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); }); }
  $("exchangeSeg").addEventListener("click", (e) => { const b = e.target.closest("[data-ex]"); if (!b) return; exchange = b.dataset.ex; pressSeg($("exchangeSeg"), b); fillSectorFilter(); renderStocks(); });
  $("viewSeg").addEventListener("click", (e) => { const b = e.target.closest("[data-v]"); if (!b) return; pressSeg($("viewSeg"), b); $("stockGrid").className = "stock-grid " + b.dataset.v; store.set("mm_view", b.dataset.v); });
  $("sectorBar").addEventListener("click", (e) => { const b = e.target.closest("[data-sector]"); if (!b) return; $("sectorFilter").value = b.dataset.sector; fillSectorFilter(); renderStocks(); });
  $("stockSearch").addEventListener("input", renderStocks);
  $("sortBy").addEventListener("change", renderStocks);
  function addTicker() {
    const t = $("customTicker").value.trim().toUpperCase();
    if (!TICKER_RE.test(t)) { toast("Enter a valid ticker, like COST."); return; }
    if (!stocks.some((s) => s.ticker === t)) stocks.unshift({ ticker: t, name: t, sector: "Other", exchange: "Added" });
    const s = stocks.find((x) => x.ticker === t);
    if (!inExchange(s)) { exchange = "all"; pressSeg($("exchangeSeg"), $("exchangeSeg").querySelector('[data-ex="all"]')); }
    $("stockSearch").value = ""; $("sectorFilter").value = "all"; selected = t;
    fillSectorFilter(); renderStocks(); $("customTicker").value = "";
    const el = document.querySelector(`.stock-card[data-ticker="${t}"]`); if (el) el.scrollIntoView({ block: "nearest" });
  }
  $("addTicker").onclick = addTicker;
  $("customTicker").addEventListener("keydown", (e) => { if (e.key === "Enter") addTicker(); });
  async function loadCardQuote(t) {
    try {
      const qt = await getQuote(t);
      priceText[t] = { price: "$" + qt.price.toFixed(2), percent: qt.percent, up: qt.change >= 0, line: (qt.change >= 0 ? "▲ " : "▼ ") + Math.abs(qt.percent).toFixed(2) + "%" };
      const el = $("price-" + safeId(t));
      if (el) { el.textContent = priceText[t].price; el.nextElementSibling.textContent = priceText[t].line; el.nextElementSibling.className = "quote-note " + moveClass(priceText[t]); }
      if (t === selected) renderPreview();
    } catch (e) { /* leave the row as is */ }
  }
  $("loadPrices").onclick = async () => {
    const shown = visibleStocks().filter((s) => !priceText[s.ticker]).slice(0, 12).map((s) => s.ticker);
    if (!shown.length) { toast("Prices are already loaded for this list."); return; }
    $("loadPrices").disabled = true; toast("Loading prices…");
    for (const t of shown) { await loadCardQuote(t); await new Promise((r) => setTimeout(r, 400)); }
    $("loadPrices").disabled = false;
    if ($("sortBy").value === "move") renderStocks();
  };

  /* ---------------- home search ---------------- */
  const hero = $("heroInput"), sug = $("heroSuggest");
  const matches = (v) => (v ? stocks.filter((s) => s.ticker.toLowerCase().startsWith(v) || s.name.toLowerCase().includes(v)).sort((x, y) => Number(y.ticker.toLowerCase().startsWith(v)) - Number(x.ticker.toLowerCase().startsWith(v))).slice(0, 6) : []);
  hero.addEventListener("input", () => {
    const m = matches(hero.value.trim().toLowerCase());
    sug.innerHTML = m.map((s) => `<button type="button" role="option" data-t="${esc(s.ticker)}"><b>${esc(s.ticker)}</b><span>${esc(s.name)}</span></button>`).join("");
    sug.hidden = !m.length;
  });
  sug.addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (b) { sug.hidden = true; hero.value = ""; openStock(b.dataset.t); } });
  $("heroForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = hero.value.trim(); if (!v) { hero.focus(); return; }
    const exact = stocks.find((s) => s.ticker === v.toUpperCase()), first = matches(v.toLowerCase())[0];
    const t = exact ? exact.ticker : first ? first.ticker : v.toUpperCase();
    if (!TICKER_RE.test(t)) { toast("Enter a ticker, like NVDA."); return; }
    sug.hidden = true; hero.value = ""; openStock(t);
  });
  document.addEventListener("click", (e) => { if (!e.target.closest("#heroForm")) sug.hidden = true; });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") sug.hidden = true;
    if (e.key === "/" && !/input|textarea|select/i.test(e.target.tagName)) { e.preventDefault(); go("markets"); setTimeout(() => hero.focus(), 0); }
  });

  // what the 3D scene (scene.js) is allowed to use
  $("skip3d").addEventListener("click", (e) => { e.preventDefault(); $("browserTitle").scrollIntoView({ behavior: "smooth" }); });
  window.MMApp = { stocks, priceText, loadCardQuote, openStock, toast };

  /* ---------------- chart helpers ---------------- */
  function hoverify(container, series, meta, fmt) {
    const svg = container.querySelector("svg"); if (!svg) return;
    const line = svg.querySelector(".hover-line");
    let tip = container.querySelector(".tooltip");
    if (!tip) { tip = document.createElement("div"); tip.className = "tooltip"; container.appendChild(tip); }
    const { W, P, tmin, tmax } = meta;
    function move(e) {
      const rect = svg.getBoundingClientRect();
      const xr = ((e.clientX - rect.left) / rect.width) * W;
      const cl = Math.max(P.l, Math.min(W - P.r, xr));
      const t = tmin + ((cl - P.l) / (W - P.l - P.r)) * (tmax - tmin);
      line.setAttribute("x1", cl); line.setAttribute("x2", cl); line.style.display = "block";
      let first = null;
      const rows = series.map((s, i) => {
        const idx = window.MM.nearest(s.t, t); if (first === null) first = s.t[idx];
        return `<span style="color:${window.MM.COLORS[i % 4]}">●</span> ${esc(s.name)}: <b>${esc(fmt(s.v[idx]))}</b>`;
      });
      tip.innerHTML = `<div>${window.MM.fullDate(first)}</div>` + rows.join("<br>");
      tip.style.display = "block";
      const px = e.clientX - rect.left;
      tip.style.left = (px > rect.width * 0.6 ? px - tip.offsetWidth - 14 : px + 14) + "px";
    }
    svg.addEventListener("mousemove", move);
    svg.addEventListener("touchmove", (e) => move(e.touches[0]), { passive: true });
    svg.addEventListener("mouseleave", () => { line.style.display = "none"; tip.style.display = "none"; });
  }
  function drawLine(container, series, opts, fmt) {
    const c = window.MM.lineChart(series, opts);
    container.innerHTML = c.svg;
    hoverify(container, series, c.meta, fmt || ((v) => num(v)));
  }
  const legend = (series) => `<div class="legend">${series.map((s, i) => `<span><i style="background:${window.MM.COLORS[i % 4]}"></i>${esc(s.name)}</span>`).join("")}</div>`;

  /* ---------------- notebook ---------------- */
  const nb = $("notebook");
  nb.value = store.get("mm_notebook", "");
  function updateNoteCount() {
    const lines = nb.value.split("\n").map((l) => l.trim()).filter(Boolean);
    const open = lines.filter((l) => l.includes("___")).length;
    $("noteCount").textContent = (lines.length - open) + " reason" + (lines.length - open === 1 ? "" : "s") + " completed" + (open ? " · " + open + " to fill in" : "");
    store.set("mm_notebook", nb.value);
  }
  function addNote(text) {
    nb.value = (nb.value.trim() ? nb.value.replace(/\s+$/, "") + "\n" : "") + text + "\n";
    updateNoteCount();
    toast("Added to your notebook (News tab). Fill in the blanks in your own words.");
  }
  nb.addEventListener("input", updateNoteCount);
  $("noteClear").onclick = () => { if (!nb.value || confirm("Clear your notebook?")) { nb.value = ""; updateNoteCount(); } };
  $("noteCopy").onclick = async () => { try { await navigator.clipboard.writeText(nb.value); toast("Copied."); } catch (e) { nb.select(); toast("Press Ctrl+C to copy."); } };
  $("noteDl").onclick = () => {
    if (!nb.value.trim()) { toast("Your notebook is empty."); return; }
    const html = "<html><head><meta charset='utf-8'><title>My research notebook</title></head><body><h1>My research notebook</h1>" +
      nb.value.split("\n").filter((l) => l.trim()).map((l) => "<p>" + esc(l) + "</p>").join("") + "</body></html>";
    downloadFile("MarketMind notebook.doc", "application/msword", html);
    toast("Downloaded. Opens in Word or Google Docs.");
  };
  updateNoteCount();
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".addnote"); if (!b) return;
    addNote(b.dataset.text);
  });
  const addBtn = (text) => `<button class="addnote" data-text="${esc(text + " | Number: ___ | Source: ___ | Why it matters: ___")}" title="Add to your notebook as a template">+ Use as reason</button>`;
  const addBtnNews = (n) => `<button class="addnote" data-text="${esc(n.headline + " (" + n.source + ", " + window.MM.fullDate(n.datetime) + ") | Number: ___ | Why it matters: ___")}" title="Add to your notebook as a template">+ Use as reason</button>`;

  /* ---------------- news ---------------- */
  function renderNews(items, el, limit) {
    const list = (items || []).filter((n) => n && n.headline).slice(0, limit || 15);
    if (!list.length) { el.innerHTML = '<div class="empty-state">No recent headlines found.</div>'; return; }
    el.innerHTML = list.map((n) => {
      const tags = window.MM.tagHeadline(n.headline + " " + (n.summary || ""));
      const sum = (n.summary || "").length > 220 ? n.summary.slice(0, 217) + "…" : n.summary || "";
      return `<article class="news-item"><a href="${esc(safeUrl(n.url))}" target="_blank" rel="noopener noreferrer">${esc(n.headline)}</a><div class="news-meta">${esc(n.source || "")} · ${n.datetime ? window.MM.fullDate(n.datetime) : ""}${tags.map((t) => `<span class="tagchip">${esc(t)}</span>`).join("")}</div>${sum ? `<p>${esc(sum)}</p>` : ""}${addBtnNews(n)}</article>`;
    }).join("");
  }
  async function loadNews(kind) {
    const t = $("newsTicker").value.trim().toUpperCase();
    const el = $("newsOut");
    if (kind === "company" && !TICKER_RE.test(t)) { toast("Enter a ticker first."); return; }
    el.innerHTML = '<div class="empty-state">Loading headlines…</div>';
    try { renderNews(await api(kind === "company" ? "/news" + q(t) : "/market-news"), el, 15); }
    catch (e) { el.innerHTML = `<div class="empty-state">${esc(e.message)}</div>`; }
  }
  $("newsCompany").onclick = () => loadNews("company");
  $("newsMarket").onclick = () => loadNews("market");

  /* ---------------- stock analyzer ---------------- */
  const anOut = $("anOut");
  let anRun = 0, anTicker = "";
  const QUICK = ["NVDA", "AAPL", "MSFT", "AMZN", "TSLA", "COST", "NFLX", "AMD"];
  $("anChips").innerHTML = QUICK.map((t) => `<button class="chip" data-t="${t}">${t}</button>`).join("");
  $("anChips").addEventListener("click", (e) => { const b = e.target.closest(".chip"); if (b) { $("anTicker").value = b.dataset.t; analyze(b.dataset.t); } });
  $("anBtn").onclick = () => analyze();
  $("anTicker").addEventListener("keydown", (e) => { if (e.key === "Enter") analyze(); });

  const GLOSS = { "P/E (TTM)": "Price divided by yearly earnings per share. Higher means investors pay more for each dollar of profit.", "Forward P/E": "Price divided by next year's expected earnings.", "Price / sales": "Market value divided by yearly revenue.", "Price / book": "Price compared with the company's net assets.", "EPS (TTM)": "Profit per share over the last 12 months.", "Dividend yield": "Yearly dividend as a share of the price.", "Gross margin": "Share of revenue left after the direct cost of making the product.", "Operating margin": "Share of revenue left after running the business.", "Net margin": "Share of revenue that ends up as profit.", "Return on equity": "Profit made for each dollar shareholders have invested.", "Return on assets": "Profit made for each dollar of assets.", "Debt / equity": "Borrowed money compared with shareholders' money. Higher means more debt.", "Current ratio": "Short-term assets divided by short-term bills. Above 1 is comfortable.", "Beta": "How much the stock swings compared with the market. 1 moves with it.", "Market cap": "Total value of all shares.", "52-week range": "Lowest and highest price in the past year.", "Average annual return": "The yearly growth rate that would give the same total result.", "Volatility (annualized)": "How much the price bounces around in a year.", "Worst drop (peak to trough)": "The biggest fall from a high point to a later low." };
  const metricRow = (label, value, hint) => `<div class="metric"${GLOSS[label] ? ` tabindex="0" title="${esc(GLOSS[label])}"` : ""}><small>${esc(label)}${GLOSS[label] ? " ⓘ" : ""}</small><strong>${esc(value)}</strong>${hint ? `<em>${esc(hint)}</em>` : ""}</div>`;

  function quantHtml(m, price) {
    const pe = pick(m, ["peTTM", "peBasicExclExtraTTM", "peNormalizedAnnual"]);
    const fpe = pick(m, ["forwardPE"]);
    const ps = pick(m, ["psTTM", "psAnnual"]);
    const pb = pick(m, ["pbQuarterly", "pbAnnual"]);
    const eps = pick(m, ["epsTTM", "epsInclExtraItemsTTM"]);
    const dy = pick(m, ["dividendYieldIndicatedAnnual", "currentDividendYieldTTM"]);
    const rg = pick(m, ["revenueGrowthTTMYoy"]), rg3 = pick(m, ["revenueGrowth3Y"]), rg5 = pick(m, ["revenueGrowth5Y"]);
    const eg = pick(m, ["epsGrowthTTMYoy"]), eg3 = pick(m, ["epsGrowth3Y"]), eg5 = pick(m, ["epsGrowth5Y"]);
    const gm = pick(m, ["grossMarginTTM"]), om = pick(m, ["operatingMarginTTM"]), nm = pick(m, ["netProfitMarginTTM"]);
    const roe = pick(m, ["roeTTM"]), roa = pick(m, ["roaTTM"]);
    const de = pick(m, ["totalDebt/totalEquityQuarterly", "totalDebt/totalEquityAnnual"]);
    const cr = pick(m, ["currentRatioQuarterly", "currentRatioAnnual"]);
    const beta = pick(m, ["beta"]), hi = pick(m, ["52WeekHigh"]), lo = pick(m, ["52WeekLow"]);
    return `<div class="metric-group"><h4>Valuation</h4><div class="metrics">${metricRow("P/E (TTM)", ok(pe) ? pe.toFixed(1) : "—")}${metricRow("Forward P/E", ok(fpe) ? fpe.toFixed(1) : "—")}${metricRow("Price / sales", ok(ps) ? ps.toFixed(1) : "—")}${metricRow("Price / book", ok(pb) ? pb.toFixed(1) : "—")}${metricRow("EPS (TTM)", usd(eps))}${metricRow("Dividend yield", pctPlain(dy, 2))}</div></div>
    <div class="metric-group"><h4>Growth</h4><div class="metrics">${metricRow("Revenue, 1 year", pct(rg))}${metricRow("Revenue, 3-yr CAGR", pct(rg3))}${metricRow("Revenue, 5-yr CAGR", pct(rg5))}${metricRow("EPS, 1 year", pct(eg))}${metricRow("EPS, 3-yr CAGR", pct(eg3))}${metricRow("EPS, 5-yr CAGR", pct(eg5))}</div></div>
    <div class="metric-group"><h4>Profitability &amp; health</h4><div class="metrics">${metricRow("Gross margin", pctPlain(gm))}${metricRow("Operating margin", pctPlain(om))}${metricRow("Net margin", pctPlain(nm))}${metricRow("Return on equity", pctPlain(roe))}${metricRow("Return on assets", pctPlain(roa))}${metricRow("Debt / equity", ok(de) ? de.toFixed(2) : "—")}${metricRow("Current ratio", ok(cr) ? cr.toFixed(2) : "—")}${metricRow("Beta", ok(beta) ? beta.toFixed(2) : "—")}${metricRow("52-week range", ok(lo) && ok(hi) ? "$" + lo.toFixed(2) + "–$" + hi.toFixed(2) : "—")}</div></div>`;
  }

  function signalsHtml(m, price, medians) {
    const s = window.MM.signals(m, price, medians);
    if (!s.length) return '<p class="muted small">Not enough data to compute signals.</p>';
    return `<ul class="signals">${s.map((x) => `<li><span class="sig ${x.tone.toLowerCase()}">${esc(x.tone)}</span><b>${esc(x.label)}.</b> ${esc(x.text)}</li>`).join("")}</ul><p class="tiny muted">Signals are simple educational rules (growth, margin, debt, valuation vs. peers, range, volatility), not recommendations.</p>`;
  }

  async function analyze(raw) {
    const t = (raw || $("anTicker").value).trim().toUpperCase();
    if (!TICKER_RE.test(t)) { toast("Enter a valid ticker, like NVDA."); return; }
    $("anTicker").value = t; anTicker = t;
    const run = ++anRun;
    anOut.innerHTML = `<div class="card empty-state">Pulling data for ${esc(t)}…</div>`;
    $("anBtn").disabled = true;
    const [prof, quote, metrics, recs, peers, news] = await Promise.allSettled([
      api("/profile" + q(t)), getQuote(t), api("/metrics" + q(t)), api("/recs" + q(t)), api("/peers" + q(t)), api("/news" + q(t)),
    ]);
    $("anBtn").disabled = false;
    if (run !== anRun) return;
    const P = prof.status === "fulfilled" ? prof.value || {} : {};
    const Q = quote.status === "fulfilled" ? quote.value : null;
    const M = metrics.status === "fulfilled" ? (metrics.value && metrics.value.metric) || {} : {};
    if (!Q && !P.name) {
      const why = quote.status === "rejected" ? quote.reason.message : "No data found.";
      anOut.innerHTML = `<div class="card empty-state">Couldn't load ${esc(t)}. ${esc(why)} Check the ticker spelling and try again.</div>`;
      return;
    }
    const name = P.name || (stocks.find((s) => s.ticker === t) || {}).name || t;
    const ex = P.exchange || "";
    const notNasdaq = ex && !/nasdaq/i.test(ex);
    const cap = ok(P.marketCapitalization) ? P.marketCapitalization : pick(M, ["marketCapitalization"]);
    const up = Q && Q.change >= 0;
    const logo = P.logo && /^https?:\/\//i.test(P.logo) ? `<img class="logo" src="${esc(P.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="logo ph">${esc(t.slice(0, 1))}</span>`;
    const rec = recs.status === "fulfilled" && Array.isArray(recs.value) && recs.value[0] ? recs.value[0] : null;
    const recTotal = rec ? rec.strongBuy + rec.buy + rec.hold + rec.sell + rec.strongSell : 0;

    anOut.innerHTML = `
    <div class="card an-head">${logo}<div class="an-title"><h3>${esc(name)} <span class="ticker-pill">${esc(t)}</span></h3><p class="muted small">${esc([ex, P.finnhubIndustry, P.country, P.ipo ? "IPO " + P.ipo : ""].filter(Boolean).join(" · "))}${notNasdaq ? ` <span class="tagchip">Not NASDAQ-listed</span>` : ""}${P.weburl && /^https?:\/\//i.test(P.weburl) ? ` · <a href="${esc(P.weburl)}" target="_blank" rel="noopener noreferrer">Website</a>` : ""}</p></div>
      <div class="an-price"><strong>${Q ? usd(Q.price) : "—"}</strong>${Q ? `<span class="${up ? "up" : "down"}">${up ? "▲" : "▼"} ${Math.abs(Q.change).toFixed(2)} (${Math.abs(Q.percent).toFixed(2)}%) today</span>` : ""}</div>
      <div class="an-cap"><small>MARKET CAP</small><strong>${capFromMillions(cap)}</strong></div></div>

    <div class="an-grid">
      <div class="card"><div class="chart-head"><h4>Price history <span class="muted small" id="anChgLabel"></span></h4><div class="range-btns" id="anRanges">${["1mo", "6mo", "1y", "5y", "10y"].map((r) => `<button class="chip${r === "1y" ? " on" : ""}" data-range="${r}">${r.replace("mo", "M").replace("y", "Y")}</button>`).join("")}</div></div><div class="chart-box" id="anChart"><div class="empty-state">Loading chart…</div></div></div>
      <div class="card"><h4>Quantitative signals</h4><div id="anSignals">${signalsHtml(M, Q && Q.price, null)}</div>${rec ? `<h4 style="margin-top:18px">Analyst ratings <span class="muted small">(${esc(rec.period || "latest")}, ${recTotal} analysts)</span></h4><div class="recbar" role="img" aria-label="Strong buy ${rec.strongBuy}, buy ${rec.buy}, hold ${rec.hold}, sell ${rec.sell}, strong sell ${rec.strongSell}">${[["strongBuy", "#00855a"], ["buy", "#58b894"], ["hold", "#a9adc9"], ["sell", "#f0917f"], ["strongSell", "#d6341f"]].map(([k, c]) => rec[k] ? `<i style="width:${(rec[k] / recTotal) * 100}%;background:${c}" title="${k}: ${rec[k]}"></i>` : "").join("")}</div><p class="tiny muted">Strong buy ${rec.strongBuy} · Buy ${rec.buy} · Hold ${rec.hold} · Sell ${rec.sell} · Strong sell ${rec.strongSell}</p>` : ""}</div>
    </div>

    <div class="card"><h3 class="sub">The numbers</h3>${quantHtml(M, Q && Q.price)}</div>
    <div class="card"><h3 class="sub">Peers <span class="muted small">(same industry, from Finnhub)</span></h3><div id="anPeers" class="tablewrap"><div class="empty-state">Loading peers…</div></div></div>

    <div class="card"><div class="chart-head"><h3 class="sub">The story <span class="muted small">(AI + live web search)</span></h3><button class="btn ghost" id="anRerun">Re-run</button></div><div id="anAI"><div class="empty-state">Researching ${esc(name)}… this can take 10 to 20 seconds.</div></div></div>

    <div class="card"><h3 class="sub">Recent news</h3><div id="anNews" class="news-list"></div></div>`;

    // price history
    drawRange("1y");
    // news
    renderNews(news.status === "fulfilled" ? news.value : [], $("anNews"), 8);
    if (news.status === "rejected") $("anNews").innerHTML = `<div class="empty-state">${esc(news.reason.message)}</div>`;
    // peers (needs metrics of each peer)
    fillPeers(t, name, M, Q && Q.price, peers.status === "fulfilled" ? peers.value : [], run);
    // qualitative AI
    runQual(t, run);
  }

  async function drawRange(range) {
    const box = $("anChart"); if (!box) return;
    const t = anTicker, run = anRun;
    box.innerHTML = '<div class="empty-state">Loading chart…</div>';
    try {
      const d = await getChart(t, range);
      if (run !== anRun) return;
      const s = [{ name: t, t: d.t, v: d.c }];
      drawLine(box, s, { label: t + " price history", fmtY: (v) => "$" + num(v, v >= 100 ? 0 : 2) }, (v) => "$" + num(v));
      const chg = (d.c[d.c.length - 1] / d.c[0] - 1) * 100;
      $("anChgLabel").textContent = "· " + pct(chg) + " over this period" + (d.adjusted ? " (dividends included)" : "");
    } catch (e) { if (run === anRun) box.innerHTML = `<div class="empty-state">${esc(e.message)}</div>`; }
  }
  anOut.addEventListener("click", (e) => {
    const b = e.target.closest("[data-range]"); if (b) {
      document.querySelectorAll("#anRanges .chip").forEach((c) => c.classList.toggle("on", c === b));
      drawRange(b.dataset.range);
    }
    if (e.target.id === "anRerun") { $("anAI").innerHTML = '<div class="empty-state">Researching again…</div>'; runQual(anTicker, anRun); }
    const pr = e.target.closest("[data-peer]"); if (pr) openStock(pr.dataset.peer);
  });

  async function fillPeers(t, name, M, price, list, run) {
    const box = $("anPeers"); if (!box) return;
    const peerTickers = (list || []).filter((p) => p !== t && TICKER_RE.test(p)).slice(0, 5);
    const results = await Promise.allSettled(peerTickers.map((p) => api("/metrics" + q(p))));
    if (run !== anRun) return;
    const row = (tk, m, self) => {
      const pe = pick(m, ["peTTM", "peBasicExclExtraTTM"]), rg = pick(m, ["revenueGrowthTTMYoy"]), nm = pick(m, ["netProfitMarginTTM"]), de = pick(m, ["totalDebt/totalEquityQuarterly"]), cap = pick(m, ["marketCapitalization"]);
      return `<tr${self ? ' class="self"' : ""}><th scope="row">${self ? esc(tk) : `<button class="linkbtn" data-peer="${esc(tk)}">${esc(tk)}</button>`}</th><td>${capFromMillions(cap)}</td><td>${ok(pe) ? pe.toFixed(1) : "—"}</td><td>${pct(rg)}</td><td>${pctPlain(nm)}</td><td>${ok(de) ? de.toFixed(2) : "—"}</td></tr>`;
    };
    const pm = results.map((r) => (r.status === "fulfilled" && r.value && r.value.metric) || {});
    const medians = { pe: median(pm.map((m) => pick(m, ["peTTM", "peBasicExclExtraTTM"]))), rg: median(pm.map((m) => pick(m, ["revenueGrowthTTMYoy"]))), nm: median(pm.map((m) => pick(m, ["netProfitMarginTTM"]))) };
    if (!peerTickers.length) { box.innerHTML = '<div class="empty-state">No peer list available for this ticker.</div>'; return; }
    box.innerHTML = `<table class="data"><thead><tr><th>Ticker</th><th>Market cap</th><th>P/E</th><th>Revenue growth (1Y)</th><th>Net margin</th><th>Debt / equity</th></tr></thead><tbody>${row(t, M, true)}${peerTickers.map((p, i) => row(p, pm[i])).join("")}<tr class="med"><th scope="row">Peer median</th><td>—</td><td>${ok(medians.pe) ? medians.pe.toFixed(1) : "—"}</td><td>${pct(medians.rg)}</td><td>${pctPlain(medians.nm)}</td><td>—</td></tr></tbody></table><p class="tiny muted">Click a peer to analyze it. Compare the numbers, then ask why the company is cheaper, pricier, faster or slower than its peers.</p>`;
    const sig = $("anSignals"); if (sig) sig.innerHTML = signalsHtml(M, price, medians);
  }

  function list(items, notes) {
    const a = arr(items); if (!a.length) return '<p class="muted small">Not provided.</p>';
    return `<ul class="biglist">${a.map((x) => `<li>${esc(x)}${notes ? addBtn(x) : ""}</li>`).join("")}</ul>`;
  }
  function qualHtml(j, links, limited) {
    const sec = (title, body) => `<div class="qual-sec"><h4>${esc(title)}</h4>${body}</div>`;
    const p = (s) => `<p>${esc(txt(s))}</p>`;
    const srcs = arr(j.sources);
    return `${j.one_liner ? `<p class="lede">${esc(txt(j.one_liner))}</p>` : ""}
    <div class="qual-grid">
      ${sec("Business model", p(j.business_model) + (arr(j.revenue_segments).length ? list(j.revenue_segments) : ""))}
      ${sec("Competitive advantages", list(j.competitive_advantages))}
      ${sec("Management", p(j.management))}
      ${sec("Growth drivers", list(j.growth_drivers, true))}
      ${sec("Catalysts, next 12 months", list(j.catalysts_next_12_months, true))}
      ${sec("Risks", list(j.risks, true))}
      ${sec("Recent developments", list(j.recent_developments, true))}
      ${sec("Valuation take", p(j.valuation_take))}
    </div>
    <div class="bullbear"><div class="bull"><h4>Bull case</h4>${p(j.bull_case)}</div><div class="bear"><h4>Bear case</h4>${p(j.bear_case)}</div></div>
    ${sec("Questions to research next", list(j.questions_to_research_next))}
    <p class="tiny muted"><b>Sources cited by the AI:</b> ${esc(srcs.join("; ") || "none listed")}.</p>
    ${linksHtml(links, limited)}
    <p class="tiny muted">AI-generated from web search. It can be wrong or out of date. Check every number against company filings before using it. Use the “+ Use as reason” buttons to start a note, then rewrite it in your own words.</p>`;
  }
  function linksHtml(links, limited) {
    const note = limited ? `<p class="tiny limited-note"><b>Limited mode:</b> live web search is unavailable right now (its daily limit is used up), so this answer may not include the latest news. Check recent headlines in the News tab before you cite it.</p>` : "";
    const l = (links || []).filter((x) => x && x.uri);
    if (!l.length) return note;
    return note + `<details class="srclinks"><summary>Web sources used (${l.length})</summary><ul>${l.map((x) => `<li><a href="${esc(safeUrl(x.uri))}" target="_blank" rel="noopener noreferrer">${esc(x.title || x.uri)}</a></li>`).join("")}</ul></details>`;
  }
  async function runQual(t, run) {
    const box = $("anAI"); if (!box) return;
    try {
      const d = await aiResearch(t, "", "stock");
      if (run !== anRun) return;
      box.innerHTML = d.json ? qualHtml(d.json, d.links, d.limited) : `<pre class="output">${esc(d.text)}</pre>${linksHtml(d.links, d.limited)}`;
    } catch (e) {
      if (run !== anRun) return;
      box.innerHTML = `<div class="empty-state">AI analysis unavailable: ${esc(e.message)}</div><pre class="output">${esc(builtInResearch(t, "General analysis"))}</pre>`;
    }
  }

  /* ---------------- ETF lab ---------------- */
  const SECTORS = {
    "S&P 500": ["VOO", "SPY", "IVV"], "DOW 30": ["DIA"], "Small caps": ["IWM", "VB"], "Technology": ["VGT", "XLK", "QQQ"], "Semiconductors": ["SMH", "SOXX"],
    "Healthcare": ["VHT", "XLV", "IBB"], "Consumer staples": ["VDC", "XLP"], "Banking, financials, insurance": ["VFH", "XLF", "KBE"],
    "Energy: oil and natural gas": ["VDE", "XLE", "IYE"], "Utilities": ["VPU", "XLU"], "Industrials": ["VIS", "XLI"], "Transportation": ["IYT"], "Airlines": ["JETS"],
    "Defense, weaponry, aerospace": ["ITA", "XAR", "PPA", "SHLD"], "Precious metals and gold": ["GDX", "GLD", "IAU"], "Mining companies": ["XME", "PICK", "COPX"],
    "Agriculture": ["MOO", "DBA"], "Restaurants": ["EATZ"],
  };
  $("etfSector").innerHTML = Object.keys(SECTORS).map((s) => `<option>${esc(s)}</option>`).join("");
  function fillChips() {
    $("etfChips").innerHTML = SECTORS[$("etfSector").value].map((t) => `<button class="chip" data-t="${t}">${t}</button>`).join("") + '<span class="tiny muted">Verify the fund still exists and fits the assignment.</span>';
  }
  $("etfSector").addEventListener("change", fillChips); fillChips();
  $("etfChips").addEventListener("click", (e) => { const b = e.target.closest(".chip"); if (b) $("etfTicker").value = b.dataset.t; });
  $("etfTicker").addEventListener("keydown", (e) => { if (e.key === "Enter") runEtf(); });
  $("etfBtn").onclick = runEtf;

  const MANUAL = [
    ["photos", "10+ photos or videos (operations, key managers, key clients, products, services)"],
    ["alone", "Slides completed alone, 10 slides total"],
    ["cites", "Sources named on the slides"],
    ["verified", "Holdings, market cap and returns checked on the fund company's own page"],
  ];
  const etfState = { ret: false, holdings: false, cap: false, reasons: 0, risks: 0, intl: false };
  function renderRubric() {
    const manual = store.get("mm_rubric", {});
    const auto = [
      ["10-year average annual return", etfState.ret, "calculated from price history"],
      ["5 largest holdings", etfState.holdings, "AI, verify on fund page"],
      ["Market cap / total assets", etfState.cap, "AI, verify on fund page"],
      ["10+ reasons to invest", etfState.reasons >= 10, etfState.reasons ? etfState.reasons + " found" : ""],
      ["10+ risk factors", etfState.risks >= 10, etfState.risks ? etfState.risks + " found" : ""],
      ["International outlook", etfState.intl, ""],
    ];
    $("rubricList").innerHTML = auto.map(([l, d, n]) => `<li class="${d ? "done" : ""}"><span class="mark" aria-hidden="true">${d ? "✓" : "○"}</span><span>${esc(l)}${n ? `<em> ${esc(n)}</em>` : ""}<span class="sr"> ${d ? "(done)" : "(to do)"}</span></span></li>`).join("")
      + MANUAL.map(([k, l]) => `<li class="${manual[k] ? "done" : ""}"><label><input type="checkbox" data-rk="${k}" ${manual[k] ? "checked" : ""}> <span>${esc(l)}</span></label></li>`).join("");
  }
  $("rubricList").addEventListener("change", (e) => { const k = e.target.dataset.rk; if (!k) return; const m = store.get("mm_rubric", {}); m[k] = e.target.checked; store.set("mm_rubric", m); renderRubric(); });
  renderRubric();
  $("outlineBtn").onclick = async () => {
    const t = $("etfTicker").value.trim().toUpperCase() || "[ETF]";
    const o = `10-SLIDE OUTLINE: ${t}\n1. Title + fund snapshot (name, ticker, issuer, sector) + 1 photo\n2. What the ETF is (objective, index tracked, expense ratio) + photo of key product or service\n3. Market cap / total assets + 5 largest holdings (chart)\n4. 10-year average annual return + growth chart vs. the S&P 500\n5. Reasons to invest, 1 to 5 (number + source each) + photos of operations\n6. Reasons to invest, 6 to 10 + photos of key managers or clients\n7. Risk factors, 1 to 5\n8. Risk factors, 6 to 10\n9. International outlook (global demand, trade, geopolitics, foreign exposure) + photo or video\n10. Conclusion + sources\nReminder: 10+ photos or videos total; work alone; write each reason in your own words.`;
    try { await navigator.clipboard.writeText(o); toast("Outline copied."); } catch (e) { toast("Couldn't copy. Select the text manually."); }
  };

  let etfRun = 0, etfData = null;
  async function runEtf() {
    const t = $("etfTicker").value.trim().toUpperCase(), b = ($("etfBench").value.trim().toUpperCase() || "VOO");
    if (!TICKER_RE.test(t) || !TICKER_RE.test(b)) { toast("Enter valid ETF tickers, like VDE and VOO."); return; }
    const run = ++etfRun;
    Object.assign(etfState, { ret: false, holdings: false, cap: false, reasons: 0, risks: 0, intl: false }); renderRubric();
    $("etfOut").innerHTML = `<div class="card empty-state">Pulling 10 years of data for ${esc(t)}…</div>`;
    $("etfBtn").disabled = true;
    const aiP = aiResearch(t, "", "etf").then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }));
    const [c1, c2] = await Promise.allSettled([getChart(t, "10y"), t === b ? Promise.resolve(null) : getChart(b, "10y")]);
    $("etfBtn").disabled = false;
    if (run !== etfRun) return;
    if (c1.status === "rejected") { $("etfOut").innerHTML = `<div class="card empty-state">${esc(c1.reason.message)} Check the ticker.</div>`; return; }
    const d = c1.value, bd = c2.status === "fulfilled" ? c2.value : null;
    const yrs = window.MM.yearsBetween(d.t[0], d.t[d.t.length - 1]);
    const cagr = window.MM.cagr(d.c[0], d.c[d.c.length - 1], yrs);
    const total = (d.c[d.c.length - 1] / d.c[0] - 1) * 100;
    const mdd = window.MM.maxDrawdown(d.c), vol = window.MM.annualVol(d.c, d.t.length > 130 ? 52 : 12);
    const cal = window.MM.calendarReturns(d.t, d.c);
    const best = cal.length ? cal.reduce((a, x) => (x.ret > a.ret ? x : a)) : null, worst = cal.length ? cal.reduce((a, x) => (x.ret < a.ret ? x : a)) : null;
    let bCagr = null;
    if (bd) bCagr = window.MM.cagr(bd.c[0], bd.c[bd.c.length - 1], window.MM.yearsBetween(bd.t[0], bd.t[bd.t.length - 1]));
    etfState.ret = ok(cagr); renderRubric();
    const series = [{ name: t, t: d.t, v: window.MM.rebase(d.c, 10000) }];
    if (bd) series.push({ name: b, t: bd.t, v: window.MM.rebase(bd.c, 10000) });
    const span = `${window.MM.fullDate(d.t[0])} to ${window.MM.fullDate(d.t[d.t.length - 1])}`;
    etfData = { t, b, bd: !!bd, cagr, bCagr, total, best, worst, mdd, vol, cal: cal.filter((x) => !x.ytd), span, profile: null, links: [] };
    $("pptxBtn").disabled = false;
    $("etfOut").innerHTML = `
      <div class="card"><h3 class="sub">${esc(t)} performance</h3>
        <div class="metrics big">${metricRow("Average annual return", pct(cagr), yrs < 9.5 ? "since data begins (" + yrs.toFixed(1) + " yrs)" : "last ~10 years, annualized")}${metricRow("Growth of $10,000", "$" + num(10000 * (1 + total / 100), 0), pct(total, 0) + " total")}${metricRow("Best calendar year", best ? pct(best.ret, 0) : "—", best ? String(best.year) : "")}${metricRow("Worst calendar year", worst ? pct(worst.ret, 0) : "—", worst ? String(worst.year) : "")}${metricRow("Worst drop (peak to trough)", pct(mdd, 0))}${metricRow("Volatility (annualized)", ok(vol) ? vol.toFixed(1) + "%" : "—")}</div>
        <p class="tiny muted">Period: ${esc(span)}. Returns use dividend-adjusted prices (total return) from Yahoo Finance. ${bd ? esc(b) + " average annual return over its period: " + pct(bCagr) + "." : ""} Past performance does not predict future results.</p>
        <h4>Growth of $10,000 ${bd ? "vs. " + esc(b) : ""}</h4>${legend(series)}<div class="chart-box" id="etfGrowth"></div>
        <h4>Return by calendar year</h4><div class="chart-box" id="etfCal"></div>
        ${cal.some((x) => x.ytd) ? '<p class="tiny muted">The latest year is year-to-date.</p>' : ""}</div>
      <div class="card"><h3 class="sub">Fund profile <span class="muted small">(AI + live web search, verify on the fund company's page)</span></h3><div id="etfAI"><div class="empty-state">Researching holdings, reasons, risks and international outlook… 10 to 20 seconds.</div></div></div>`;
    drawLine($("etfGrowth"), series, { label: "Growth of $10,000", fmtY: (v) => "$" + num(v, 0) }, (v) => "$" + num(v, 0));
    $("etfCal").innerHTML = window.MM.columnChart(cal.map((x) => ({ label: String(x.year) + (x.ytd ? "*" : ""), value: x.ret })), { label: t + " return by calendar year" });
    const ai = await aiP;
    if (run !== etfRun) return;
    const box = $("etfAI"); if (!box) return;
    if (!ai.ok) { box.innerHTML = `<div class="empty-state">AI profile unavailable: ${esc(ai.e.message)}. You can still use the performance numbers above, and find holdings on the fund company's website.</div>`; return; }
    const j = ai.v.json;
    if (etfData && etfData.t === t) { etfData.profile = j || null; etfData.links = ai.v.links || []; }
    if (!j) { box.innerHTML = `<pre class="output">${esc(ai.v.text)}</pre>${linksHtml(ai.v.links, ai.v.limited)}`; return; }
    const holdings = (Array.isArray(j.top_holdings) ? j.top_holdings : []).map((h) => ({ label: txt(h.name || h.ticker) + (h.ticker && h.name ? " (" + txt(h.ticker) + ")" : ""), value: Number(h.weight_pct) })).filter((h) => h.label && isFinite(h.value) && h.value > 0).slice(0, 5);
    const reasons = arr(j.reasons_to_invest), risks = arr(j.risk_factors);
    Object.assign(etfState, { holdings: holdings.length >= 5, cap: !!txt(j.total_assets_or_market_cap) && txt(j.total_assets_or_market_cap) !== "null", reasons: reasons.length, risks: risks.length, intl: txt(j.international_outlook).length > 40 });
    renderRubric();
    const fact = (l, v) => (txt(v) && txt(v) !== "null" ? metricRow(l, txt(v)) : "");
    box.innerHTML = `<div class="metrics">${fact("Fund", j.fund_name)}${fact("Issuer", j.issuer)}${fact("Sector / theme", j.sector_or_theme)}${fact("Expense ratio", j.expense_ratio)}${fact("Market cap / total assets", j.total_assets_or_market_cap)}${fact("Holdings", j.number_of_holdings)}${fact("Index tracked", j.index_tracked)}</div>
      ${j.objective ? `<p class="lede">${esc(txt(j.objective))}</p>` : ""}
      ${holdings.length ? `<h4>5 largest holdings</h4><div class="chart-box">${window.MM.hbarChart(holdings, { label: "Top holdings by weight" })}</div>` : ""}
      <div class="qual-grid">
        <div class="qual-sec"><h4>Reasons to invest <span class="count ${reasons.length >= 10 ? "ok" : ""}">${reasons.length}</span></h4>${list(reasons, true)}</div>
        <div class="qual-sec"><h4>Risk factors <span class="count ${risks.length >= 10 ? "ok" : ""}">${risks.length}</span></h4>${list(risks, true)}</div>
        <div class="qual-sec"><h4>International outlook</h4><p>${esc(txt(j.international_outlook))}</p></div>
        <div class="qual-sec"><h4>Photo and video ideas</h4>${list(j.photo_and_video_ideas)}<h4 style="margin-top:14px">Similar funds</h4>${list(j.similar_funds)}</div>
      </div>
      <p class="tiny muted"><b>Sources cited by the AI:</b> ${esc(arr(j.sources).join("; ") || "none listed")}.</p>${linksHtml(ai.v.links, ai.v.limited)}
      <p class="tiny muted">Confirm holdings, market cap, expense ratio and returns on the fund company's own website before they go on a slide.</p>`;
  }

  function loadPptx() {
    if (window.PptxGenJS) return Promise.resolve();
    return new Promise((res, rej) => {
      const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js";
      s.onload = res; s.onerror = () => rej(new Error("Could not load the slide maker. Check your connection.")); document.head.appendChild(s);
    });
  }
  $("pptxBtn").onclick = async () => {
    const D = etfData; if (!D) { toast("Run an ETF first."); return; }
    const btn = $("pptxBtn"); btn.disabled = true; btn.textContent = "Building slides…";
    try {
      await loadPptx();
      const j = D.profile || {}, P = new window.PptxGenJS();
      P.layout = "LAYOUT_WIDE"; // 13.33 x 7.5 in
      const INK = "0B0F45", BLUE = "1C28D9", GOLD = "FFBF1F", GREY = "6B7091", LINE = "D9DCEE", PAPER = "F6F7FC", GREEN = "00855A", RED = "D6341F";
      const HEAD = "Georgia", BODY = "Calibri";
      const get = (k) => { const v = txt(j[k]); return v && v !== "null" ? v : ""; };
      const reasons = arr(j.reasons_to_invest), risks = arr(j.risk_factors);
      const fundName = get("fund_name") || D.t;
      const REWRITE = "Rewrite this in your own words and name your source. ";
      const pctS = (v, d) => (isFinite(v) ? (v > 0 ? "+" : "") + v.toFixed(d == null ? 1 : d) + "%" : "n/a");
      const slide = (title, n, sub) => {
        const s = P.addSlide(); s.background = { color: "FFFFFF" };
        s.addShape(P.ShapeType.rect, { x: 0, y: 0, w: 0.28, h: 7.5, fill: { color: BLUE }, line: { color: BLUE, width: 0 } });
        s.addText(title, { x: 0.8, y: 0.45, w: 11.7, h: 0.8, fontSize: 34, bold: true, color: INK, fontFace: HEAD, margin: 0, valign: "middle" });
        s.addShape(P.ShapeType.rect, { x: 0.8, y: 1.3, w: 0.9, h: 0.07, fill: { color: GOLD }, line: { color: GOLD, width: 0 } });
        if (sub) s.addText(sub, { x: 0.8, y: 1.45, w: 11.7, h: 0.4, fontSize: 14, color: GREY, fontFace: BODY, margin: 0 });
        s.addText(D.t + "  \u2022  Sector ETF project", { x: 0.8, y: 7.0, w: 6, h: 0.3, fontSize: 10, color: GREY, fontFace: BODY, margin: 0 });
        s.addText(String(n), { x: 11.9, y: 7.0, w: 0.7, h: 0.3, fontSize: 10, color: GREY, align: "right", fontFace: BODY, margin: 0 });
        return s;
      };
      const photo = (s, label, o) => {
        const x = (o && o.x) || 9.0, y = (o && o.y) || 1.9, w = (o && o.w) || 3.8, h = (o && o.h) || 4.7;
        s.addShape(P.ShapeType.rect, { x, y, w, h, fill: { color: PAPER }, line: { color: LINE, width: 1 } });
        s.addText([{ text: "Your photo or video", options: { bold: true, fontSize: 14, color: INK, breakLine: true } }, { text: label, options: { fontSize: 12, color: GREY } }], { x, y, w, h, align: "center", valign: "middle", fontFace: BODY, margin: 12 });
      };
      const stat = (s, x, y, w, big, label, color) => {
        s.addShape(P.ShapeType.rect, { x, y, w, h: 1.5, fill: { color: PAPER }, line: { color: PAPER, width: 0 } });
        s.addShape(P.ShapeType.rect, { x, y, w: 0.07, h: 1.5, fill: { color: color || BLUE }, line: { color: color || BLUE, width: 0 } });
        s.addText(big, { x: x + 0.3, y: y + 0.12, w: w - 0.4, h: 0.85, fontSize: 38, bold: true, color: color || BLUE, fontFace: HEAD, margin: 0, valign: "middle" });
        s.addText(label, { x: x + 0.3, y: y + 0.95, w: w - 0.4, h: 0.45, fontSize: 13, color: GREY, fontFace: BODY, margin: 0, valign: "top" });
      };
      const numbered = (s, items, start, o) => {
        const x = 0.8, y0 = 1.85, rowH = 0.98, w = (o && o.w) || 7.7;
        const rows = items.length ? items : ["Add your points here."];
        rows.slice(0, 5).forEach((t, i) => {
          const y = y0 + i * rowH;
          s.addText(String(start + i), { x, y, w: 0.7, h: rowH - 0.12, fontSize: 30, bold: true, color: i % 2 ? BLUE : GOLD, fontFace: HEAD, margin: 0, valign: "middle" });
          s.addText(t, { x: x + 0.85, y, w: w - 0.85, h: rowH - 0.12, fontSize: t.length > 150 ? 12 : t.length > 95 ? 14 : 16, color: INK, fontFace: BODY, margin: 0, valign: "middle", fit: "shrink" });
          if (i < rows.length - 1 && i < 4) s.addShape(P.ShapeType.line, { x, y: y + rowH - 0.06, w, h: 0, line: { color: LINE, width: 0.75 } });
        });
      };

      // 1. Title
      let s = P.addSlide(); s.background = { color: INK };
      s.addShape(P.ShapeType.rect, { x: 8.4, y: 0, w: 4.93, h: 7.5, fill: { color: BLUE }, line: { color: BLUE, width: 0 } });
      s.addText(D.t, { x: 8.4, y: 2.2, w: 4.93, h: 1.9, fontSize: 80, bold: true, color: GOLD, align: "center", valign: "middle", fontFace: HEAD, margin: 0, fit: "shrink" });
      s.addText(get("sector_or_theme") || "Exchange-traded fund", { x: 8.4, y: 4.1, w: 4.93, h: 0.5, fontSize: 18, color: "FFFFFF", align: "center", fontFace: BODY, margin: 0 });
      s.addShape(P.ShapeType.rect, { x: 0.8, y: 2.0, w: 0.9, h: 0.08, fill: { color: GOLD }, line: { color: GOLD, width: 0 } });
      s.addText(fundName, { x: 0.8, y: 2.25, w: 7.2, h: 2.2, fontSize: 44, bold: true, color: "FFFFFF", fontFace: HEAD, margin: 0, valign: "top", fit: "shrink" });
      s.addText(get("issuer") ? "Issued by " + get("issuer") : "", { x: 0.8, y: 4.55, w: 7.2, h: 0.5, fontSize: 18, color: "C9CDEB", fontFace: BODY, margin: 0 });
      s.addText("Your name  \u2022  Principles of Investing  \u2022  Add the date", { x: 0.8, y: 6.5, w: 7.2, h: 0.4, fontSize: 13, color: "C9CDEB", fontFace: BODY, margin: 0 });
      s.addNotes("Slide 1. Add your name, the date and one photo that fits this sector.");

      // 2. What it is
      s = slide("What " + D.t + " is", 2, get("sector_or_theme") ? get("sector_or_theme") + " fund" : "");
      s.addText(get("objective") || "Describe what the fund invests in and what it tries to do.", { x: 0.8, y: 1.95, w: 7.7, h: 2.0, fontSize: 20, color: INK, fontFace: BODY, margin: 0, valign: "top", fit: "shrink" });
      [["Expense ratio", get("expense_ratio")], ["Holdings", get("number_of_holdings")], ["Index tracked", get("index_tracked")]].forEach(([l, v], i) => {
        const x = 0.8 + i * 2.6;
        s.addShape(P.ShapeType.rect, { x, y: 4.5, w: 2.45, h: 1.7, fill: { color: PAPER }, line: { color: PAPER, width: 0 } });
        s.addText(v || "Add", { x: x + 0.2, y: 4.6, w: 2.1, h: 0.95, fontSize: v && v.length > 12 ? 15 : 28, bold: true, color: BLUE, fontFace: HEAD, margin: 0, valign: "middle", fit: "shrink" });
        s.addText(l, { x: x + 0.2, y: 5.55, w: 2.1, h: 0.5, fontSize: 13, color: GREY, fontFace: BODY, margin: 0 });
      });
      photo(s, "key product or service"); s.addNotes(REWRITE + "Confirm the expense ratio on the issuer's page.");

      // 3. Size and holdings
      s = slide("Size and 5 largest holdings", 3, "Weights change often. Copy them from the fund company's page.");
      const hold = (Array.isArray(j.top_holdings) ? j.top_holdings : []).map((h) => ({ n: txt(h.name || h.ticker), w: Number(h.weight_pct) })).filter((h) => h.n && isFinite(h.w) && h.w > 0).slice(0, 5);
      if (hold.length) s.addChart(P.charts.BAR, [{ name: "Weight (%)", labels: hold.map((h) => h.n).reverse(), values: hold.map((h) => h.w).reverse() }], { x: 0.7, y: 1.95, w: 7.9, h: 4.8, barDir: "bar", chartColors: [BLUE], showValue: true, dataLabelFormatCode: "0.0\"%\"", dataLabelFontSize: 13, dataLabelColor: INK, catAxisLabelFontSize: 13, catAxisLabelColor: INK, valAxisHidden: true, valGridLine: { style: "none" }, catGridLine: { style: "none" }, barGapWidthPct: 45, showLegend: false });
      else s.addText("Add the 5 largest holdings and their weights.", { x: 0.8, y: 2.2, w: 7.5, h: 1, fontSize: 18, color: GREY, fontFace: BODY, margin: 0 });
      stat(s, 9.0, 1.95, 3.8, get("total_assets_or_market_cap") || "Add", "Market cap / total assets", BLUE);
      photo(s, "key clients or operations", { x: 9.0, y: 3.7, w: 3.8, h: 3.0});
      s.addNotes("Check the holdings against the issuer's website. Weights change.");

      // 4. Returns
      s = slide("10-year average annual return", 4, D.span);
      stat(s, 0.8, 1.95, 3.75, pctS(D.cagr), "Average annual return, per year" + (D.bd && isFinite(D.bCagr) ? " (" + D.b + ": " + pctS(D.bCagr) + ")" : ""), BLUE);
      stat(s, 4.8, 1.95, 3.75, "$" + Math.round(10000 * (1 + D.total / 100)).toLocaleString(), "Growth of $10,000 over the period", GREEN);
      stat(s, 8.8, 1.95, 3.75, isFinite(D.mdd) ? D.mdd.toFixed(0) + "%" : "n/a", "Worst drop from peak to trough", RED);
      if (D.cal.length) s.addChart(P.charts.BAR, [{ name: "Return (%)", labels: D.cal.map((x) => String(x.year)), values: D.cal.map((x) => Math.round(x.ret * 10) / 10) }], { x: 0.7, y: 3.6, w: 8.3, h: 3.3, barDir: "col", chartColors: [BLUE], invertedColors: [RED], showValue: false, catAxisLabelFontSize: 11, valAxisLabelFontSize: 11, valAxisLabelFormatCode: "0\"%\"", valGridLine: { color: LINE, size: 0.5 }, catGridLine: { style: "none" }, showLegend: false, showTitle: true, title: "Return by calendar year", titleFontSize: 13, titleColor: GREY });
      s.addText([
        { text: "Best year", options: { fontSize: 13, color: GREY, breakLine: true } },
        { text: D.best ? D.best.year + ":  " + pctS(D.best.ret, 0) : "n/a", options: { fontSize: 22, bold: true, color: GREEN, fontFace: HEAD, breakLine: true } },
        { text: " ", options: { fontSize: 10, breakLine: true } },
        { text: "Worst year", options: { fontSize: 13, color: GREY, breakLine: true } },
        { text: D.worst ? D.worst.year + ":  " + pctS(D.worst.ret, 0) : "n/a", options: { fontSize: 22, bold: true, color: RED, fontFace: HEAD } },
      ], { x: 9.4, y: 3.8, w: 3.4, h: 2.4, fontFace: BODY, margin: 0, valign: "top" });
      s.addNotes("Calculated by MarketMind from Yahoo Finance dividend-adjusted prices. Past performance does not predict future results.");

      // 5-8. Reasons and risks
      [["Reasons to invest, 1 to 5", reasons, 0, 5, "operations or key managers"], ["Reasons to invest, 6 to 10", reasons, 5, 10, "key managers or clients"], ["Risk factors, 1 to 5", risks, 0, 5, "a risk in action"], ["Risk factors, 6 to 10", risks, 5, 10, "a risk in action"]].forEach(([title, items, f, t2, ph], k) => {
        s = slide(title, 5 + k);
        numbered(s, items.slice(f, t2), f + 1); photo(s, ph, { x: 9.0, y: 1.85, w: 3.8, h: 4.8 });
        s.addNotes(REWRITE + "Add the source of each point next to it.");
      });

      // 9. International outlook
      s = slide("International outlook", 9, "Global demand, trade, geopolitics and foreign exposure");
      s.addText(get("international_outlook") || "Write how global demand, trade and geopolitics affect this fund.", { x: 0.8, y: 1.95, w: 7.7, h: 4.7, fontSize: 18, color: INK, fontFace: BODY, margin: 0, valign: "top", fit: "shrink", paraSpaceAfter: 8 });
      photo(s, "global map, port, factory or video clip", { x: 9.0, y: 1.95, w: 3.8, h: 4.7 });
      s.addNotes(REWRITE + "Cover global demand, trade, geopolitics and foreign exposure.");

      // 10. Conclusion
      s = slide("Conclusion and sources", 10);
      s.addShape(P.ShapeType.rect, { x: 0.8, y: 1.95, w: 6.4, h: 4.7, fill: { color: PAPER }, line: { color: PAPER, width: 0 } });
      s.addText([{ text: "Your conclusion", options: { bold: true, fontSize: 18, color: INK, fontFace: HEAD, breakLine: true } }, { text: "Write 3 or 4 sentences in your own words: would you invest in " + D.t + " today, and why?", options: { fontSize: 15, color: GREY } }], { x: 1.1, y: 2.2, w: 5.8, h: 4.2, fontFace: BODY, margin: 0, valign: "top", paraSpaceAfter: 8 });
      const srcs = arr(j.sources).concat((D.links || []).map((l) => l.title || l.uri)).slice(0, 9);
      s.addText([{ text: "Sources", options: { bold: true, fontSize: 18, color: INK, fontFace: HEAD, breakLine: true } }].concat((srcs.length ? srcs : ["Add every source you used."]).map((x) => ({ text: x, options: { bullet: true, fontSize: 13, color: INK, breakLine: true } }))), { x: 7.7, y: 2.2, w: 5.0, h: 4.4, fontFace: BODY, margin: 0, valign: "top", paraSpaceAfter: 4, fit: "shrink" });
      s.addNotes("Check that at least 10 photos or videos appear across the deck and that the work is your own.");

      await P.writeFile({ fileName: "MarketMind " + D.t + " starter slides.pptx" });
      toast("Downloaded. Add your photos and rewrite every point in your own words.");
    } catch (e) { toast(e.message || "Could not build the slides."); }
    finally { btn.disabled = false; btn.textContent = "Download starter slides (.pptx)"; }
  };

  /* ---------------- class coach ---------------- */
  $("coachBtn").onclick = async () => {
    const text = $("coachText").value.trim(), tk = $("coachTicker").value.trim().toUpperCase();
    if (text.length < 15) { toast("Paste the assignment text first."); return; }
    $("coachBtn").disabled = true; $("coachOut").innerHTML = '<div class="empty-state">Reading the assignment…</div>';
    try {
      const d = await aiResearch(tk, text, "assignment"), j = d.json;
      if (!j) { $("coachOut").innerHTML = `<pre class="output">${esc(d.text)}</pre>`; return; }
      const where = (Array.isArray(j.where_to_find_data) ? j.where_to_find_data : []).map((x) => `<li><b>${esc(txt(x.item))}:</b> ${esc(txt(x.where))}</li>`).join("");
      $("coachOut").innerHTML = `<h4>What is being asked</h4><p>${esc(txt(j.what_is_being_asked))}</p><h4>Key concepts</h4>${list(j.key_concepts)}<h4>Where to find the data</h4><ul class="biglist">${where}</ul><h4>Searches to try</h4>${list(j.search_queries_to_try)}<h4>Turning findings into reasons</h4><p>${esc(txt(j.how_to_turn_findings_into_reasons))}</p><h4>Common mistakes</h4>${list(j.common_mistakes)}<h4>Checklist</h4>${list(j.checklist)}`;
    } catch (e) { $("coachOut").innerHTML = `<div class="empty-state">Coach unavailable: ${esc(e.message)}</div>`; }
    finally { $("coachBtn").disabled = false; }
  };

  /* ---------------- research assistant (free-form questions) ---------------- */
  function builtInResearch(t, question) {
    const s = stocks.find((x) => x.ticker === t), name = (s && s.name) || t, sector = (s && s.sector) || "Unknown";
    return `BUILT-IN EDUCATIONAL TEMPLATE • NOT LIVE AI\n\nCompany: ${name} (${t})\nSector: ${sector}\nResearch question: ${question}\n\nBUSINESS OVERVIEW\nFind what the company sells, who its customers are, where it operates, and which products drive revenue (latest annual report).\n\nGROWTH DRIVERS TO INVESTIGATE\n• New products, services, or markets\n• Customer growth and spending\n• Margin improvement\n• Industry trends\n\nKEY RISKS TO INVESTIGATE\n${(riskMap[sector] || genericRisks).join("\n")}\n\nVALUATION CHECK\nCompare P/E, revenue growth, free cash flow and debt with competitors.\n\nNEXT STEPS\n1. Read the latest 10-K.\n2. Read the latest earnings release and guidance.\n3. Compare two competitors.\n4. Write down what could make your thesis wrong.`;
  }
  $("runResearch").onclick = async () => {
    const t = $("researchTicker").value.trim().toUpperCase(), qn = $("researchQuestion").value.trim(), out = $("researchOutput");
    if (!TICKER_RE.test(t)) { out.textContent = "Enter a valid ticker first."; return; }
    $("runResearch").disabled = true; $("runResearch").textContent = "Researching…";
    out.textContent = "GOAL → " + qn + "\n\nTHINK → Choosing live web research.\n\nACT → Running research…";
    try {
      const d = await aiResearch(t, qn, "ask");
      out.textContent = "GOAL → " + qn + "\n\nTHINK → Gemini searched the web and drafted a report.\n\nACT → Research request completed.\n\nOBSERVE → Verify all claims with company filings and reliable sources.\n\n" + d.text;
      out.insertAdjacentHTML("beforeend", linksHtml(d.links, d.limited));
    } catch (e) { out.textContent = "AI research unavailable: " + e.message + "\n\nFallback analysis:\n" + builtInResearch(t, qn); }
    finally { $("runResearch").disabled = false; $("runResearch").textContent = "Run research"; }
  };

  /* ---------------- compare ---------------- */
  $("compareBtn").onclick = async () => {
    const ts = [...new Set([$("compareA").value, $("compareB").value, $("compareC").value].map((x) => x.trim().toUpperCase()).filter(Boolean))].slice(0, 3);
    const out = $("compareOutput");
    if (ts.length < 2 || ts.some((t) => !TICKER_RE.test(t))) { out.textContent = "Enter at least two valid tickers."; return; }
    out.textContent = "Loading comparison…"; $("compareBtn").disabled = true;
    const res = await Promise.all(ts.map(async (t) => {
      const [qt, m, ch] = await Promise.allSettled([getQuote(t), api("/metrics" + q(t)), getChart(t, "1y")]);
      return { t, q: qt.status === "fulfilled" ? qt.value : null, m: m.status === "fulfilled" ? (m.value && m.value.metric) || {} : {}, ch: ch.status === "fulfilled" ? ch.value : null };
    }));
    $("compareBtn").disabled = false;
    if (res.every((r) => !r.q && !r.ch)) { out.textContent = "Couldn't load data. Check the tickers and try again."; return; }
    const rows = [
      ["Price", (r) => (r.q ? usd(r.q.price) : "—")], ["Day change", (r) => (r.q ? pct(r.q.percent, 2) : "—")],
      ["Market cap", (r) => capFromMillions(pick(r.m, ["marketCapitalization"]))], ["P/E (TTM)", (r) => { const v = pick(r.m, ["peTTM", "peBasicExclExtraTTM"]); return ok(v) ? v.toFixed(1) : "—"; }],
      ["Price / sales", (r) => { const v = pick(r.m, ["psTTM"]); return ok(v) ? v.toFixed(1) : "—"; }], ["Revenue growth (1Y)", (r) => pct(pick(r.m, ["revenueGrowthTTMYoy"]))],
      ["Gross margin", (r) => pctPlain(pick(r.m, ["grossMarginTTM"]))], ["Net margin", (r) => pctPlain(pick(r.m, ["netProfitMarginTTM"]))], ["Return on equity", (r) => pctPlain(pick(r.m, ["roeTTM"]))],
      ["Debt / equity", (r) => { const v = pick(r.m, ["totalDebt/totalEquityQuarterly"]); return ok(v) ? v.toFixed(2) : "—"; }], ["Beta", (r) => { const v = pick(r.m, ["beta"]); return ok(v) ? v.toFixed(2) : "—"; }],
      ["Dividend yield", (r) => pctPlain(pick(r.m, ["dividendYieldIndicatedAnnual"]), 2)],
    ];
    const series = res.filter((r) => r.ch).map((r) => ({ name: r.t, t: r.ch.t, v: window.MM.rebase(r.ch.c, 100) }));
    out.innerHTML = `<div class="tablewrap"><table class="data"><thead><tr><th>Metric</th>${res.map((r) => `<th>${esc(r.t)}</th>`).join("")}</tr></thead><tbody>${rows.map(([l, f]) => `<tr><th scope="row">${esc(l)}</th>${res.map((r) => `<td>${esc(f(r))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>${series.length ? `<h4>One-year price, rebased to 100</h4>${legend(series)}<div class="chart-box" id="cmpChart"></div>` : ""}<p class="tiny muted">A cheaper-looking number is not automatically a better stock. Ask why the numbers differ, then compare business quality, growth and risks.</p>`;
    if (series.length) drawLine($("cmpChart"), series, { label: "One-year price comparison, rebased to 100", fmtY: (v) => num(v, 0) }, (v) => num(v, 1));
  };

  /* ---------------- calculator + risks ---------------- */
  $("calcBtn").onclick = () => {
    const a = Number($("investment").value), p = Number($("returnPct").value);
    if (!Number.isFinite(a) || !Number.isFinite(p) || a < 0) { $("calcOutput").textContent = "Enter a valid investment amount and return."; return; }
    const gain = (a * p) / 100;
    $("calcOutput").textContent = `Starting amount: $${a.toFixed(2)}\nEstimated gain/loss: ${gain < 0 ? "-" : ""}$${Math.abs(gain).toFixed(2)}\nEnding value: $${(a + gain).toFixed(2)}\n\nThis is a hypothetical calculation. It excludes taxes, fees, and inflation.`;
  };
  const genericRisks = ["Competition and execution risk.", "Economic and market risk.", "Regulatory changes.", "Cost pressures.", "Valuation risk."];
  const riskMap = {
    Technology: ["Rapid innovation can make products obsolete.", "High expectations can create expensive valuations.", "Cybersecurity and data privacy incidents.", "Antitrust and other regulation.", "Intense competition and talent costs."],
    Semiconductors: ["Chip demand is cyclical (boom and bust inventory cycles).", "Export controls and trade restrictions.", "Heavy reliance on a few manufacturers, mainly in Taiwan.", "Customer concentration among a few large buyers.", "Very high research and factory spending."],
    Software: ["Subscription growth can slow as markets mature.", "Rich valuations leave little room for misses.", "AI tools may change how software is built and sold.", "Security breaches damage trust.", "Customers cut software budgets in downturns."],
    Communication: ["Advertising demand can weaken during downturns.", "Content and infrastructure costs can rise.", "Subscriber growth may slow.", "Privacy and platform regulation.", "Competition for user attention."],
    Consumer: ["Consumers may cut spending.", "Input, shipping, and labor costs can rise.", "Retail competition pressures margins.", "Supply-chain disruption.", "Changing consumer preferences."],
    Finance: ["Loan defaults can rise in recessions.", "Interest-rate changes affect margins and asset values.", "Regulatory and capital requirements.", "Market and liquidity risk.", "Cybersecurity and fraud."],
    Healthcare: ["Clinical trials and product approvals can fail.", "Patent expirations invite generic competition.", "Government pricing rules.", "Litigation and product safety.", "Research and development costs."],
    Industrial: ["Economic slowdowns reduce orders.", "Commodity and labor costs can rise.", "Supply-chain and project delays.", "Cyclical demand.", "Foreign exchange and geopolitical risks."],
    Energy: ["Oil and gas prices are volatile.", "Geopolitical events disrupt supply.", "Environmental rules and transition risks.", "Large capital spending requirements.", "Demand can change with the economy."],
    Automotive: ["Vehicle demand is cyclical.", "Price competition can reduce margins.", "Battery and materials costs fluctuate.", "Recalls, safety, and quality issues.", "Factory execution and technology risk."],
    Gaming: ["A major game release can be delayed.", "Development budgets can overrun.", "A title may underperform expectations.", "Players may shift to competing games.", "Revenue can be concentrated in a few releases."],
  };
  $("riskSector").innerHTML = Object.keys(riskMap).map((s) => `<option>${esc(s)}</option>`).join("");
  $("riskBtn").onclick = () => {
    const s = $("riskSector").value, a = riskMap[s] || genericRisks;
    $("riskOutput").textContent = s.toUpperCase() + " RISK CHECKLIST\n" + a.map((x, i) => i + 1 + ". " + x).join("\n") + "\n\nResearch which risks matter most to the specific company.";
  };

  /* ---------------- accounts: optional sign-in keeps the notebook, checklist and saved stocks ---------------- */
  const base = () => API_URL.replace(/\/+$/, "");
  const localData = () => ({ notebook: store.get("mm_notebook", ""), rubric: store.get("mm_rubric", {}), saved: [...saved] });
  function mergeData(a, b) {
    // keep everything from both sides: notebook lines, ticked items and saved stocks
    const lines = (b.notebook || "").split("\n").map((l) => l.trimEnd());
    const have = new Set(lines.map((l) => l.trim()).filter(Boolean));
    (a.notebook || "").split("\n").forEach((l) => { if (l.trim() && !have.has(l.trim())) { lines.push(l.trimEnd()); have.add(l.trim()); } });
    const rubric = { ...(b.rubric || {}) };
    Object.entries(a.rubric || {}).forEach(([k, v]) => { rubric[k] = !!(rubric[k] || v); });
    return { notebook: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() ? lines.join("\n").replace(/\s+$/, "") + "\n" : "", rubric, saved: [...new Set([...(b.saved || []), ...(a.saved || [])])] };
  }
  function applyData(d) {
    acct.pausing = true;
    nb.value = d.notebook || ""; updateNoteCount();
    store.set("mm_rubric", d.rubric || {}); renderRubric();
    saved.clear(); (d.saved || []).forEach((t) => saved.add(t)); store.set("mm_saved", [...saved]);
    fillSectorFilter(); renderStocks();
    acct.pausing = false;
  }
  function setStatus(t) { const el = $("acctStatus"); if (el) el.textContent = t; }
  function scheduleSync() {
    if (!acct.token || acct.pausing) return;
    setStatus("Saving…"); clearTimeout(acct.timer); acct.timer = setTimeout(pushData, 1500);
  }
  function expired() {
    acct.token = ""; acct.user = ""; store.del("mm_token"); store.del("mm_user"); showAccount(); toast("Your session ended. Sign in again to keep saving.");
  }
  async function pushData() {
    if (!acct.token) return true;
    clearTimeout(acct.timer);
    try {
      const r = await fetch(base() + "/me/data", { method: "PUT", headers: { "Content-Type": "application/json", Authorization: "Bearer " + acct.token }, body: JSON.stringify({ data: localData() }) });
      if (r.status === 401) { expired(); return false; }
      if (!r.ok) throw Error("save failed");
      setStatus("Saved to your account"); return true;
    } catch (e) { setStatus("Could not save. Trying again soon."); acct.timer = setTimeout(pushData, 15000); return false; }
  }
  async function pullData() {
    const r = await fetch(base() + "/me/data", { headers: { Authorization: "Bearer " + acct.token }, cache: "no-store" });
    if (r.status === 401) { expired(); return false; }
    if (!r.ok) throw Error("load failed");
    const j = await r.json();
    applyData(mergeData(localData(), j.data || {}));
    return pushData();
  }
  function showAccount() {
    const on = !!acct.token;
    $("acctBtn").textContent = on ? acct.user : "Sign in";
    $("acctBtn").classList.toggle("on", on);
    $("acctInForm").hidden = on; $("acctIn").hidden = !on;
    $("acctName").textContent = acct.user;
  }
  let mode = "login";
  function setMode(m) {
    mode = m; const su = m === "signup";
    document.querySelectorAll("#acctMode button").forEach((b) => { const on = b.dataset.m === m; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
    $("acctPass2").hidden = $("acctPass2Label").hidden = $("acctNote").hidden = !su;
    $("acctPass").autocomplete = su ? "new-password" : "current-password";
    $("acctSubmit").textContent = su ? "Create account" : "Sign in";
    $("acctTitle").textContent = su ? "Create your account" : "Save your work";
    $("acctErr").textContent = "";
  }
  const dlg = $("acctDlg");
  $("acctBtn").onclick = () => { showAccount(); setMode("login"); if (!dlg.open) dlg.showModal(); (acct.token ? $("acctOut") : $("acctUser")).focus(); };
  $("acctClose").onclick = () => dlg.close();
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  $("acctMode").addEventListener("click", (e) => { const b = e.target.closest("[data-m]"); if (b) setMode(b.dataset.m); });
  $("acctFormEl").addEventListener("submit", async (e) => {
    e.preventDefault();
    const username = $("acctUser").value.trim().toLowerCase(), password = $("acctPass").value, err = $("acctErr");
    err.textContent = "";
    if (!/^[a-z0-9_]{3,24}$/.test(username)) { err.textContent = "Username must be 3 to 24 letters, numbers or underscores."; return; }
    if (password.length < 8) { err.textContent = "Password must be at least 8 characters."; return; }
    if (mode === "signup" && password !== $("acctPass2").value) { err.textContent = "The two passwords do not match."; return; }
    $("acctSubmit").disabled = true;
    try {
      const r = await fetch(base() + "/auth/" + mode, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(j.error || "Something went wrong (" + r.status + "). Try again.");
      acct.token = j.token; acct.user = j.username; store.set("mm_token", j.token); store.set("mm_user", j.username);
      $("acctPass").value = $("acctPass2").value = "";
      showAccount(); setStatus("Loading your notebook…");
      await pullData();
      toast(mode === "signup" ? "Account created. Your notebook now saves automatically." : "Signed in. Your notebook is loaded.");
      dlg.close();
    } catch (x) { err.textContent = x.message === "Failed to fetch" ? "Could not reach the server. Check your connection." : x.message; }
    finally { $("acctSubmit").disabled = false; }
  });
  function clearLocal() {
    ["mm_token", "mm_user", "mm_notebook", "mm_rubric", "mm_saved"].forEach(store.del);
    acct.token = ""; acct.user = "";
    applyData({});
    showAccount();
  }
  $("acctOut").onclick = async () => {
    $("acctOut").disabled = true;
    const saved_ok = await pushData(); // never lose unsaved work
    if (saved_ok === false && acct.token) { $("acctOut").disabled = false; setStatus("Could not save your latest changes, so you are still signed in. Try again."); return; }
    try { await fetch(base() + "/auth/logout", { method: "POST", headers: { Authorization: "Bearer " + acct.token } }); } catch (e) {}
    clearLocal(); $("acctOut").disabled = false; dlg.close(); toast("Signed out. Your notebook was removed from this computer.");
  };
  $("acctDelBtn").onclick = async () => {
    const err = $("acctDelErr"); err.textContent = "";
    if (!$("acctDelPass").value) { err.textContent = "Enter your password to confirm."; return; }
    $("acctDelBtn").disabled = true;
    try {
      const r = await fetch(base() + "/auth/delete", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + acct.token }, body: JSON.stringify({ password: $("acctDelPass").value }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(j.error || "Could not delete the account.");
      $("acctDelPass").value = ""; clearLocal(); dlg.close(); toast("Your account and notebook were deleted.");
    } catch (x) { err.textContent = x.message; }
    finally { $("acctDelBtn").disabled = false; }
  };
  showAccount();
  if (acct.token) pullData().catch(() => setStatus("Could not load your account. Working offline."));

  /* ---------------- start ---------------- */
  if (store.get("mm_view") === "tiles") $("viewSeg").querySelector('[data-v="tiles"]').click();
  fillSectorFilter();
  renderStocks();
  showView(location.hash.slice(1));
})();
