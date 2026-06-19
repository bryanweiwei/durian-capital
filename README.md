# 🟡 Durian Capital

A paper-trading terminal that runs entirely in the browser — no backend, no
account, no real money. A simulated market ticks live, you trade six
instruments, and your portfolio P&L persists across refreshes.

## Run it

ES modules can't load over `file://`, so it needs a tiny local server:

```bash
cd durian-capital
python serve.py
```

Then it opens `http://localhost:8000` automatically. (Use `python serve.py 5500`
for a different port.)

> The included `serve.py` forces correct JavaScript MIME types — plain
> `python -m http.server` can serve `.js` as `text/plain` on Windows, which
> breaks ES-module loading. If you use it anyway and get a blank page, that's why.

## How to play

- **Watchlist (left)** — click any instrument, or press **1–6**, to chart it.
- **Chart** — candlesticks + volume; hover for an OHLC crosshair. The dashed
  amber line is your average cost on a held position; the colored line is the
  live price.
- **Trade panel (right)** — type a quantity (or tap 25% / 50% / Max), then
  **Buy** / **Sell**. Keyboard: **B** buy, **S** sell.
- **Positions / Fills (bottom)** — live unrealized P&L per position; **Close**
  flattens one. Click a position row to chart it.
- **Speed (top right)** — pause / 1× / 2× / 4×. **Space** toggles pause.
- **Reset** — wipes the account back to $100,000.

You start with **$100,000**. A 6 bps half-spread means you buy at the ask and
sell at the bid, so round-tripping costs a little — just like the real thing.

## Architecture

```
index.html        layout shell
styles.css        terminal theme
serve.py          MIME-correct dev server
src/
  main.js         bootstrap + sim clock + persistence wiring
  market.js       GBM price engine → OHLCV candles, quotes, % change
  portfolio.js    cash, positions, realized/unrealized P&L, blotter
  chart.js        canvas candlestick renderer (volume, crosshair, axes)
  ui.js           DOM rendering + interaction + equity sparkline
  events.js       tiny pub/sub bus
  store.js        localStorage persistence
  format.js       money / price / percent formatting
```

The market is **simulated** (geometric Brownian motion per instrument); prices
reset each session, but your cash, positions, and trade history are saved.
