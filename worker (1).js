// MarketMind AI - Cloudflare Worker (v2)
// Paste this into your existing Worker (Workers & Pages -> marketmind-api -> Edit code), then Deploy.
//
// Secrets this Worker expects (Settings -> Variables and Secrets):
//   FINNHUB_API_KEY  your Finnhub API key   (FINNHUB_KEY also works)
//   GEMINI_API_KEY   your Google Gemini API key   (GEMINI_KEY also works)
// If your secrets have other names, change the lines in keys() below.
//
// Routes (all GET unless noted):
//   /quote?symbol=AAPL          live quote (Finnhub)
//   /profile?symbol=AAPL        company profile: name, industry, exchange, market cap, logo, website
//   /metrics?symbol=AAPL        valuation / profitability / growth / balance-sheet metrics
//   /news?symbol=AAPL           company news, last 30 days
//   /market-news                general market headlines
//   /recs?symbol=AAPL           analyst recommendation trend
//   /peers?symbol=AAPL          peer tickers
//   /chart?symbol=AAPL&range=5y price history (Yahoo Finance chart data, no key needed)
//   POST /research              { ticker, question, mode: "stock" | "etf" | "assignment" | "ask" } -> Gemini

const ALLOWED_ORIGINS = [
  "https://dylanlittle123-spec.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
];

const RANGES = { "1mo": "1d", "6mo": "1d", "1y": "1d", "5y": "1wk", "10y": "1mo", "max": "1mo" };
const SYMBOL_RE = /^[A-Z0-9.\-]{1,10}$/;
const GEMINI_MODEL = "gemini-2.5-flash";

// Best-effort per-visitor limit (resets when the Worker instance restarts).
const hits = new Map();
const LIMIT_PER_MINUTE = 40;
const RESEARCH_LIMIT_PER_MINUTE = 6;

function keys(env) {
  return { finnhub: env.FINNHUB_API_KEY || env.FINNHUB_KEY, gemini: env.GEMINI_API_KEY || env.GEMINI_KEY };
}

function cors(request) {
  const origin = request.headers.get("Origin") || "";
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

function json(request, body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...cors(request), ...extra },
  });
}

function limited(request, bucket, max) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const key = bucket + ":" + ip + ":" + Math.floor(Date.now() / 60000);
  const n = (hits.get(key) || 0) + 1;
  hits.set(key, n);
  if (hits.size > 5000) hits.clear();
  return n > max;
}

async function finnhub(env, path, params) {
  const { finnhub } = keys(env);
  if (!finnhub) throw new Error("Finnhub key is not configured on the Worker.");
  const url = new URL("https://finnhub.io/api/v1" + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("token", finnhub);
  const r = await fetch(url.toString(), { cf: { cacheTtl: 60, cacheEverything: true } });
  if (r.status === 429) throw new Error("The data provider is rate limited. Try again in a minute.");
  if (!r.ok) throw new Error("Data provider error (" + r.status + ").");
  return r.json();
}

function isoDate(d) {
  return d.toISOString().slice(0, 10);
}

async function chart(symbol, range) {
  const interval = RANGES[range];
  const url =
    "https://query1.finance.yahoo.com/v8/finance/chart/" +
    encodeURIComponent(symbol) +
    "?range=" + range + "&interval=" + interval + "&events=div%2Csplit&includeAdjustedClose=true";
  const r = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; MarketMindAI/2.0)" },
    cf: { cacheTtl: 900, cacheEverything: true },
  });
  if (!r.ok) throw new Error("Price history is unavailable for " + symbol + ".");
  const data = await r.json();
  const res = data && data.chart && data.chart.result && data.chart.result[0];
  if (!res || !res.timestamp) throw new Error("No price history returned for " + symbol + ".");
  const quote = res.indicators.quote[0];
  const adj = res.indicators.adjclose && res.indicators.adjclose[0] && res.indicators.adjclose[0].adjclose;
  const closes = adj || quote.close;
  const t = [], c = [];
  res.timestamp.forEach((ts, i) => {
    if (closes[i] != null) { t.push(ts); c.push(Math.round(closes[i] * 100) / 100); }
  });
  return { symbol, range, currency: res.meta && res.meta.currency, adjusted: !!adj, t, c };
}

