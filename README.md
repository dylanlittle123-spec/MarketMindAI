# MarketMind AI — GitHub Pages Edition

A free, static stock research website. It includes:
- 20+ starter companies across multiple sectors
- Search and sector filters; add a ticker manually
- Finnhub stock quotes
- Google Gemini research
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

## API connection

Visitors don't need API keys. The site calls a Cloudflare Worker, which stores the Gemini and Finnhub keys as secrets. The Worker address is set in `API_URL` at the top of `app.js`.

Never commit API keys to this repository. The Worker limits requests per visitor on a best-effort basis, but anyone who can reach the site can use your quota, so keep an eye on usage.

## Data accuracy

- The prices shown on the company cards are illustrative sample values, not current market prices.
- Finnhub quote data may be delayed, limited, or unavailable depending on its plan and the ticker.
- Gemini output is AI-generated and may be inaccurate. Verify important claims against company filings and official investor-relations releases.
- The built-in research mode is a structured educational checklist, not live AI and not a substitute for primary-source research.

## Files

- `index.html` — page structure
- `styles.css` — design and responsive layout
- `app.js` — stock list, API connections, agent workflow, and tools

Educational use only. Not investment advice.
