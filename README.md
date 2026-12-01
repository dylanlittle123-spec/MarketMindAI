# MarketMind AI — GitHub Pages Edition

A free, static stock research website. It includes:
- 20+ starter companies across multiple sectors
- Search and sector filters; add a ticker manually
- Optional Finnhub quote API connection
- Optional Google Gemini research API connection
- Stock comparison tool
- Investment return calculator
- Sector-based risk checklist
- Goal → Think → Act → Observe agent workflow

## Publish it with GitHub Pages

1. Open your GitHub repository.
2. Click **Add file → Upload files**.
3. Upload `index.html`, `styles.css`, `app.js`, and `README.md` (upload the files themselves, not the ZIP).
4. Click **Commit changes**.
5. Open **Settings → Pages**.
6. Under **Build and deployment**, choose **Deploy from a branch**.
7. Choose branch `main` and folder `/ (root)`, then save.
8. Wait a minute or two. GitHub will show your public website link in the Pages section.

## Connect the APIs

### Finnhub (quotes)
1. Create an account at https://finnhub.io/register and check its current free-plan limits and terms.
2. Copy your API token.
3. Open your published MarketMind website.
4. In API Connections, paste the token into Finnhub API key.
5. Click **Save in this browser**.
6. Use the stock comparison tool or add a ticker and load a quote.

### Google Gemini (AI research)
1. Visit https://aistudio.google.com/app/apikey.
2. Create an API key if your account is eligible.
3. Check the current free-tier availability, quotas, and terms.
4. Paste the key into Gemini API key on your MarketMind website.
5. Click **Save in this browser**.
6. Ask MarketMind to research a ticker.

## Important API-key security warning

This is a static GitHub Pages website, so API requests happen in the visitor's browser. Keys are saved only in that browser's local storage and are **not committed to GitHub**, but a key used by browser-side code is not truly secret from that browser's user. Do not use a paid key, a key with billing enabled, or a key that you cannot afford to expose. Restrict keys and set provider quotas where possible. For a public app with one protected API key shared by all visitors, you would need a backend or serverless function; GitHub Pages alone cannot run that backend.

## Data accuracy

- The prices shown before connecting Finnhub are illustrative sample values, not current market prices.
- Finnhub quote data may be delayed, limited, or unavailable depending on its plan and the ticker.
- Gemini output is AI-generated and may be inaccurate. Verify important claims against company filings and official investor-relations releases.
- The built-in research mode is a structured educational checklist, not live AI and not a substitute for primary-source research.

## Files

- `index.html` — page structure
- `styles.css` — design and responsive layout
- `app.js` — stock list, API connections, agent workflow, and tools

Educational use only. Not investment advice.