function stockPrompt(ticker, question) {
  return `You are a careful equity research analyst helping a high-school investing student. Research the NASDAQ-listed stock ${ticker} using current information from web search.

Student question: ${question || "Give me a full quantitative and qualitative analysis."}

Return ONLY valid JSON (no markdown fences, no commentary) with exactly these keys:
{
 "company": "full name",
 "one_liner": "what the company does in one sentence",
 "business_model": "2-3 sentences: who the customers are and how it makes money",
 "revenue_segments": ["segment - approx share of revenue", "..."],
 "competitive_advantages": ["...", "..."],
 "management": "CEO and key leaders, tenure, notable track record, 2-3 sentences",
 "growth_drivers": ["specific driver with a number or date where possible", "..."],
 "catalysts_next_12_months": ["dated event or milestone", "..."],
 "risks": ["specific risk, not generic", "..."],
 "recent_developments": ["headline-level development with approximate date", "..."],
 "bull_case": "3-4 sentences",
 "bear_case": "3-4 sentences",
 "valuation_take": "2-3 sentences comparing valuation to peers and growth; say if data is uncertain",
 "questions_to_research_next": ["...", "..."],
 "sources": ["publisher or site name and what it supported", "..."]
}
Rules: use real, current figures with units and the period they cover. Provide at least 6 growth drivers and 6 risks when the facts support it. If you are not sure of a number, say it is approximate or leave it out - never invent figures. Do not give a buy/sell recommendation.`;
}

function etfPrompt(ticker, question) {
  return `You are a careful fund research analyst helping a high-school investing student. Research the ETF ${ticker} using current information from web search (issuer fact sheet, fund pages).

Student question: ${question || "Give me a full ETF analysis."}

Return ONLY valid JSON (no markdown fences, no commentary) with exactly these keys:
{
 "fund_name": "full name",
 "issuer": "...",
 "sector_or_theme": "...",
 "objective": "1-2 sentences",
 "index_tracked": "...",
 "expense_ratio": "x.xx% (as of date if known)",
 "total_assets_or_market_cap": "figure with date",
 "number_of_holdings": "...",
 "top_holdings": [{"name":"...","ticker":"...","weight_pct": 0.0}],
 "avg_annual_return_10y": "figure with the period end date, or null if unsure",
 "reasons_to_invest": ["quantitative or qualitative reason with a number where possible", "... at least 10 when the facts support it"],
 "risk_factors": ["specific risk", "... at least 10 when the facts support it"],
 "international_outlook": "3-5 sentences on global demand, trade, geopolitics or foreign exposure for this sector",
 "photo_and_video_ideas": ["what to show on a slide: operations, key managers, key clients, key products or services", "..."],
 "similar_funds": ["TICKER - issuer", "..."],
 "sources": ["publisher or site name and what it supported", "..."]
}
Rules: give exactly 5 top holdings. Use real, current figures. If you are not sure of a number, say it is approximate or use null - never invent figures. Tell the student to confirm holdings and returns on the issuer's own fund page.`;
}

function assignmentPrompt(ticker, question) {
  return `You are a research coach for a high-school investing class. The student is working on an assignment about ${ticker || "a company"}: ${question}

Do not write the finished assignment. Instead return ONLY valid JSON (no fences) with keys:
{
 "what_is_being_asked": "plain-language restatement",
 "key_concepts": ["...", "..."],
 "where_to_find_data": [{"item":"what to find","where":"specific site or filing"}],
 "search_queries_to_try": ["...", "..."],
 "how_to_turn_findings_into_reasons": "short method with one worked example about a DIFFERENT company",
 "common_mistakes": ["...", "..."],
 "checklist": ["...", "..."]
}`;
}

function askPrompt(ticker, question) {
  return `You are a careful equity research analyst helping a high-school investing student. Using current information from web search, answer this question about ${ticker || "the company"}:

${question}

Write a clear report of at most 600 words with short headed sections. Use real, current figures with units and dates. If you are unsure of a number, say it is approximate - never invent figures. End with a short "Verify these" list of primary sources to check (filings, earnings releases, investor relations page). Do not give a buy or sell recommendation.`;
}

