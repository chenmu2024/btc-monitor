# MACD research monitor V1

- Independent read-only BTCUSDT USD-M perpetual panel. A/B/C copied from BTC-Trading-Playbook V6.1; A default, 4h standard 12/26/9 for observation only.
- Fetch up to 500 bars per timeframe every 60s while page open; reject gaps, duplicates, stale bars, insufficient history; exclude unfinished candles. Weekly/daily use exchange UTC candles. Finite-window EMA initialization may differ from full historical engine; parity not yet established.
- First valid poll establishes a baseline; new closed crossings thereafter create in-page notice including 1D/1W states. Optional desktop Notification permission; no guarantee while backgrounded, asleep or closed; not a 24/7 alert service. Preset change resets baseline. No trade API.
- Daily candidate is a research signal, not position tracking or an order instruction. No new candidate for disagreement. Fixed risk calculator includes estimated 0.07% per side, not funding, liquidation or extreme slippage; inputs only in page memory.
- New dedicated Cloudflare Pages GET route /api/macd-klines; fixed Binance host, symbol and interval allowlist. Local direct fallback may be blocked. Existing generic proxy and old bot behavior not modified. Existing spot chart and flows remain separate.
- Tests: npm install, npm test (Node 22), npm run build. Browser and production network validation still required. No independent trading efficacy certification.

## V2.1
Recover missed confirmed crossings within the loaded window while the same page stays open. Context is current, not historical. Refuse stale candles at close boundaries and reject future weekly context. Both legacy proxies now restrict public BTCUSDT GET endpoints and forbid redirects. CI build pending; no deployment or continuous server notification is claimed.

## V3 local journal
Manual single position, entry-equity risk, mark-price polling while open, explicit close with fees and signed funding, local-only storage and JSON export. No actual orders, no account API, no auto liquidation, no server journal. Daily reverse check uses selected preset; if different from recorded preset it is UNKNOWN. Dot handles background email alerts; no new bot or scheduled job. Historical journal statistics reflect manual records only. Browser and real production network tests pending.

## V3.1 backup recovery
Local JSON backup import, 4 MiB limit, schema and financial-value validation, preview, explicit replacement confirmation and concurrent-update guard. No upload. Corrupt saved data may be exported as raw before replacement. No automatic merge or encryption; keep backups private.
