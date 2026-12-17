# MarketMind AI — GitHub Pages Edition

A free, static stock and ETF research site for a Principles of Investing class. Type any NASDAQ ticker and get the numbers next to the story.

## What's inside

- **Stock Analyzer** — live quote, market cap, price chart (1M to 10Y), valuation / growth / profitability / debt metrics, plain-language signals, peer comparison table with peer medians, analyst ratings, recent news, and an AI qualitative analysis (business model, edge, management, growth drivers, catalysts, risks, bull and bear case).
- **News & Catalysts** — company news or market headlines, tagged by catalyst type, plus a reasons notebook that counts completed reasons (lines with blanks left in don't count).
- **ETF Lab** — pick a sector, run any ETF: 10-year average annual return, growth of $10,000 vs. the S&P 500, calendar-year returns chart, best/worst year, drawdown, holdings chart, reasons, risks, international outlook, and a project checklist with a 10-slide outline.
- **Class Projects** — assignment templates and an AI research coach that explains a pasted assignment without writing it.
- **Research assistant, stock comparison (metrics table + chart), return calculator, sector risk checklist.**

## Files

- `index.html` — page structure
- `styles.css` — design and responsive layout
- `lib.js` — pure helper functions (stats, formatting, SVG charts, signals)
- `app.js` — page logic and data calls
- `scene.js` — 3D city, scroll story and tilt effects (uses three.js from jsDelivr)
- `worker.js` — the Cloudflare Worker (copy into Cloudflare; it does not run on GitHub Pages)

## Publish with GitHub Pages

1. Open the repository, then **Add file → Upload files**.
2. Upload `index.html`, `styles.css`, `lib.js`, `app.js`, `scene.js`, `worker.js`, `README.md` (the files themselves, not a ZIP). Replace the old ones.
3. **Commit changes**. **Settings → Pages**: Deploy from branch `main`, folder `/ (root)`.

## Update the Cloudflare Worker (required for the new features)

The new pages need routes the old Worker doesn't have (`/profile`, `/metrics`, `/news`, `/chart`, and more).

1. Cloudflare dashboard → **Workers & Pages** → your `marketmind-api` Worker → **Edit code**.
2. Replace everything with the contents of `worker.js`, then **Deploy**.
3. Under **Settings → Variables and Secrets**, make sure the secrets are named `FINNHUB_API_KEY` and `GEMINI_API_KEY` (`FINNHUB_KEY` and `GEMINI_KEY` also work). If yours have other names, change them in the `keys()` function at the top of `worker.js`.
4. If AI research fails, set `GEMINI_MODEL` near the top of `worker.js` to the same model name your old Worker used.
5. `ALLOWED_ORIGINS` in `worker.js` lists your GitHub Pages address. If your site's address differs, edit it there.

Never put API keys in this repository. The Worker rate-limits requests per visitor on a best-effort basis, but anyone who can reach the site can use your quota, so keep an eye on usage.

## Data accuracy

- Quotes, metrics, peers, analyst ratings and news come from Finnhub and may be delayed or limited on the free plan.
- Price history comes from Yahoo Finance's chart data through the Worker. It is an unofficial source and could change without notice. Returns use dividend-adjusted prices.
- The 10-year average annual return is calculated in the browser from that price history. It is annualized over the data period shown.
- AI output (qualitative analysis, ETF holdings, expense ratio, market cap, reasons and risks) uses Gemini with Google Search. It can be wrong or out of date. Students must confirm numbers on company filings or the fund company's own website.
- The built-in research template is a checklist, not live AI.

Educational use only. Not investment advice.

## Optional accounts (usernames and saved notebooks)

Students can make a username and password so their notebook, checklist and saved stocks follow them between devices. This needs a free Cloudflare D1 database for the Worker:

1. Cloudflare dashboard -> **Storage & databases -> D1 -> Create database** (any name, for example `marketmind-users`).
2. **Workers & Pages -> marketmind-api -> Settings -> Bindings -> Add -> D1 database**. Set the variable name to exactly `DB`, choose the database, and save.
3. Paste the latest `worker.js` into the Worker and deploy. The tables create themselves the first time someone signs up.

Passwords are stored as PBKDF2 hashes, never in plain text. There are no emails, so forgotten passwords cannot be reset. Signing out removes the notebook from that computer. Accounts can be deleted by the student from the sign-in window. Without the D1 binding the site still works and the sign-in window says accounts are not set up yet.