function extractJson(text) {
  if (!text) return null;
  const cleaned = text.replace(/```json|```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(cleaned.slice(start, end + 1)); } catch (e) { return null; }
}

async function research(env, body) {
  const { gemini } = keys(env);
  if (!gemini) throw new Error("Gemini key is not configured on the Worker.");
  const ticker = String(body.ticker || "").trim().toUpperCase();
  const question = String(body.question || "").slice(0, 1000);
  const mode = ["etf", "assignment", "ask"].includes(body.mode) ? body.mode : "stock";
  if (mode !== "assignment" && !SYMBOL_RE.test(ticker)) throw new Error("Enter a valid ticker.");

  const prompt =
    mode === "etf" ? etfPrompt(ticker, question)
    : mode === "assignment" ? assignmentPrompt(ticker, question)
    : mode === "ask" ? askPrompt(ticker, question)
    : stockPrompt(ticker, question);

  const payload = {
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.3, maxOutputTokens: 4096 },
  };
  // Live web grounding for stock/ETF research so facts and news are current.
  if (mode !== "assignment") payload.tools = [{ google_search: {} }];

  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + GEMINI_MODEL + ":generateContent";
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": gemini },
    body: JSON.stringify(payload),
  });
  if (r.status === 429) throw new Error("The AI service is busy. Try again in a minute.");
  if (!r.ok) throw new Error("AI service error (" + r.status + ").");
  const data = await r.json();
  const cand = data.candidates && data.candidates[0];
  const text = cand && cand.content && cand.content.parts ? cand.content.parts.map((p) => p.text || "").join("") : "";
  if (!text) throw new Error("The AI returned an empty response.");

  const gm = cand.groundingMetadata || {};
  const links = (gm.groundingChunks || [])
    .map((c) => c.web && { title: c.web.title, uri: c.web.uri })
    .filter(Boolean)
    .slice(0, 12);

  return { text, json: extractJson(text), links, mode };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(request) });

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const symbol = (url.searchParams.get("symbol") || "").trim().toUpperCase();

    try {
      if (limited(request, "all", LIMIT_PER_MINUTE)) return json(request, { error: "Too many requests. Slow down for a minute." }, 429);

      if (request.method === "POST" && path === "/research") {
        if (limited(request, "ai", RESEARCH_LIMIT_PER_MINUTE)) return json(request, { error: "Too many research requests. Wait a minute." }, 429);
        let body;
        try { body = await request.json(); } catch (e) { return json(request, { error: "Invalid request." }, 400); }
        return json(request, await research(env, body));
      }

      if (request.method !== "GET") return json(request, { error: "Not found." }, 404);

      if (path === "/market-news") {
        const d = await finnhub(env, "/news", { category: "general" });
        return json(request, d.slice(0, 25).map((n) => ({ headline: n.headline, source: n.source, url: n.url, datetime: n.datetime, summary: n.summary, image: n.image })));
      }

      if (!SYMBOL_RE.test(symbol)) return json(request, { error: "Enter a valid ticker." }, 400);

      if (path === "/quote") return json(request, await finnhub(env, "/quote", { symbol }));
      if (path === "/profile") return json(request, await finnhub(env, "/stock/profile2", { symbol }));
      if (path === "/metrics") return json(request, await finnhub(env, "/stock/metric", { symbol, metric: "all" }));
      if (path === "/recs") return json(request, await finnhub(env, "/stock/recommendation", { symbol }));
      if (path === "/peers") return json(request, await finnhub(env, "/stock/peers", { symbol }));
      if (path === "/news") {
        const to = new Date(), from = new Date(Date.now() - 30 * 86400000);
        const d = await finnhub(env, "/company-news", { symbol, from: isoDate(from), to: isoDate(to) });
        return json(request, d.slice(0, 30).map((n) => ({ headline: n.headline, source: n.source, url: n.url, datetime: n.datetime, summary: n.summary, image: n.image })));
      }
      if (path === "/chart") {
        const range = url.searchParams.get("range") || "1y";
        if (!RANGES[range]) return json(request, { error: "Unsupported range." }, 400);
        return json(request, await chart(symbol, range));
      }

      return json(request, { error: "Not found." }, 404);
    } catch (e) {
      return json(request, { error: e.message || "Something went wrong." }, 502);
    }
  },
};
